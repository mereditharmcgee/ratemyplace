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
// After the author edits a redacted field (their edit also sends the review back to pending),
// a span is found again by its text: at its old place when the text there is unchanged, else
// at every place the same words now appear. If the words are gone the redaction is stale: it
// hides nothing, and the admin's list says so. A whole-field redaction keeps hiding the field
// whatever it now holds.
import { REDACTION_MARKER } from './ownerSlots';
import {
  REDACTION_ANSWER_FIELDS,
  REDACTION_FIELD_COLUMNS,
  REDACTION_TEXT_FIELDS,
  fieldValueText,
  type RedactionField,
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

/** Every start index of `needle` in `haystack`, non-overlapping, left to right. */
function occurrences(haystack: string, needle: string): number[] {
  const found: number[] = [];
  if (needle === '') return found;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at === -1) return found;
    found.push(at);
    from = at + needle.length;
  }
}

/**
 * Where a span redaction applies in the field's current text, as [start, end) pairs: its old
 * place when the same words are still there, else every place they now appear. Null when the
 * words are gone (stale).
 */
export function spansFor(current: string, redaction: Pick<RedactionRow, 'original_text' | 'span_start' | 'span_end'>): Array<[number, number]> | null {
  const { original_text: words, span_start: start, span_end: end } = redaction;
  if (words === '') return null;
  if (start !== null && end !== null && start >= 0 && end <= current.length && current.slice(start, end) === words) {
    return [[start, end]];
  }
  const at = occurrences(current, words);
  return at.length === 0 ? null : at.map((i) => [i, i + words.length] as [number, number]);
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
    const mine = active.filter((r) => r.field === field);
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
 * - `refound`: the author has since edited the field and the removed words were found again;
 * - `changed`: a whole-field redaction on a field the author has since edited (still hidden);
 * - `stale`: the author has since edited the field and the removed words are gone, so it hides
 *   nothing now;
 * - `undone`: an admin undid it.
 */
export type RedactionStatus = 'active' | 'refound' | 'changed' | 'stale' | 'undone';

export async function redactionStatus(review: Record<string, unknown>, redaction: RedactionRow): Promise<RedactionStatus> {
  if (!isActive(redaction)) return 'undone';
  const current = fieldValueText(review, redaction.field);
  const unchanged = current !== null && (await sha256Hex(current)) === redaction.field_hash;
  if (unchanged) return 'active';
  if (redaction.kind === 'field') return 'changed';
  return current !== null && spansFor(current, redaction) !== null ? 'refound' : 'stale';
}
