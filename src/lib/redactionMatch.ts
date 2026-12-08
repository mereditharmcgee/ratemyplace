/**
 * Where a span redaction's words appear (privacy round 1, piece 5). Shared by the server
 * (redaction.ts applies it on every public page) and the admin moderator tools (which show
 * how many places a selection will hide before it is saved), so both count the same places.
 *
 * Matching: case-insensitive, any run of whitespace between words matches any other, and
 * whole words only. When the selection starts with a letter, digit or underscore, the
 * character before each match must not be one; likewise at the end. So "fine" never yields a
 * match for "in", and a selection that starts or ends inside a word matches nothing.
 *
 * Client leaf: the admin island imports it, so it has no runtime imports
 * (`clientLeafModules.test.ts`). Type-only imports are fine.
 */

/** The shortest selection, without surrounding spaces, that may be redacted. */
export const REDACTION_SPAN_MIN = 3;

const WORD_CHAR = /[\p{L}\p{M}\p{N}_]/u;
const NOT_WORD_BEFORE = '(?<![\\p{L}\\p{M}\\p{N}_])';
const NOT_WORD_AFTER = '(?![\\p{L}\\p{M}\\p{N}_])';

/** The pattern for a span's words, or null for words that are only whitespace. */
export function wordsPattern(words: string): RegExp | null {
  const trimmed = words.trim();
  const parts = trimmed.split(/\s+/).filter((part) => part !== '');
  if (parts.length === 0) return null;
  const escaped = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const before = WORD_CHAR.test(trimmed[0]) ? NOT_WORD_BEFORE : '';
  const after = WORD_CHAR.test(trimmed[trimmed.length - 1]) ? NOT_WORD_AFTER : '';
  // `u` keeps case folding from changing a match's length, so indices are the text's own.
  return new RegExp(`${before}${escaped}${after}`, 'giu');
}

/** Every place the words appear in `current`, as [start, end) pairs. Null when nowhere. */
export function spansFor(current: string, redaction: { original_text: string }): Array<[number, number]> | null {
  const pattern = wordsPattern(redaction.original_text);
  if (!pattern) return null;
  const found: Array<[number, number]> = [];
  for (const match of current.matchAll(pattern)) {
    if (match[0] === '') continue;
    found.push([match.index!, match.index! + match[0].length]);
  }
  return found.length === 0 ? null : found;
}

/** One place a selection would hide, with a little text either side for the admin's preview. */
export interface RedactionHit<F extends string = string> {
  field: F;
  start: number;
  end: number;
  before: string;
  match: string;
  after: string;
}

/**
 * Every place the words appear across the given fields, in field order, each with up to
 * `context` characters either side (cut at the field's ends).
 */
export function redactionHits<F extends string>(fields: ReadonlyArray<readonly [F, string | null]>, words: string, context = 30): Array<RedactionHit<F>> {
  const hits: Array<RedactionHit<F>> = [];
  for (const [field, text] of fields) {
    if (!text) continue;
    for (const [start, end] of spansFor(text, { original_text: words }) ?? []) {
      hits.push({
        field,
        start,
        end,
        before: text.slice(Math.max(0, start - context), start),
        match: text.slice(start, end),
        after: text.slice(end, end + context),
      });
    }
  }
  return hits;
}

/** Why a selection cannot be redacted (admin-only wording), or null when it can. */
export function spanSelectionProblem(current: string, start: number, end: number): string | null {
  const selected = current.slice(start, end);
  if (selected.trim().length < REDACTION_SPAN_MIN) {
    return `Select at least ${REDACTION_SPAN_MIN} characters. Shorter selections would hide too much.`;
  }
  const lead = selected.length - selected.trimStart().length;
  const trail = selected.length - selected.trimEnd().length;
  const covers = (spansFor(current, { original_text: selected }) ?? []).some(([s, e]) => s === start + lead && e === end - trail);
  if (!covers) return 'Select whole words. The selection starts or ends inside a word.';
  return null;
}
