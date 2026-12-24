/**
 * Every reviewer- or public-facing sentence that privacy round 1 needs and the owner writes, in
 * one file. Each constant marked `SLOT(owner)` is the owner's to fill or rewrite. On this branch
 * each holds draft wording (option A in the draft PR "wording for the redaction, send-back and
 * review form slots"); the comment says where it shows and what an empty or `[SLOT]` value does.
 * Filled values must not contain an em dash or an exclamation point (`ownerSlots.test.ts`).
 *
 * Client leaf: the profile and admin islands import it, so it has no runtime imports
 * (`clientLeafModules.test.ts`). Type-only imports are fine.
 */
import type { SendBackReason } from './sendBackReasons';

// SLOT(owner): the short marker a public review shows where a moderator removed text (piece 5,
// redaction). Shown on building, landlord and property-manager pages in place of the removed
// words (mid-sentence), in place of a whole removed title or text, and in place of a hidden
// answer ("[removed]/mo" for rent, "Laundry: [removed]", "Section 8: [removed]", a chip).
// It also stands in where no moderator acted: when the redactions cannot be read (a D1 error,
// `loadActiveRedactions` returns WITHHOLD) or a review reaches the card without them
// (`ensureRedacted`), redaction.ts fails closed and every non-empty title, text and comments
// field and every redactable answer on that review shows this marker. Wording that names a
// moderator would be untrue there. Draft wording; `[SLOT]` is the placeholder.
export const REDACTION_MARKER = '[removed]';

// SLOT(owner): what a reviewer reads about why their review came back, one per reason (piece 5,
// send-back). Shown in their profile under the review (above the admin's note and the "Edit &
// Resubmit" link), as `{reason}` in the in-app notification, and as its own paragraph in the
// send-back email. The admin picks the reason by its admin label
// (SEND_BACK_REASON_ADMIN_LABELS); these are the reviewer's words. Each ends with a full stop
// so the admin's note can follow it. Draft wording; a description still `[SLOT]` is left out of
// the email and the notification.
export const SEND_BACK_REASON_DESCRIPTIONS: Record<SendBackReason, string> = {
  names_person: 'Your review names someone. Please take the name out and refer to them by their role instead, like "the super" or "a neighbor."',
  health_other: "Your review mentions someone else's health. Please take that part out. You can still describe the problem itself, like mold or no heat.",
  identifies_you: 'Your title or comments have details that could identify you, like your name, a unit number or exact dates. Please take those out so the review is harder to trace back to you.',
  slurs: 'Your review includes a slur. We do not publish slurs, even in a quote, so please take it out or reword that part.',
  accusation: 'Your review makes a serious claim about one person, which we cannot publish. Please take that claim out and describe what happened and how it affected you instead.',
};

// SLOT(owner): the label on a sent-back review in the reviewer's profile, where a rejected
// review says "Rejected" (piece 5). Draft wording; `[SLOT]` is the placeholder.
export const SEND_BACK_PROFILE_LABEL = 'Sent back for an edit';

// SLOT(owner): the in-app notification a send-back writes (header badge and the profile's
// Notifications tab, which has no button for it, so the text says where to go). `{address}`
// becomes the building's address, `{reason}` the reason's description above (blank while
// unwritten) and `{note}` the admin's note (blank when none). `{note}` is last because the
// admin's note may not end with a full stop. A send-back can come from pending or from live,
// so it says the review is not on the site for now, which is true of both. Built each time the
// notification is read, so changing this later also changes notifications sent before. Draft
// wording.
export const SEND_BACK_NOTIFICATION = 'We sent your review of {address} back to you, so it is not on the site for now. You can edit it and send it again from My Reviews. {reason} {note}';

// SLOT(owner): the send-back email's subject line (piece 5). `{address}` would be replaced with
// the building's address, but the draft leaves the address out of the subject, which shows on
// lock screens. While this or the body below is empty, the send-back and the in-app
// notification still happen and the email is skipped (logged as
// `review_sent_back_email_skipped`). Draft wording.
export const SEND_BACK_EMAIL_SUBJECT = 'We sent your review back for an edit';

// SLOT(owner): the send-back email's opening text (piece 5). Plain text; a blank line starts a
// new paragraph, and `{address}` is replaced with the building's address. After it the email
// adds the reason's description, the admin's note in a box when there is one, and a bare link
// to the profile, in that order, so the last paragraph here leads into the reason. A live
// review can be sent back too (it leaves the site at once), so the text covers both. While
// this is empty the email is skipped (see the subject above). Draft wording.
export const SEND_BACK_EMAIL_BODY = [
  'Thank you for your review of {address}. This is not a rejection. One part needs to change, so we sent it back to you and it is not on the site for now.',
  'You can edit it and send it again from your profile, at the link at the end of this email. We check every review before it goes on the site. If you have a question, reply to this email.',
  'Here is what to change:',
].join('\n\n');

// SLOT(owner): the note at the top of the review form, before any input (piece 6), on
// /review/new and on the edit page a sent-back review is fixed on. It sits above the Privacy
// Notice; the "Before you submit" checklist on the last step lists the same things to leave
// out. Everything it asks is about the public title and comments: the same form asks for the
// unit number and the landlord's or manager's name privately. Renders nothing while empty. To
// try other wording without editing this file, run `npm run dev` and open
// /dev/review-form-note?text=... (no sign-in or data needed). While it is empty,
// `?slotPreview=1` on /review/new, /review/edit/<id> or /dev/review-form-note shows
// REVIEW_FORM_NOTE_PREVIEW in its place on the dev server (never a build). Draft wording.
export const REVIEW_FORM_NOTE =
  'Your title and comments will be public, so keep two things out of them: anything that could identify you, like your name, unit number or exact dates, and the names of neighbors, building staff or anyone else. If you need to mention someone, use their role, like "the super" or "a neighbor."';

/** What `?slotPreview=1` shows in the review form note on the dev server only. Not public wording. */
export const REVIEW_FORM_NOTE_PREVIEW = '[SLOT: review form note]';

/** True when a slot still holds no wording: empty, or still a `[SLOT...]` placeholder. */
export function slotIsEmpty(value: string): boolean {
  const text = value.trim();
  return text === '' || text.startsWith('[SLOT');
}
