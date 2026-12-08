/**
 * Every reviewer- or public-facing sentence that privacy round 1 needs and the owner has not
 * written yet, in one file. Each constant marked `SLOT(owner)` is hers to fill. Until she
 * does, the code runs with the placeholder value shown, and the comment says what an empty
 * or placeholder value does. Filled values must not contain an em dash.
 *
 * Client leaf: the profile and admin islands import it, so it has no runtime imports
 * (`clientLeafModules.test.ts`). Type-only imports are fine.
 */
import type { SendBackReason } from './sendBackReasons';

// SLOT(owner): the short marker a public review shows where a moderator removed text (piece 5,
// redaction). Placeholder until she writes it. Shown on building, landlord and property-manager
// pages in place of the removed words, and in place of a whole removed title or text.
export const REDACTION_MARKER = '[SLOT]';

// SLOT(owner): what a reviewer reads about why their review came back, one per reason (piece 5,
// send-back). Shown in their profile under the review and in the send-back email. The admin
// picks the reason by its admin label (SEND_BACK_REASON_ADMIN_LABELS); these are the
// reviewer's words. Placeholders until she writes them; the email leaves out a reason whose
// description is still a placeholder.
export const SEND_BACK_REASON_DESCRIPTIONS: Record<SendBackReason, string> = {
  names_person: '[SLOT]',
  health_other: '[SLOT]',
  identifies_you: '[SLOT]',
  slurs: '[SLOT]',
  accusation: '[SLOT]',
};

// SLOT(owner): the label on a sent-back review in the reviewer's profile, where a rejected
// review says "Rejected" (piece 5). Placeholder until she writes it.
export const SEND_BACK_PROFILE_LABEL = '[SLOT]';

// SLOT(owner): the in-app notification a send-back writes (header badge and the profile's
// Notifications tab). `{address}` becomes the building's address, `{reason}` the reason's
// description above (blank while unwritten) and `{note}` the admin's note (blank when none).
// Built each time the notification is read, so writing this later also fixes notifications
// sent before. Placeholder until she writes it.
export const SEND_BACK_NOTIFICATION = '[SLOT]';

// SLOT(owner): the send-back email's subject line (piece 5). While this or the body below is
// empty, the send-back and the in-app notification still happen and the email is skipped
// (logged as `review_sent_back_email_skipped`).
export const SEND_BACK_EMAIL_SUBJECT = '';

// SLOT(owner): the send-back email's opening text (piece 5). Plain text; a blank line starts a
// new paragraph, and `{address}` is replaced with the building's address. The email adds the
// reason's description, the admin's note when there is one, and a link to the profile. While
// this is empty the email is skipped (see the subject above).
export const SEND_BACK_EMAIL_BODY = '';

// SLOT(owner): the note at the top of the review form, before any input (piece 6). Renders
// nothing while empty. For a local screenshot without editing this file, run `npm run dev`
// and add `?slotPreview=1` to /review/new or /review/edit/<id>: the dev server (never a build)
// then shows REVIEW_FORM_NOTE_PREVIEW in its place. With no sign-in or data at all, open
// /dev/review-form-note on the dev server (`?slotPreview=1`, or `?text=` to try wording).
export const REVIEW_FORM_NOTE = '';

/** What `?slotPreview=1` shows in the review form note on the dev server only. Not public wording. */
export const REVIEW_FORM_NOTE_PREVIEW = '[SLOT: review form note]';

/** True when a slot still holds no wording: empty, or still a `[SLOT...]` placeholder. */
export function slotIsEmpty(value: string): boolean {
  const text = value.trim();
  return text === '' || text.startsWith('[SLOT');
}
