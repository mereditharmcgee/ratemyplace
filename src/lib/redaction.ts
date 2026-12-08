// Moderator redaction (privacy round 1, piece 5): what the public sees of a review once an
// admin has removed part of it.
//
// The reviews row is never changed. An admin's redaction is a row in `review_redactions`
// (migration 0043) holding the removed text privately; every public page that shows a review
// applies the active rows at render time, through `redactReviews` here, and only ever removes.
//
// Fail closed, the same way small-building display does: when the redactions cannot be read,
// or a review reaches `ReviewCard` without having been through `redactReview`, every
// redactable field is withheld (text replaced by the marker, answers left out), never shown.
//
// A span redaction hides its words wherever they appear in the review's free text: every
// occurrence, in any letter case and with any run of whitespace between words, in the title,
// the text and the comments alike, not only the place the admin selected. The words are found
// afresh on every render, so an author edit that moves or repeats them is still covered. If an
// edit takes the words out of every field the redaction is stale: it hides nothing, the
// admin's list says so, and the review cannot be approved until an admin undoes it or redacts
// again (`staleRedactions` in moderation.ts). A whole-field redaction keeps hiding the field
// whatever it now holds.
import { REDACTION_MARKER } from './ownerSlots';
import {
  REDACTION_ANSWER_FIELDS,
  REDACTION_FIELD_COLUMNS,
  REDACTION_TEXT_FIELDS,
  fieldValueText,
  isRedactionTextField,
  type RedactionField,
  type RedactionTextField,
  type RedactionKind,
} from './redactionFields';
import { logError } from './logger';
import type { RecordsDb } from './records/types';

export interface RedactionRow {
  id: number;
  review_id: string;
  field: RedactionField;
  kind: RedactionKind;
  original_text: string;
  span_start: number | null;
  span_end: number | null;
  field_hash: string;
  note: string | null;
  created_by: string;
  created_at: number;
  undone_at: number | null;
  undone_by: string | null;
  undo_note: string | null;
}

/** The property a review copy carries once `redactReview` has run on it. */
export const REDACTED_FIELDS_KEY = 'redacted_fields';

/** A review as a public page may show it: the copy `redactReview` returns. */
export type ShownReview<T> = T & { redacted_fields: RedactionField[] };

/** Passed instead of a review's rows when they could not be read: withhold everything redactable. */
export const WITHHOLD = 'withhold' as const;
type RedactionsOrWithhold = readonly RedactionRow[] | typeof WITHHOLD;

/** SHA-256 of a field's value, lower-case hex. Workers and Node both have `crypto.subtle`. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * A pattern for the removed words: case-insensitive, and any whitespace run between words
 * matches any other. `u` keeps case folding from changing a match's length, so the indices
 * are the text's own. Null for words that are only whitespace.
 */
function wordsPattern(words: string): RegExp | null {
  const parts = words.trim().split(/\s+/).filter((part) => part !== '');
  if (parts.length === 0) return null;
  const escaped = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(escaped.join('\\s+'), 'giu');
}

/**
 * Every place a span redaction's words appear in `current`, as [start, end) pairs, any letter
 * case. Null when they appear nowhere in it.
 */
export function spansFor(current: string, redaction: Pick<RedactionRow, 'original_text'>): Array<[number, number]> | null {
  const pattern = wordsPattern(redaction.original_text);
  if (!pattern) return null;
  const found: Array<[number, number]> = [];
  for (const match of current.matchAll(pattern)) {
    if (match[0] === '') continue;
    found.push([match.index!, match.index! + match[0].length]);
  }
  return found.length === 0 ? null : found;
}

/**
 * The redactions that bear on one text field: every span redaction of the review, whichever
 * field it was made in (the words are hidden in all three), plus whole-field redactions of
 * this field.
 */
