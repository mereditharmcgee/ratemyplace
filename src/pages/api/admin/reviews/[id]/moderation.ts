import type { APIContext } from 'astro';
import { getDB } from '../../../../../lib/db';
import { logError } from '../../../../../lib/logger';
import { loadModeration } from '../../../../../lib/moderation';
import { adminRefusal, json } from '../../../../../lib/admin/moderationRoute';

/**
 * GET /api/admin/reviews/[id]/moderation: the review's redactions (with the removed text and
 * how each stands now), its send-back state, the reviewer-typed landlord fields and the
 * author's edit history. Admin only; the removed text is never in any public response.
 */
export async function GET(context: APIContext): Promise<Response> {
  const refused = adminRefusal(context);
  if (refused) return refused;
  const reviewId = context.params.id;
  if (!reviewId) return json(400, { error: 'Review ID required' });
  try {
    const view = await loadModeration(getDB(context), reviewId);
    if (!view) return json(404, { error: 'Review not found' });
    return json(200, { data: view });
  } catch (error) {
    logError('admin_review_moderation_read_failed', { reviewId, error: error instanceof Error ? error.message : String(error) });
    return json(500, { error: 'Failed to load moderation details' });
  }
}
