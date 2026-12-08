// The admin moderator tools show how many places a span redaction will hide, with a preview
// and a hint about other forms of a name, before anything is saved. Fictional names only.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReviewModerationTools from '../../components/admin/ReviewModerationTools';
import type { ModerationView } from '../moderation';

const TITLE = 'Ask for Odalys Venn';
const TEXT = 'Odalys Venn fixed the sink. It was fine. Later ODALYS VENN came back.';

function view(): ModerationView {
  const fields = Object.fromEntries(
    ['review_title', 'review_text', 'comments', 'rent_amount', 'unit_type', 'bathrooms', 'square_footage', 'tenancy_dates', 'accepts_housing_vouchers',
      'pet_types', 'amenities', 'utilities_included', 'laundry', 'parking_type', 'pest_types_experienced', 'landlord_name', 'property_manager_name'].map((f) => [f, null]),
  ) as ModerationView['review']['fields'];
  fields.review_title = TITLE;
  fields.review_text = TEXT;
  return {
    review: {
      id: 'rev-1', status: 'pending', sent_back_at: null, sent_back_reason: null, sent_back_note: null, landlord_name: null, property_manager_name: null,
      fields,
      segments: { review_title: [{ text: TITLE, redacted: false }], review_text: [{ text: TEXT, redacted: false }], comments: null },
    },
    redactions: [],
    revisions: [],
  };
}

let fetchMock: ReturnType<typeof vi.fn>;
let alertMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => ({
    ok: true,
    json: async () => (init?.method === 'POST' ? { data: { id: 1 } } : { data: view() }),
  }));
  alertMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('alert', alertMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function selectInText(start: number, end: number): Promise<HTMLElement> {
  const field = await waitFor(() => {
    const el = document.querySelector('[data-redact-field="review_text"]');
    if (!el) throw new Error('not rendered');
    return el as HTMLElement;
  });
  const block = field.querySelector('div') as HTMLElement;
  const textNode = block.querySelector('span')?.firstChild ?? block.firstChild!;
  let node: Node = textNode;
  while (node.nodeType !== Node.TEXT_NODE && node.firstChild) node = node.firstChild;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  return field;
}

const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST');

describe('redact selection preview', () => {
  it('shows how many places it will hide, a preview and the hint, and saves only on confirm', async () => {
    render(<ReviewModerationTools reviewId="rev-1" onSentBack={() => {}} />);
    const field = await selectInText(0, 'Odalys Venn'.length);
    fireEvent.click(field.querySelector('button')!);

    const count = await screen.findByText('Hides 3 places');
    expect(count).toBeTruthy();
    // One in the title, two in the text (one in capitals), each with a little context.
    const hits = [...document.querySelectorAll('[data-redact-preview-hit]')].map((li) => [li.textContent?.split(':')[0], li.querySelector('mark')?.textContent]);
    expect(hits).toEqual([['Title', 'Odalys Venn'], ['Review text', 'Odalys Venn'], ['Review text', 'ODALYS VENN']]);
    expect(document.querySelectorAll('[data-redact-preview-hit]')[2].textContent).toContain('It was fine. Later ODALYS VENN came back.');
    expect(document.querySelector('[data-redact-preview-hint]')?.textContent).toMatch(/first name alone or a hyphenated name/);
    expect(posts()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Confirm redaction' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toMatchObject({ field: 'review_text', kind: 'span', start: 0, end: 11 });
  });

  it('cancel saves nothing', async () => {
    render(<ReviewModerationTools reviewId="rev-1" onSentBack={() => {}} />);
    const field = await selectInText(0, 6);
    fireEvent.click(field.querySelector('button')!);
    await screen.findByText(/^Hides \d+ place/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.querySelector('[data-redact-preview]')).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  it('refuses a short selection and a part of a word before any preview', async () => {
    render(<ReviewModerationTools reviewId="rev-1" onSentBack={() => {}} />);
    const fine = TEXT.indexOf('fine');
    let field = await selectInText(fine + 1, fine + 3); // "in"
    fireEvent.click(field.querySelector('button')!);
    expect(alertMock).toHaveBeenLastCalledWith(expect.stringMatching(/at least 3 characters/));
    field = await selectInText(fine + 1, fine + 4); // "ine"
    fireEvent.click(field.querySelector('button')!);
    expect(alertMock).toHaveBeenLastCalledWith(expect.stringMatching(/whole words/));
    expect(document.querySelector('[data-redact-preview]')).toBeNull();
    expect(posts()).toHaveLength(0);
  });
});