export function redactionsForTextField<R extends Pick<RedactionRow, 'field' | 'kind'>>(redactions: readonly R[], field: RedactionTextField): R[] {
  return redactions.filter((r) => (r.kind === 'span' && isRedactionTextField(r.field)) || (r.kind === 'field' && r.field === field));
}

/** Overlapping or touching ranges joined, sorted by start. */
function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/**
 * A text field as the public sees it: the marker in place of each removed span, or the marker
 * alone when the whole field is redacted. Text with no applicable redaction comes back as is.
 */
export function redactText(current: string, redactions: readonly RedactionRow[], marker: string = REDACTION_MARKER): string {
  if (redactions.some((r) => r.kind === 'field')) return marker;
  const ranges: Array<[number, number]> = [];
  for (const redaction of redactions) {
    if (redaction.kind !== 'span') continue;
    for (const range of spansFor(current, redaction) ?? []) ranges.push(range);
  }
  if (ranges.length === 0) return current;
  let out = '';
  let at = 0;
  for (const [start, end] of mergeRanges(ranges)) {
    out += current.slice(at, start) + marker;
    at = end;
  }
  return out + current.slice(at);
}

/** A text field cut into the parts the public sees and the parts it does not, for the admin view. */
export interface TextSegment {
  text: string;
  redacted: boolean;
}

export function redactedSegments(current: string, redactions: readonly RedactionRow[]): TextSegment[] {
  const active = redactions.filter(isActive);
  if (active.some((r) => r.kind === 'field')) return [{ text: current, redacted: true }];
  const ranges: Array<[number, number]> = [];
  for (const redaction of active) {
    if (redaction.kind !== 'span') continue;
    for (const range of spansFor(current, redaction) ?? []) ranges.push(range);
  }
  const segments: TextSegment[] = [];
  let at = 0;
  for (const [start, end] of mergeRanges(ranges)) {
    if (start > at) segments.push({ text: current.slice(at, start), redacted: false });
    segments.push({ text: current.slice(start, end), redacted: true });
    at = end;
  }
  if (at < current.length) segments.push({ text: current.slice(at), redacted: false });
  return segments;
}

function isActive(redaction: RedactionRow): boolean {
  return redaction.undone_at === null || redaction.undone_at === undefined;
}

/**
 * The copy of a review a public page shows. Text fields carry the marker where words were
 * removed; a redacted answer's columns are removed from the copy (`tenancy_dates` excepted:
 * its columns stay for the score's recency weight, and `isFieldRedacted` hides the dates);
 * `redacted_fields` lists every field hidden. The input row is not modified.
 */
export function redactReview<T extends object>(input: T, redactions: RedactionsOrWithhold | undefined): ShownReview<T> {
  const review = input as Record<string, unknown>;
  const shown: Record<string, unknown> = { ...review };
  const hidden: RedactionField[] = [];
  const withhold = redactions === WITHHOLD;
  const active = withhold ? [] : (redactions ?? []).filter(isActive);

  for (const field of REDACTION_TEXT_FIELDS) {
    const value = review[field];
    if (typeof value !== 'string' || value === '') continue;
    if (withhold) {
      shown[field] = REDACTION_MARKER;
      hidden.push(field);
      continue;
    }
    const mine = redactionsForTextField(active, field);
    if (mine.length === 0) continue;
    const text = redactText(value, mine);
    if (text !== value) {
      shown[field] = text;
      hidden.push(field);
    }
  }

  for (const field of REDACTION_ANSWER_FIELDS) {
    if (!withhold && !active.some((r) => r.field === field && r.kind === 'field')) continue;
    if (fieldValueText(review, field) === null) continue;
    hidden.push(field);
    if (field === 'tenancy_dates') continue;
    for (const column of REDACTION_FIELD_COLUMNS[field]) shown[column] = null;
  }

  shown[REDACTED_FIELDS_KEY] = hidden;
  return shown as ShownReview<T>;
}

