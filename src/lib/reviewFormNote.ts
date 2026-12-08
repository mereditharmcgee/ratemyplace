/**
 * The note at the top of the review form (privacy round 1, piece 6): what it says, if anything.
 *
 * The wording is the owner's slot, REVIEW_FORM_NOTE in ownerSlots.ts, and the note renders
 * nothing while it is empty. To see where it sits before she writes it, the dev server
 * (`npm run dev`, never a build) shows REVIEW_FORM_NOTE_PREVIEW when the page URL has
 * `?slotPreview=1`. `dev` is passed in so a test can exercise both sides.
 */
import { REVIEW_FORM_NOTE, REVIEW_FORM_NOTE_PREVIEW, slotIsEmpty } from './ownerSlots';

export function reviewFormNoteText(url: URL, dev: boolean, note: string = REVIEW_FORM_NOTE): string | null {
  if (!slotIsEmpty(note)) return note;
  if (dev && url.searchParams.get('slotPreview') === '1') return REVIEW_FORM_NOTE_PREVIEW;
  return null;
}
