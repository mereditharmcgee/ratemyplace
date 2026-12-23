// Moderator tools on one review (privacy round 1, piece 5): redact, undo a redaction, send a
// review back to its author, correct the reviewer-typed landlord and manager names, and read
// all of that plus the author's edit history for the admin panel.
//
// Server only. The routes under src/pages/api/admin/reviews/[id]/ check auth and parse the
// body, then call these; every change writes its audit row here, through createAuditLog.
// Nothing here changes a reviewer's words: a redaction is a row in review_redactions, applied
// at render time (redaction.ts), and the removed text stays stored.
import { createAuditLog } from './audit';
import {
  fieldValueText,
  isRedactionTextField,
  REDACTION_FIELDS,
  REDACTION_TEXT_FIELDS,
  type RedactionField,
  type RedactionKind,
  type RedactionTextField,
} from './redactionFields';
import { redactedSegments, redactionsForTextField, redactionStatus, sha256Hex, type RedactionRow, type RedactionStatus, type TextSegment } from './redaction';
import { loadRevisions, type ReviewRevision } from './reviewRevisions';
import { spanSelectionProblem } from './redactionMatch';
import { isSentBack, type SendBackReason } from './sendBackReasons';
import type { RecordsDb } from './records/types';

/** The longest admin note on a redaction or an undo. */
export const REDACTION_NOTE_MAX = 500;
/** Same cap the review form puts on the two name fields (validation.ts). */
export const LANDLORD_FIELD_MAX = 200;

export interface AdminActor {
  adminUserId: string;
  adminIp: string;
}

export type ModerationResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const fail = (status: number, error: string): { ok: false; status: number; error: string } => ({ ok: false, status, error });

type ReviewRow = Record<string, unknown> & { id: string; status: string; user_id: string; building_id: string };

async function readReview(db: RecordsDb, reviewId: string): Promise<ReviewRow | null> {
  return db.prepare('SELECT * FROM reviews WHERE id = ?').bind(reviewId).first<ReviewRow>();
}

// ---------------------------------------------------------------------------------------
// Redact and undo

export interface RedactionRequest {
  field: RedactionField;
  kind: RedactionKind;
  /** Span only: [start, end) in the field's current text. */
  start?: number;
  end?: number;
  note?: string | null;
}

