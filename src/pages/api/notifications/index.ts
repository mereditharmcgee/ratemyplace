import type { APIContext } from 'astro';
import { getDB } from '../../../lib/db';
import { notificationMessage } from '../../../lib/notifications';

interface Notification {
  id: number;
  event_type: string;
  review_id: string | null;
  message: string;
  read_at: number | null;
  created_at: number;
}

/**
 * GET /api/notifications
 * Returns the authenticated user's notifications ordered by created_at DESC.
 */
export async function GET(context: APIContext): Promise<Response> {
  if (!context.locals.user) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const db = getDB(context);

    // The building's address comes along for messages built at read time (a send-back's is
    // the owner's slot, see notificationMessage); every other message is the stored one.
    const { results } = await db
      .prepare(
        `SELECT n.id, n.event_type, n.review_id, n.message, n.read_at, n.created_at, b.address AS building_address
         FROM notifications n
         LEFT JOIN reviews r ON r.id = n.review_id
         LEFT JOIN buildings b ON b.id = r.building_id
         WHERE n.user_id = ?
         ORDER BY n.created_at DESC LIMIT 50`
      )
      .bind(context.locals.user.id)
      .all<Notification & { building_address: string | null }>();

    const notifications: Notification[] = (results ?? []).map(({ building_address, ...row }) => ({
      ...row,
      message: notificationMessage({ ...row, building_address }),
    }));

    return new Response(JSON.stringify({ notifications }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Error fetching notifications:', error);
    return new Response(JSON.stringify({ error: 'Failed to fetch notifications' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * PATCH /api/notifications
 * Marks all unread notifications as read for the authenticated user.
 */
export async function PATCH(context: APIContext): Promise<Response> {
  if (!context.locals.user) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const db = getDB(context);

    await db
      .prepare(
        'UPDATE notifications SET read_at = unixepoch() WHERE user_id = ? AND read_at IS NULL'
      )
      .bind(context.locals.user.id)
      .run();

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Error marking notifications as read:', error);
    return new Response(JSON.stringify({ error: 'Failed to mark notifications as read' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
