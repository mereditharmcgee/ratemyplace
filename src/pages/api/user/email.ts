import type { APIContext } from 'astro';
import { getDB } from '../../../lib/db';
import { verifyPassword } from '../../../lib/password';
import { validateEmail } from '../../../lib/userSettings';

export async function PATCH(context: APIContext): Promise<Response> {
  if (!context.locals.user) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  let body: { currentPassword?: string; newEmail?: string };
  try {
    body = await context.request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const { currentPassword, newEmail } = body;

  if (!newEmail) {
    return new Response(JSON.stringify({ error: 'New email is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Validate email format
  const emailResult = validateEmail(newEmail);
  if (!emailResult.valid) {
    return new Response(JSON.stringify({ error: emailResult.error }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }
  const normalizedEmail = emailResult.value!;

  try {
    const db = getDB(context);
    const userId = context.locals.user.id;

    const dbUser = await db.prepare(
      'SELECT hashed_password, google_id FROM users WHERE id = ?'
    )
      .bind(userId)
      .first<{ hashed_password: string | null; google_id: string | null }>();

    if (!dbUser) {
      return new Response(JSON.stringify({ error: 'User not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Block Google OAuth users from changing email
    if (dbUser.google_id !== null) {
      return new Response(
        JSON.stringify({ error: 'You signed in with Google, so your email address cannot be changed here. Contact us to change it.' }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    }

    // Unexpected state: no hashed password and no google_id
    if (dbUser.hashed_password === null) {
      return new Response(JSON.stringify({ error: 'Cannot update email for this account' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Require current password for email changes
    if (!currentPassword) {
      return new Response(JSON.stringify({ error: 'Current password is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const isValid = await verifyPassword(currentPassword, dbUser.hashed_password);
    if (!isValid) {
      return new Response(JSON.stringify({ error: 'Current password is incorrect' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Check email uniqueness
    const existing = await db.prepare(
      'SELECT id FROM users WHERE email = ? AND id != ?'
    )
      .bind(normalizedEmail, userId)
      .first<{ id: string }>();

    if (existing) {
      return new Response(JSON.stringify({ error: 'This email is already in use' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Update email and reset verification status. The account's outstanding verification
    // links go in the same batch: a link sent to the previous address must not verify the
    // new, unproven one.
    await db.batch([
      db.prepare(
        'UPDATE users SET email = ?, email_verified = 0, updated_at = unixepoch() WHERE id = ?'
      ).bind(normalizedEmail, userId),
      db.prepare('DELETE FROM verification_tokens WHERE user_id = ?').bind(userId),
    ]);

    return new Response(
      JSON.stringify({ success: true, message: 'Email address changed. To confirm it, reload this page and choose Send Verification Email.' }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  } catch (err) {
    console.error('Email update error:', err);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
