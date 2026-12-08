import type { APIContext } from 'astro';
import { getDB } from '../../../../../lib/db';
import { getEnv } from '../../../../../lib/runtime';
import { logError, logInfo } from '../../../../../lib/logger';
import { sendBackReview } from '../../../../../lib/moderation';
import { createNotification, wantsReviewStatusEmail } from '../../../../../lib/notifications';
import { sendBackEmailWritten, sendReviewSentBackEmail } from '../../../../../lib/email';
import { trackSend } from '../../../../../lib/trackSend';
import { isSendBackReason, SEND_BACK_NOTE_MAX } from '../../../../../lib/sendBackReasons';
import { actorOf, adminRefusal, json, jsonBodyRefusal, readJsonObject } from '../../../../../lib/admin/moderationRoute';

/**
 * POST /api/admin/reviews/[id]/send-back: return a review to its author with one of the canned
 * reasons (`SEND_BACK_REASONS`) and an optional note. Body `{ reason, note? }`.
 *
 * The review leaves the public site at once (status 'rejected' plus sent_back_at, so every
 * public query, which reads only 'approved', drops it) and shows in the author's profile as a
 * review to edit and resubmit. Audited as review_sent_back.
 *
 * Notifying the author, never the rejection notice or email:
 * - always an in-app notification (`review_sent_back`): the header badge and the profile's
 *   Notifications tab. It stores only the reason and note; its sentence is the owner's slot,
 *   built when it is read (`notificationMessage`);
 * - an email when the author has not turned off status emails (the rejection email's rule)
 *   and the owner has written the email's slots. Until she has, the email is skipped and the
 *   skip is logged as `review_sent_back_email_skipped`.
 */
export async function POST(context: APIContext): Promise<Response> {
  const refused = adminRefusal(context) ?? jsonBodyRefusal(context);
  if (refused) return refused;
  const reviewId = context.params.id;
  if (!reviewId) return json(400, { error: 'Review ID required' });

  const body = await readJsonObject(context);
  if (!body) return json(400, { error: 'Invalid JSON body' });
  const { reason, note } = body;
  if (!isSendBackReason(reason)) return json(400, { error: 'Unknown reason', details: [{ field: 'reason', message: 'Pick one of the listed reasons' }] });
  if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > SEND_BACK_NOTE_MAX)) {
    return json(400, { error: 'Invalid note', details: [{ field: 'note', message: `At most ${SEND_BACK_NOTE_MAX} characters` }] });
  }
  const noteText = typeof note === 'string' && note.trim() !== '' ? note.trim() : null;

  try {
    const db = getDB(context);
    const result = await sendBackReview(db, reviewId, reason, noteText, actorOf(context));
    if (!result.ok) return json(result.status, { error: result.error });
    const author = result.value;

    await createNotification(db, {
      userId: author.userId,
      eventType: 'review_sent_back',
      reviewId,
      buildingAddress: author.buildingAddress,
      sentBack: { reason, note: noteText },
    });

    if (author.email && wantsReviewStatusEmail(author.notificationOptIn)) {
      if (sendBackEmailWritten()) {
        const env = getEnv(context);
        trackSend(
          context,
          'review_sent_back',
          author.email,
          sendReviewSentBackEmail(env.RESEND_API_KEY, env.SITE_URL || 'https://ratemyplace.org', author.email, author.buildingAddress, reason, noteText),
        );
      } else {
        logInfo('review_sent_back_email_skipped', { reviewId, reason: 'email_slot_empty' });
      }
    }

    return json(200, { data: { status: 'rejected', sentBack: true } });
  } catch (error) {
    logError('admin_review_send_back_failed', { reviewId, error: error instanceof Error ? error.message : String(error) });
    return json(500, { error: 'Failed to send the review back' });
  }
}
