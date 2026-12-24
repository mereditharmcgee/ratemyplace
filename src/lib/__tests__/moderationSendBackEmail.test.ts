// The send-back email once the owner has written its slots (privacy round 1, piece 5). The
// slot file is mocked for this whole module with fictional test copy, so these cases hold
// whatever the real slots say; moderationSendBackEmailUnwritten.test.ts covers the empty side
// (no email, a logged skip) and moderationTools.test.ts the slots as written. Same
// mocked-Resend pattern as reviewStatusEmailOptIn.test.ts.
import type { APIContext } from 'astro';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSend = vi.fn();
vi.mock('resend', () => ({
  Resend: class MockResend {
    emails = { send: mockSend };
    constructor(_apiKey: string) {}
  },
}));

vi.mock('../ownerSlots', async (importOriginal) => {
  const original = await importOriginal<typeof import('../ownerSlots')>();
  return {
    ...original,
    SEND_BACK_EMAIL_SUBJECT: 'Test subject for {address}',
    SEND_BACK_EMAIL_BODY: 'Test body about {address}.\n\nSecond test paragraph.',
    // One reason written, the rest placeholders, whatever the real slots hold.
    SEND_BACK_REASON_DESCRIPTIONS: { names_person: '[SLOT]', health_other: '[SLOT]', identifies_you: 'Test reason text.', slurs: '[SLOT]', accusation: '[SLOT]' },
    SEND_BACK_NOTIFICATION: 'Test notice for {address}. {reason} {note}',
  };
});

import { POST as sendBackPost } from '../../pages/api/admin/reviews/[id]/send-back';
import { GET as notificationsGet } from '../../pages/api/notifications/index';
import { flushBackground } from './helpers/flush';
import { ORIGIN, publicSiteDb, seedBuilding, seedReview } from './helpers/publicSite';
import { sqliteAvailable, type TestD1Database } from './helpers/sqliteD1';

const AUTHOR = 'author-rev-1';

function ctx(db: TestD1Database, body: unknown): APIContext {
  const url = `${ORIGIN}/api/admin/reviews/rev-1/send-back`;
  return {
    request: new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '127.0.0.1' }, body: JSON.stringify(body) }),
    url: new URL(url),
    params: { id: 'rev-1' },
    locals: { user: { id: 'admin-public-site', isAdmin: true }, session: null, runtime: { env: { DB: db, SITE_URL: ORIGIN, RESEND_API_KEY: 'k' } } },
  } as unknown as APIContext;
}

describe.skipIf(!sqliteAvailable)('send-back email with the slots written', () => {
  let db: TestD1Database;

  beforeEach(async () => {
    mockSend.mockReset();
    mockSend.mockResolvedValue({ data: { id: 'msg_1' }, error: null });
    db = await publicSiteDb();
    await seedBuilding(db, { id: 'bldg-1', address: '12 Fictional Way' });
    await seedReview(db, { id: 'rev-1', buildingId: 'bldg-1' });
  });

  it('emails an author who has not opted out, with the note escaped', async () => {
    const res = await sendBackPost(ctx(db, { reason: 'identifies_you', note: 'Take out <b>the unit</b> number.' }));
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(mockSend).toHaveBeenCalledOnce());

    const message = mockSend.mock.calls[0][0] as { to: string; subject: string; html: string };
    expect(message.to).toBe(`${AUTHOR}@example.com`);
    expect(message.subject).toBe('Test subject for 12 Fictional Way');
    expect(message.html).toContain('Test body about <strong>12 Fictional Way</strong>.');
    expect(message.html).toContain('Test reason text.');
    expect(message.html).not.toContain('[SLOT');
    expect(message.html).toContain('Second test paragraph.');
    expect(message.html).toContain('&lt;b&gt;the unit&lt;/b&gt;');
    expect(message.html).not.toContain('<b>the unit</b>');
    // Never the rejection email.
    expect(message.subject.toLowerCase()).not.toContain('reject');

    const events = await db.prepare('SELECT event_type FROM notifications WHERE user_id = ?').bind(AUTHOR).all<{ event_type: string }>();
    expect(events.results.map((r) => r.event_type)).toEqual(['review_sent_back']);
  });

  it('sends nothing to an author who turned status emails off', async () => {
    await db.prepare('UPDATE users SET notification_opt_in = 0 WHERE id = ?').bind(AUTHOR).run();
    const res = await sendBackPost(ctx(db, { reason: 'slurs' }));
    await flushBackground();
    expect(res.status).toBe(200);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('leaves a placeholder reason out of the email', async () => {
    await sendBackPost(ctx(db, { reason: 'slurs' }));
    await vi.waitFor(() => expect(mockSend).toHaveBeenCalledOnce());
    expect((mockSend.mock.calls[0][0] as { html: string }).html).not.toContain('[SLOT');
  });

  it('reads a notification sent before the slot was written with the slot as it is now', async () => {
    // A row as a send-back stores it: the reason and note only, no wording.
    await db
      .prepare("INSERT INTO notifications (user_id, event_type, review_id, message) VALUES (?, 'review_sent_back', 'rev-1', ?)")
      .bind(AUTHOR, JSON.stringify({ reason: 'identifies_you', note: 'Fictional note.' }))
      .run();
    await sendBackPost(ctx(db, { reason: 'slurs' }));

    const read = await notificationsGet({
      request: new Request(`${ORIGIN}/api/notifications`),
      locals: { user: { id: AUTHOR }, runtime: { env: { DB: db } } },
    } as unknown as APIContext);
    const { notifications } = (await read.json()) as { notifications: Array<{ message: string }> };
    expect(notifications.map((n) => n.message).sort()).toEqual([
      // The unwritten reason and the missing note read as blank.
      'Test notice for 12 Fictional Way.',
      'Test notice for 12 Fictional Way. Test reason text. Fictional note.',
    ]);
  });
});