/** Whether `redactReview` hid this field on the copy. */
export function isFieldRedacted(review: object, field: RedactionField): boolean {
  const hidden = (review as Record<string, unknown>)[REDACTED_FIELDS_KEY];
  return Array.isArray(hidden) && hidden.includes(field);
}

/**
 * The review as the card may show it. A row that has been through `redactReview` is returned
 * unchanged; any other row is withheld whole, so a page that forgets to apply redactions
 * shows the marker, never the text.
 */
export function ensureRedacted<T extends object>(review: T): ShownReview<T> {
  return Array.isArray((review as Record<string, unknown>)[REDACTED_FIELDS_KEY]) ? (review as ShownReview<T>) : redactReview(review, WITHHOLD);
}

const ID_BATCH = 90;
const placeholders = (count: number) => Array.from({ length: count }, () => '?').join(', ');

/**
 * The active redactions of each review, or WITHHOLD when they cannot be read (the table is
 * missing because 0043 has not run, or D1 failed). Read in batches of 90 ids: D1 binds at
 * most 100 parameters per statement.
 */
export async function loadActiveRedactions(db: RecordsDb, reviewIds: readonly string[]): Promise<Map<string, RedactionRow[]> | typeof WITHHOLD> {
  const ids = [...new Set(reviewIds)];
  const out = new Map<string, RedactionRow[]>();
  if (ids.length === 0) return out;
  try {
    for (let start = 0; start < ids.length; start += ID_BATCH) {
      const batch = ids.slice(start, start + ID_BATCH);
      const { results } = await db
        .prepare(
          `SELECT id, review_id, field, kind, original_text, span_start, span_end, field_hash, note,
                  created_by, created_at, undone_at, undone_by, undo_note
           FROM review_redactions
           WHERE undone_at IS NULL AND review_id IN (${placeholders(batch.length)})
           ORDER BY id`,
        )
        .bind(...batch)
        .all<RedactionRow>();
      for (const row of results ?? []) {
        const list = out.get(row.review_id) ?? [];
        list.push(row);
        out.set(row.review_id, list);
      }
    }
    return out;
  } catch (error) {
    logError('review_redactions_read_failed', { error: error instanceof Error ? error.message : String(error) });
    return WITHHOLD;
  }
}

/** Each review as a public page may show it, redactions applied. Never throws. */
export async function redactReviews<T extends object>(db: RecordsDb, reviews: readonly T[]): Promise<Array<ShownReview<T>>> {
  if (reviews.length === 0) return [];
  const idOf = (review: T) => String((review as { id?: unknown }).id);
  const loaded = await loadActiveRedactions(db, reviews.map(idOf));
  return reviews.map((review) => redactReview(review, loaded === WITHHOLD ? WITHHOLD : loaded.get(idOf(review))));
}

/**
 * How a redaction stands against the review as it is now, for the admin's list:
 * - `active`: the field is as it was when redacted;
 * - `refound`: the author has since edited the field and the removed words were found again
 *   (in any of the three text fields);
 * - `changed`: a whole-field redaction on a field the author has since edited (still hidden);
 * - `stale`: the author has since edited the field and the removed words are in none of the
 *   text fields, so it hides nothing now (the review cannot be approved until it is resolved);
 * - `undone`: an admin undid it.
 */
export type RedactionStatus = 'active' | 'refound' | 'changed' | 'stale' | 'undone';

export async function redactionStatus(review: Record<string, unknown>, redaction: RedactionRow): Promise<RedactionStatus> {
  if (!isActive(redaction)) return 'undone';
  const current = fieldValueText(review, redaction.field);
  const unchanged = current !== null && (await sha256Hex(current)) === redaction.field_hash;
  if (unchanged) return 'active';
  if (redaction.kind === 'field') return 'changed';
  const found = REDACTION_TEXT_FIELDS.some((field) => {
    const text = review[field];
    return typeof text === 'string' && spansFor(text, redaction) !== null;
  });
  return found ? 'refound' : 'stale';
}
