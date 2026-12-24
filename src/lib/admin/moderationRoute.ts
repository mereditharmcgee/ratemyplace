// Shared answers for the moderator-tool routes under src/pages/api/admin/reviews/[id]/. Each
// route still runs its own checks in order (401, 403, content type, validation); these only
// spell the responses once.
import type { APIContext } from 'astro';
import { getClientIP } from '../rateLimit';
import type { AdminActor } from '../moderation';

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** 401 or 403 for anyone but a signed-in admin, else null. */
export function adminRefusal(context: APIContext): Response | null {
  if (!context.locals.user) return json(401, { error: 'Authentication required' });
  if (!context.locals.user.isAdmin) return json(403, { error: 'Admin access required' });
  return null;
}

/** 415 unless the request says it carries JSON. Runs before `request.json()`, which throws on anything else. */
export function jsonBodyRefusal(context: APIContext): Response | null {
  const contentType = context.request.headers.get('content-type') || '';
  return contentType.includes('application/json') ? null : json(415, { error: 'Expected a JSON body' });
}

/** The parsed body as an object, or null when it is not a JSON object. */
export async function readJsonObject(context: APIContext): Promise<Record<string, unknown> | null> {
  try {
    const body = await context.request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Call only after `adminRefusal` returned null. */
export function actorOf(context: APIContext): AdminActor {
  return { adminUserId: context.locals.user!.id, adminIp: getClientIP(context) };
}
