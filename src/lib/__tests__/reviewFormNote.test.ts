// The review form note (privacy round 1, piece 6): the owner's REVIEW_FORM_NOTE slot, shown
// first on /review/new and on the edit page, rendering nothing while the slot is empty. The
// slot holds draft wording on this branch, but every case here passes whether the owner keeps
// it written or empties it: the empty cases pass an empty note explicitly, and the two cases
// about the slot itself run on whichever side it is on.
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ReviewFormNote from '../../components/reviews/ReviewFormNote.astro';
import { REVIEW_FORM_NOTE, REVIEW_FORM_NOTE_PREVIEW, slotIsEmpty } from '../ownerSlots';
import { reviewFormNoteText } from '../reviewFormNote';

const url = (query = '') => new URL(`https://ratemyplace.org/review/new${query}`);

/** Text as Astro escapes it in a template (html-escaper): the five characters below. */
const astroEscaped = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;').replace(/"/g, '&quot;');
const noteIsWritten = !slotIsEmpty(REVIEW_FORM_NOTE);

describe('reviewFormNoteText', () => {
  it('is null while the slot is empty, in production and on the dev server', () => {
    expect(reviewFormNoteText(url(), false, '')).toBeNull();
    expect(reviewFormNoteText(url(), true, '   ')).toBeNull();
  });

  it('shows the preview only on the dev server and only when asked', () => {
    expect(reviewFormNoteText(url('?slotPreview=1'), true, '')).toBe(REVIEW_FORM_NOTE_PREVIEW);
    expect(reviewFormNoteText(url('?slotPreview=1'), false, '')).toBeNull();
    expect(reviewFormNoteText(url('?slotPreview=0'), true, '')).toBeNull();
  });

  it('shows the written note everywhere once filled', () => {
    expect(reviewFormNoteText(url(), false, 'Fictional note text.')).toBe('Fictional note text.');
  });

  it.runIf(noteIsWritten)('shows the written slot with no query string, and ?slotPreview=1 changes nothing', () => {
    expect(reviewFormNoteText(url(), false)).toBe(REVIEW_FORM_NOTE);
    expect(reviewFormNoteText(url('?slotPreview=1'), true)).toBe(REVIEW_FORM_NOTE);
  });

  it.runIf(!noteIsWritten)('shows nothing in production while the slot is empty', () => {
    expect(reviewFormNoteText(url(), false)).toBeNull();
  });
});

describe('ReviewFormNote', () => {
  async function renderNote(props: Record<string, unknown> = {}, query = ''): Promise<string> {
    const container = await AstroContainer.create();
    return container.renderToString(ReviewFormNote, { props, request: new Request(url(query)) });
  }

  it('renders no markup at all while the slot is empty', async () => {
    const html = await renderNote({ note: '' });
    expect(html).not.toContain('data-review-form-note');
    expect(html.trim()).toBe('');
  });

  it('escapes note text the way the expected strings here assume', async () => {
    const sample = `Don't name "anyone" & <no one>.`;
    expect(await renderNote({ note: sample })).toContain(astroEscaped(sample));
  });

  it.runIf(noteIsWritten)('renders the slot as written when no note is passed', async () => {
    const html = await renderNote();
    expect(html).toContain('data-review-form-note');
    expect(html).toContain(astroEscaped(REVIEW_FORM_NOTE));
  });

  it.runIf(!noteIsWritten)('renders nothing when no note is passed while the slot is empty', async () => {
    expect((await renderNote()).trim()).toBe('');
  });

  it('renders the note in its box once there is wording', async () => {
    const html = await renderNote({ note: 'Fictional note <text>.' });
    expect(html).toContain('data-review-form-note');
    expect(html).toContain('Fictional note &lt;text&gt;.');
  });
});

describe('placement', () => {
  const source = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

  it('is the first thing in the form branch of /review/new, before any input or the Privacy Notice', () => {
    const page = source('src/pages/review/new.astro');
    const markup = page.slice(page.lastIndexOf('---'));
    const note = markup.indexOf('<ReviewFormNote />');
    expect(note).toBeGreaterThan(-1);
    for (const later of ['{resolveError &&', 'Privacy Notice', '<ReviewForm ', '<input', '<form']) {
      const at = markup.indexOf(later);
      if (at !== -1) expect(at, later).toBeGreaterThan(note);
    }
  });

  it('is above the edit form too', () => {
    const page = source('src/pages/review/edit/[id].astro');
    expect(page.indexOf('<ReviewFormNote />')).toBeGreaterThan(-1);
    expect(page.indexOf('<ReviewFormNote />')).toBeLessThan(page.indexOf('<ReviewEditForm client:load'));
  });

  it('leaves the Privacy Notice box as it was', () => {
    const page = source('src/pages/review/new.astro');
    expect(page).toContain('<h2 class="font-semibold text-yellow-800 mb-2">Privacy Notice</h2>');
    expect(page).toContain('Your move-in and move-out dates will be shown as seasons (e.g., "Fall 2023"), not exact dates.');
  });

  it('keeps the dev preview page out of production', () => {
    const page = source('src/pages/dev/review-form-note.astro');
    expect(page).toMatch(/if \(!import\.meta\.env\.DEV\) \{\s*return new Response\(null, \{ status: 404 \}\);/);
    expect(page).toMatch(/<BaseLayout[^>]*\bnoindex\b/);
  });
});
