/**
 * Notifications helper
 *
 * Creates notification records for tenant-facing events.
 * Best-effort: swallows errors so callers are never broken.
 */
import { SEND_BACK_NOTIFICATION, SEND_BACK_REASON_DESCRIPTIONS, slotIsEmpty } from './ownerSlots';
import { isSendBackReason, type SendBackReason } from './sendBackReasons';

import { logError } from './logger';

/**
 * Every value here must also be in the `notifications.event_type` CHECK (latest rebuild:
 * migration 0042, which kept 0037's two proof-of-address events). A value the CHECK lacks
 * fails the insert, which createNotification swallows and logs as `notification_write_failed`.
 */
export type NotificationEventType =
  | 'review_approved'
  | 'review_rejected'
  | 'review_disputed'
  | 'dispute_resolved'
  // Proof-of-address decisions (migration 0037).
  | 'verification_approved'
  | 'verification_rejected'
  // An admin returned the review to its author (privacy round 1). The wording is the owner's
  // slot, built when the notification is read (`notificationMessage`); the CHECK list in
  // migration 0042 carries the value.
  | 'review_sent_back';

/** Event types whose message is written once, when the notification is created. */
type StoredMessageEvent = Exclude<NotificationEventType, 'review_sent_back'>;

export const EVENT_MESSAGES: Record<StoredMessageEvent, (address: string) => string> = {
  review_approved: (address) =>
    `Your review of ${address} has been approved and is now live.`,
  review_rejected: (address) =>
    `Your review of ${address} was not approved. See your dashboard for details.`,
  review_disputed: (address) =>
    `Your review of ${address} has been disputed by the landlord.`,
  dispute_resolved: (address) =>
    `The dispute on your review of ${address} has been resolved.`,
  // Proof-of-address decisions. The rejection reason is not repeated here: My Reviews shows
  // it beside the review, with the way to send a different document. A document can be
  // approved while its review is still pending or after it was rejected, when readers see no
  // review at all, so the approval says the review "has" the badge, not that it "shows" one.
  verification_approved: (address) =>
    `We verified your tenancy at ${address}. Your review now has a Residency verified badge.`,
  verification_rejected: (address) =>
    `We could not verify your tenancy at ${address} with the document you sent. See My Reviews for what to do next.`,
};

/**
 * What a review_sent_back notification stores in `message`: only the reason code and the
 * admin's note, as JSON. The sentence the reviewer reads is built from the owner's slot each
 * time the notification is read, so filling or changing SEND_BACK_NOTIFICATION later also
 * fixes notifications written before.
 */
export interface SentBackPayload {
  reason: SendBackReason;
  note: string | null;
}

function fillSlot(template: string, values: Record<string, string>): string {
  return template.replace(/\{(address|reason|note)\}/g, (_, key: string) => values[key] ?? '');
}

/**
 * The text a notification row shows its reader. Every type but review_sent_back is the stored
 * message. A review_sent_back row is built now from SEND_BACK_NOTIFICATION: `{address}` is the
 * building's current address, `{reason}` the reason's description (blank while that slot is
 * unwritten) and `{note}` the admin's note (blank when none). A row that does not parse is
 * shown as stored.
 */
export function notificationMessage(row: { event_type: string; message: string; building_address?: string | null }): string {
  if (row.event_type !== 'review_sent_back') return row.message;
  let payload: Partial<SentBackPayload>;
  try {
    payload = JSON.parse(row.message) as Partial<SentBackPayload>;
  } catch {
    return row.message;
  }
  if (!payload || typeof payload !== 'object' || !isSendBackReason(payload.reason)) return row.message;
  const description = SEND_BACK_REASON_DESCRIPTIONS[payload.reason];
  return fillSlot(SEND_BACK_NOTIFICATION, {
    address: row.building_address ?? '',
    reason: slotIsEmpty(description) ? '' : description,
    note: typeof payload.note === 'string' ? payload.note : '',
  })
    // A blank {reason} or {note} leaves doubled or trailing spaces; tidy them.
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Whether a review's author gets email about its status: the profile setting "Email me when
 * my review status changes", stored as `users.notification_opt_in`. Only an explicit 0 opts
 * out; 1 is the column default and NULL reads as opted in. In-app notifications are written
 * either way.
 */
export function wantsReviewStatusEmail(optIn: number | null | undefined): boolean {
  return optIn !== 0;
}

export interface CreateNotificationParams {
  userId: string;
  eventType: NotificationEventType;
  reviewId: string;
  buildingAddress: string;
  /** review_sent_back only: what the message stores (see `SentBackPayload`). */
  sentBack?: SentBackPayload;
}

/**
 * Insert a notification row for a user.
 * Best-effort: logs error but never throws.
 */
export async function createNotification(
  db: any,
  params: CreateNotificationParams
): Promise<void> {
  try {
    const message =
      params.eventType === 'review_sent_back'
        ? JSON.stringify({ reason: params.sentBack?.reason ?? null, note: params.sentBack?.note ?? null })
        : EVENT_MESSAGES[params.eventType](params.buildingAddress);

    await db
      .prepare(
        `INSERT INTO notifications (user_id, event_type, review_id, message)
         VALUES (?, ?, ?, ?)`
      )
      .bind(params.userId, params.eventType, params.reviewId, message)
      .run();
  } catch (error) {
    // Structured, with the event type, so a CHECK that lacks a new event (a migration not yet
    // applied) is greppable. Never the address or the message: they name the building.
    logError('notification_write_failed', {
      eventType: params.eventType,
      reviewId: params.reviewId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
