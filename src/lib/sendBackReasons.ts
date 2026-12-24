/**
 * The canned reasons an admin can give when sending a review back to its author (privacy
 * round 1, piece 5), and the one test for a sent-back review.
 *
 * A send-back is not a status of its own: the review is `status = 'rejected'` with
 * `sent_back_at` set (migration 0044). Every place that treats a rejected review specially
 * asks `isSentBack` first, so a sent-back review gets neither the rejection email, the
 * rejection notification nor the "Rejected" label.
 *
 * Client leaf: the admin reviews island and the profile island import it, so it has no
 * runtime imports (`clientLeafModules.test.ts`).
 */

/** Stored in `reviews.sent_back_reason`; the CHECK list in migration 0044 is the same list. */
export const SEND_BACK_REASONS = ['names_person', 'health_other', 'identifies_you', 'slurs', 'accusation'] as const;

export type SendBackReason = (typeof SEND_BACK_REASONS)[number];

/**
 * Admin-only labels: the owner's own words from the round 1 brief. Never shown to a reviewer;
 * what the reviewer reads is `SEND_BACK_REASON_DESCRIPTIONS` in `ownerSlots.ts`.
 */
export const SEND_BACK_REASON_ADMIN_LABELS: Record<SendBackReason, string> = {
  names_person: 'names a person',
  health_other: 'health details about someone else',
  identifies_you: 'identifies you',
  slurs: 'slurs',
  accusation: 'accusation against an individual',
};

export function isSendBackReason(value: unknown): value is SendBackReason {
  return typeof value === 'string' && (SEND_BACK_REASONS as readonly string[]).includes(value);
}

/** A review an admin sent back and its author has not resubmitted yet. */
export function isSentBack(review: { status?: string | null; sent_back_at?: number | null }): boolean {
  return review.status === 'rejected' && review.sent_back_at != null;
}

/** The longest note an admin can attach to a send-back. */
export const SEND_BACK_NOTE_MAX = 1000;
