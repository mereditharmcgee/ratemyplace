import type { APIContext } from 'astro';
import { getDB } from '../../../../../../lib/db';
import { logError } from '../../../../../../lib/logger';
import { REDACTION_NOTE_MAX, undoRedaction } from '../../../../../../lib/moderation';
import { actorOf, adminRefusal, json, readJsonObject } from '../../../../../../lib/admin/moderationRoute';

/**
 * DELETE /api/admin/reviews/[id]/redactions/[redactionId]: undo a redaction. The row is kept,
 * marked undone, and the public version shows the text again. An optional JSON body
 * `{ note }` is kept with the undo. Audited as review_redaction_undone.
 */
export async function DELETE(context: APIContext): Promise<Response> {
  const refused = adminRefusal(context);
  if (refused) return refused;
  const reviewId = context.params.id;
  const redactionId = Number(context.params.redactionId);
  if (!reviewId || !Number.isInteger(redactionId) || redactionId <= 0) return json(400, { error: 'Review and redaction IDs required' });

  let note: string | null = null;
  if ((context.request.headers.get('content-type') || '').includes('application/json')) {
    const body = await readJsonObject(context);
    const raw = body?.note;
    if (raw !== undefined && raw !== null && (typeof raw !== 'string' || raw.length > REDACTION_NOTE_MAX)) {
      return json(400, { error: 'Invalid note', details: [{ field: 'note', message: `At most ${REDACTION_NOTE_MAX} characters` }] });
    }
    note = (raw as string | null | undefined) ?? null;
  }

  try {
    const result = await undoRedaction(getDB(context), reviewId, redactionId, note, actorOf(context));
    if (!result.ok) return json(result.status, { error: result.error });
    return json(200, { data: { undone: true } });
  } catch (error) {
    logError('admin_review_redaction_undo_failed', { reviewId, redactionId, error: error instanceof Error ? error.message : String(error) });
    return json(500, { error: 'Failed to undo the redaction' });
  }
}
