/**
 * Which privacy page sentences are true right now, given the owner's wording slots
 * (`ownerSlots.ts`). A few things the page describes happen only once their wording is
 * written: the send-back email is skipped while its subject or body is empty, and the profile
 * and the Notifications tab show a placeholder instead of a reason that is unwritten. The page
 * renders each such sentence only while it holds, and says only what is true otherwise.
 * `privacyPageCopy.test.ts` renders the page with the slots empty and written.
 */
import { sendBackEmailWritten } from './email';
import { SEND_BACK_NOTIFICATION, SEND_BACK_REASON_DESCRIPTIONS, slotIsEmpty } from './ownerSlots';
import { SEND_BACK_REASONS } from './sendBackReasons';

export interface PrivacyPageSlots {
  /** The send-back email goes out (to an author who has not turned status emails off). */
  sendBackEmail: boolean;
  /** A sent-back review's profile entry shows the reason in words: every reason is written. */
  sendBackReasonOnProfile: boolean;
  /** The send-back notification shows the reason and the note: its text is written with both. */
  sendBackReasonInNotifications: boolean;
}

export function privacyPageSlots(): PrivacyPageSlots {
  const reasonsWritten = SEND_BACK_REASONS.every((code) => !slotIsEmpty(SEND_BACK_REASON_DESCRIPTIONS[code]));
  return {
    sendBackEmail: sendBackEmailWritten(),
    sendBackReasonOnProfile: reasonsWritten,
    sendBackReasonInNotifications:
      reasonsWritten &&
      !slotIsEmpty(SEND_BACK_NOTIFICATION) &&
      SEND_BACK_NOTIFICATION.includes('{reason}') &&
      SEND_BACK_NOTIFICATION.includes('{note}'),
  };
}
