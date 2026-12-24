// Whole-word span matching (redactionMatch.ts): the server's render-time redaction and the
// admin preview both use it. Fictional names only.
import { describe, expect, it } from 'vitest';
import { REDACTION_SPAN_MIN, redactionHits, spanSelectionProblem, spansFor } from '../redactionMatch';
import { redactText, type RedactionRow } from '../redaction';

const span = (original_text: string) => ({ original_text });

function row(original_text: string): RedactionRow {
  return {
    id: 1, review_id: 'r', field: 'review_text', kind: 'span', original_text, span_start: null, span_end: null,
    field_hash: 'h', note: null, created_by: 'a', created_at: 0, undone_at: null, undone_by: null, undo_note: null,
  };
}

describe('spansFor matches whole words only', () => {
  it('leaves "in" inside "fine" untouched', () => {
    expect(spansFor('The place was fine.', span('in'))).toBeNull();
    expect(redactText('It was fine, and we lived in it.', [row('in')], '[X]')).toBe('It was fine, and we lived [X] it.');
  });

  it('hides a whole-word name everywhere, any case and spacing', () => {
    const text = 'Odalys Venn fixed it. Later odalys  VENN came back, and ODALYS VENN left.';
    expect(spansFor(text, span('Odalys Venn'))).toHaveLength(3);
    expect(redactText(text, [row('Odalys Venn')], '[X]')).toBe('[X] fixed it. Later [X] came back, and [X] left.');
  });

  it('does not match a name inside a longer word', () => {
    expect(spansFor('Vennington Street and Venn-Smith', span('Venn'))).toEqual([[22, 26]]);
    expect(spansFor('Vennington Street', span('Venn'))).toBeNull();
  });

  it('treats letters with accents as word characters', () => {
    expect(spansFor('Renée and René', span('René'))).toEqual([[10, 14]]);
  });

  it('allows punctuation at the edge of a selection', () => {
    expect(spansFor('Call (Odalys) now', span('(Odalys)'))).toEqual([[5, 13]]);
  });
});

describe('spanSelectionProblem', () => {
  const text = 'It was fine, said Odalys Venn.';

  it(`refuses fewer than ${REDACTION_SPAN_MIN} characters`, () => {
    expect(spanSelectionProblem(text, 7, 9)).toMatch(/at least 3 characters/);
    expect(spanSelectionProblem(text, 6, 9)).toMatch(/at least 3 characters/); // " fi" is 2 without the space
  });

  it('refuses a selection that starts or ends inside a word', () => {
    expect(spanSelectionProblem(text, 8, 11)).toMatch(/whole words/); // "ine" of "fine"
    expect(spanSelectionProblem(text, 18, 27)).toMatch(/whole words/); // "Odalys Ve"
  });

  it('accepts whole words, with or without surrounding spaces', () => {
    expect(spanSelectionProblem(text, 18, 29)).toBeNull();
    expect(spanSelectionProblem(text, 17, 29)).toBeNull();
  });
});

describe('redactionHits', () => {
  it('lists every place across fields with a little context', () => {
    const hits = redactionHits(
      [
        ['review_title', 'Ask Odalys'],
        ['review_text', 'Odalys was kind. odalys fixed the sink.'],
        ['comments', null],
      ] as const,
      'Odalys',
      6,
    );
    expect(hits.map((h) => [h.field, h.before, h.match, h.after])).toEqual([
      ['review_title', 'Ask ', 'Odalys', ''],
      ['review_text', '', 'Odalys', ' was k'],
      ['review_text', 'kind. ', 'odalys', ' fixed'],
    ]);
  });
});
