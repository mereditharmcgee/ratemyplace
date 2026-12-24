import type { APIContext } from 'astro';
import { getDB } from '../../../../../lib/db';
import { logError } from '../../../../../lib/logger';
import { createRedaction, REDACTION_NOTE_MAX } from '../../../../../lib/moderation';
import { isRedactionField } from '../../../../../lib/redactionFields';
import { actorOf, adminRefusal, json, jsonBodyRefusal, readJsonObject } from '../../../../../lib/admin/moderationRoute';

/**
 * POST /api/admin/reviews/[id]/redactions: hide part of a text field, or a whole field, from
 * the public version of the review. Body `{ field, kind: 'span' | 'field', start?, end?, note? }`;
 * a span is [start, end) in the field's current text. The review row is not changed. Audited
 * as review_redacted.
 */
export async function POST(context: APIContext): Promise<Response> {
  const refused = adminRefusal(context) ?? jsonBodyRefusal(context);
  if (refused) return refused;
  const reviewId = context.params.id;
  if (!reviewId) return json(400, { error: 'Review ID required' });

  const body = await readJsonObject(context);
  if (!body) return json(400, { error: 'Invalid JSON body' });
  const { field, kind, start, end, note } = body;
  if (!isRedactionField(field)) return json(400, { error: 'Unknown field', details: [{ field: 'field', message: 'Not a redactable field' }] });
  if (kind !== 'span' && kind !== 'field') return json(400, { error: 'Unknown kind', details: [{ field: 'kind', message: "Use 'span' or 'field'" }] });
  if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > REDACTION_NOTE_MAX)) {
    return json(400, { error: 'Invalid note', details: [{ field: 'note', message: `At most ${REDACTION_NOTE_MAX} characters` }] });
  }

  try {
    const result = await createRedaction(
      getDB(context),
      reviewId,
      { field, kind, start: start as number | undefined, end: end as number | undefined, note: (note as string | null | undefined) ?? null },
      actorOf(context),
    );
    if (!result.ok) return json(result.status, { error: result.error });
    return json(200, { data: result.value });
  } catch (error) {
    logError('admin_review_redact_failed', { reviewId, error: error instanceof Error ? error.message : String(error) });
    return json(500, { error: 'Failed to redact' });
  }
}