export async function createRedaction(db: RecordsDb, reviewId: string, request: RedactionRequest, actor: AdminActor): Promise<ModerationResult<{ id: number }>> {
  if (request.kind === 'span' && !isRedactionTextField(request.field)) return fail(400, 'Only text fields can be redacted in part');
  const review = await readReview(db, reviewId);
  if (!review) return fail(404, 'Review not found');
  const current = fieldValueText(review, request.field);
  if (current === null) return fail(400, 'That field is empty');

  let original = current;
  let start: number | null = null;
  let end: number | null = null;
  if (request.kind === 'span') {
    const s = request.start;
    const e = request.end;
    if (!Number.isInteger(s) || !Number.isInteger(e) || (s as number) < 0 || (e as number) > current.length || (s as number) >= (e as number)) {
      return fail(400, 'The selection is not inside the field');
    }
    start = s as number;
    end = e as number;
    original = current.slice(start, end);
    // At least REDACTION_SPAN_MIN characters, starting and ending on word boundaries: a span
    // hides every whole-word match of its words, so a fragment would hide too much or nothing.
    const problem = spanSelectionProblem(current, start, end);
    if (problem) return fail(400, problem);
  }

  const note = request.note?.trim() || null;
  const row = await db
    .prepare(
      `INSERT INTO review_redactions (review_id, field, kind, original_text, span_start, span_end, field_hash, note, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .bind(reviewId, request.field, request.kind, original, start, end, await sha256Hex(current), note, actor.adminUserId)
    .first<{ id: number }>();
  if (!row) return fail(500, 'Failed to save the redaction');

  // The audit row says what was hidden and where, never the hidden words themselves: those
  // stay in review_redactions only.
  await createAuditLog(db, {
    ...actor,
    actionType: 'review_redacted',
    entityType: 'review',
    entityId: reviewId,
    newValue: { redactionId: row.id, field: request.field, kind: request.kind, start, end, length: original.length },
    notes: note ?? undefined,
  });
  return { ok: true, value: { id: row.id } };
}

export async function undoRedaction(db: RecordsDb, reviewId: string, redactionId: number, note: string | null, actor: AdminActor): Promise<ModerationResult<null>> {
  const existing = await db
    .prepare('SELECT id, field, kind, undone_at FROM review_redactions WHERE id = ? AND review_id = ?')
    .bind(redactionId, reviewId)
    .first<{ id: number; field: string; kind: string; undone_at: number | null }>();
  if (!existing) return fail(404, 'Redaction not found');
  if (existing.undone_at !== null) return fail(409, 'That redaction is already undone');
  const trimmed = note?.trim() || null;
  await db
    .prepare('UPDATE review_redactions SET undone_at = unixepoch(), undone_by = ?, undo_note = ? WHERE id = ? AND undone_at IS NULL')
    .bind(actor.adminUserId, trimmed, redactionId)
    .run();
  await createAuditLog(db, {
    ...actor,
    actionType: 'review_redaction_undone',
    entityType: 'review',
    entityId: reviewId,
    oldValue: { redactionId, field: existing.field, kind: existing.kind },
    newValue: { undone: true },
    notes: trimmed ?? undefined,
  });
  return { ok: true, value: null };
}

/**
 * The ids of the review's active redactions that are stale: span redactions whose words the
 * author has since taken out of every text field, so they hide nothing. An admin must undo each
 * one (or redact again) before the review can be approved, so a redaction the admin relied on
 * never silently stops covering a review that goes live. Throws when the table cannot be read;
 * the approve route then refuses rather than guess.
 */
export async function staleRedactionIds(db: RecordsDb, reviewId: string): Promise<number[]> {
  const review = await readReview(db, reviewId);
  if (!review) return [];
  const { results } = await db
    .prepare(
      `SELECT id, review_id, field, kind, original_text, span_start, span_end, field_hash, note,
              created_by, created_at, undone_at, undone_by, undo_note
       FROM review_redactions WHERE review_id = ? AND undone_at IS NULL ORDER BY id`,
    )
    .bind(reviewId)
    .all<RedactionRow>();
  const stale: number[] = [];
  for (const row of results ?? []) if ((await redactionStatus(review, row)) === 'stale') stale.push(row.id);
  return stale;
}

/** Admin-only: the approve route's answer while a stale redaction is unresolved. */
export const STALE_REDACTION_ERROR =
  'This review has a redaction whose words are no longer in its text, so it hides nothing. Undo it or redact again in the moderator tools, then approve.';
/** Admin-only: the approve route's answer when it cannot read the redactions. */
export const REDACTION_CHECK_FAILED_ERROR = "Could not check this review's redactions, so it was not approved. Try again.";

// ---------------------------------------------------------------------------------------
// Send back

export interface SentBackReview {
  userId: string;
  email: string | null;
  notificationOptIn: number | null;
  buildingAddress: string;
}

/**
 * Takes the review off the public site at once (status 'rejected', which no public query
 * reads) and marks it sent back, so it is its own state everywhere a rejection is special.
 * The caller notifies the author. A review already sent back is refused with 409.
 */
export async function sendBackReview(
  db: RecordsDb,
  reviewId: string,
  reason: SendBackReason,
  note: string | null,
  actor: AdminActor,
): Promise<ModerationResult<SentBackReview>> {
  const review = await db
    .prepare(
      `SELECT r.status, r.sent_back_at, r.user_id, b.address, u.email, u.notification_opt_in
       FROM reviews r JOIN buildings b ON r.building_id = b.id JOIN users u ON r.user_id = u.id
       WHERE r.id = ?`,
    )
    .bind(reviewId)
    .first<{ status: string; sent_back_at: number | null; user_id: string; address: string; email: string | null; notification_opt_in: number | null }>();
  if (!review) return fail(404, 'Review not found');
  if (isSentBack(review)) return fail(409, 'That review is already sent back');

  const trimmed = note?.trim() || null;
  await db
    .prepare(
      `UPDATE reviews
       SET status = 'rejected', sent_back_at = unixepoch(), sent_back_reason = ?, sent_back_by = ?,
           sent_back_note = ?, updated_at = unixepoch()
       WHERE id = ?`,
    )
    .bind(reason, actor.adminUserId, trimmed, reviewId)
    .run();
  await createAuditLog(db, {
    ...actor,
    actionType: 'review_sent_back',
    entityType: 'review',
    entityId: reviewId,
    oldValue: { status: review.status },
    newValue: { status: 'rejected', sentBack: true, reason },
    notes: trimmed ?? undefined,
  });
  return {
    ok: true,
    value: { userId: review.user_id, email: review.email, notificationOptIn: review.notification_opt_in, buildingAddress: review.address },
  };
}

/**
 * The columns that clear a send-back, for the two writes that end one: an admin's status
 * change and the author's resubmit.
 */
export const CLEAR_SENT_BACK_SQL = 'sent_back_at = NULL, sent_back_reason = NULL, sent_back_by = NULL, sent_back_note = NULL';

// ---------------------------------------------------------------------------------------
// Reviewer-typed landlord and manager names

export interface LandlordFieldsRequest {
  landlord_name?: string | null;
  property_manager_name?: string | null;
}

const LANDLORD_FIELDS = ['landlord_name', 'property_manager_name'] as const;

/**
 * Corrects what the reviewer typed as the landlord or manager (admin-only fields, never shown
 * publicly). Only the fields sent change; a blank value clears the field. The audit row
 * carries the old and new value of each changed field.
 */
export async function updateLandlordFields(
  db: RecordsDb,
  reviewId: string,
  request: LandlordFieldsRequest,
  actor: AdminActor,
): Promise<ModerationResult<Record<string, string | null>>> {
  const review = await db
    .prepare('SELECT landlord_name, property_manager_name FROM reviews WHERE id = ?')
    .bind(reviewId)
    .first<{ landlord_name: string | null; property_manager_name: string | null }>();
  if (!review) return fail(404, 'Review not found');

  const oldValue: Record<string, string | null> = {};
  const newValue: Record<string, string | null> = {};
  for (const field of LANDLORD_FIELDS) {
    if (!(field in request)) continue;
    const raw = request[field];
    const next = typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null;
    if (next !== null && next.length > LANDLORD_FIELD_MAX) return fail(400, `${field} must be ${LANDLORD_FIELD_MAX} characters or less`);
    if (next === (review[field] ?? null)) continue;
    oldValue[field] = review[field] ?? null;
    newValue[field] = next;
  }
  const changed = Object.keys(newValue);
  if (changed.length === 0) return fail(400, 'Nothing changed');

  // Column names come from LANDLORD_FIELDS, never from the body.
  await db
    .prepare(`UPDATE reviews SET ${changed.map((field) => `${field} = ?`).join(', ')} WHERE id = ?`)
    .bind(...changed.map((field) => newValue[field]), reviewId)
    .run();
  await createAuditLog(db, {
    ...actor,
    actionType: 'review_landlord_updated',
    entityType: 'review',
    entityId: reviewId,
    oldValue,
    newValue,
  });
  return { ok: true, value: newValue };
}

// ---------------------------------------------------------------------------------------
// The admin panel's read

export interface RedactionView extends RedactionRow {
  status: RedactionStatus;
}

export interface ModerationView {
  review: {
    id: string;
    status: string;
    sent_back_at: number | null;
    sent_back_reason: string | null;
    sent_back_note: string | null;
    landlord_name: string | null;
    property_manager_name: string | null;
    /** Each redactable field's current value as text (null when empty), for the controls. */
    fields: Record<RedactionField, string | null>;
    /** Each text field cut into what the public sees and what it does not (null when empty). */
    segments: Record<RedactionTextField, TextSegment[] | null>;
  };
  redactions: RedactionView[];
  revisions: ReviewRevision[];
}

export async function loadModeration(db: RecordsDb, reviewId: string): Promise<ModerationView | null> {
  const review = await readReview(db, reviewId);
  if (!review) return null;
  const { results } = await db
    .prepare(
      `SELECT id, review_id, field, kind, original_text, span_start, span_end, field_hash, note,
              created_by, created_at, undone_at, undone_by, undo_note
       FROM review_redactions WHERE review_id = ? ORDER BY id DESC`,
    )
    .bind(reviewId)
    .all<RedactionRow>();
  const redactions: RedactionView[] = [];
  for (const row of results ?? []) redactions.push({ ...row, status: await redactionStatus(review, row) });

  const fields = {} as Record<RedactionField, string | null>;
  for (const field of REDACTION_FIELDS) fields[field] = fieldValueText(review, field);
  const segments = {} as Record<RedactionTextField, TextSegment[] | null>;
  for (const field of REDACTION_TEXT_FIELDS) {
    const value = fields[field];
    segments[field] = value === null ? null : redactedSegments(value, redactionsForTextField(redactions, field));
  }

  return {
    review: {
      id: review.id,
      status: review.status,
      sent_back_at: (review.sent_back_at as number | null) ?? null,
      sent_back_reason: (review.sent_back_reason as string | null) ?? null,
      sent_back_note: (review.sent_back_note as string | null) ?? null,
      landlord_name: (review.landlord_name as string | null) ?? null,
      property_manager_name: (review.property_manager_name as string | null) ?? null,
      fields,
      segments,
    },
    redactions,
    revisions: await loadRevisions(db, reviewId, review),
  };
}
