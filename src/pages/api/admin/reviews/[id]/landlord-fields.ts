import type { APIContext } from 'astro';
import { getDB } from '../../../../../lib/db';
import { logError } from '../../../../../lib/logger';
import { updateLandlordFields } from '../../../../../lib/moderation';
import { actorOf, adminRefusal, json, jsonBodyRefusal, readJsonObject } from '../../../../../lib/admin/moderationRoute';

/**
 * PATCH /api/admin/reviews/[id]/landlord-fields: correct the landlord or property manager name
 * the reviewer typed (admin-only fields, never public). Body
 * `{ landlord_name?, property_manager_name? }`; a blank value clears the field. Audited as
 * review_landlord_updated with each changed field's old and new value. The building's linked
 * landlord is a separate edit (LandlordLinkPanel, PATCH /api/admin/buildings/[id]).
 */
export async function PATCH(context: APIContext): Promise<Response> {
  const refused = adminRefusal(context) ?? jsonBodyRefusal(context);
  if (refused) return refused;
  const reviewId = context.params.id;
  if (!reviewId) return json(400, { error: 'Review ID required' });

  const body = await readJsonObject(context);
  if (!body) return json(400, { error: 'Invalid JSON body' });
  const request: { landlord_name?: string | null; property_manager_name?: string | null } = {};
  for (const field of ['landlord_name', 'property_manager_name'] as const) {
    if (!(field in body)) continue;
    const value = body[field];
    if (value !== null && typeof value !== 'string') {
      return json(400, { error: 'Invalid value', details: [{ field, message: 'Must be text or null' }] });
    }
    request[field] = value;
  }

  try {
    const result = await updateLandlordFields(getDB(context), reviewId, request, actorOf(context));
    if (!result.ok) return json(result.status, { error: result.error });
    return json(200, { data: result.value });
  } catch (error) {
    logError('admin_review_landlord_fields_failed', { reviewId, error: error instanceof Error ? error.message : String(error) });
    return json(500, { error: 'Failed to update the landlord fields' });
  }
}
