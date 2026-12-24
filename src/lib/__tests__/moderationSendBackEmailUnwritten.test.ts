// The send-back email while its slots are empty (privacy round 1, piece 5): the send-back and
// the in-app notification still happen, the email is skipped and the skip is logged. The email
// slots are mocked empty for this whole module, so this holds whatever the real slots say;
// moderationSendBackEmail.test.ts covers the written side with fixed test copy. Fictional
// names and addresses only.
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockSend = vi.fn();
vi.mock('resend', () => ({
  Resend: class MockResend {
    emails = { send: mockSend };
    constructor(_apiKey: string) {}
  },
}));

vi.mock('../ownerSlots', async (importOriginal) => {
  const original = await importOriginal<typeof import('../ownerSlots')>();
  return { ...original, SEND_BACK_EMAIL_SUBJECT: '', SEND_BACK_EMAIL_BODY: '' };
});

import { POST as sendBackPost } from '../../pages/api/admin/reviews/[id]/send-back';
import { sendBackEmailWritten } from '../email';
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

describe.skipIf(!sqliteAvailable)('send-back email with its slots empty', () => {
  let db: TestD1Database;
  let logSpy: ReturnType<typeof vi.spyOn>;

  function loggedEvents(): string[] {
    return logSpy.mock.calls.map((call: unknown[]) => {
      try {
        return (JSON.parse(String(call[0])) as { event?: string }).event ?? '';
      } catch {
        return '';
      }
    });
  }

  beforeEach(async () => {
    mockSend.mockReset();
    mockSend.mockResolvedValue({ data: { id: 'msg_1' }, error: null });
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    db = await publicSiteDb();
    await seedBuilding(db, { id: 'bldg-1', address: '12 Fictional Way' });
    await seedReview(db, { id: 'rev-1', buildingId: 'bldg-1' });
  });
  afterEach(() => logSpy.mockRestore());

  it('counts as not written', () => {
    expect(sendBackEmailWritten()).toBe(false);
  });

  it('sends no email and logs the skip, and still writes the notification', async () => {
    const res = await sendBackPost(ctx(db, { reason: 'names_person', note: 'Fictional note.' }));
    await flushBackground();
    expect(res.status).toBe(200);
    expect(mockSend).not.toHaveBeenCalled();
    expect(loggedEvents()).toContain('review_sent_back_email_skipped');
    const failures = await db.prepare("SELECT COUNT(*) AS n FROM app_settings WHERE key LIKE 'email_%'").first<{ n: number }>();
    expect(failures?.n ?? 0).toBe(0);
    const events = await db.prepare('SELECT event_type FROM notifications WHERE user_id = ?').bind(AUTHOR).all<{ event_type: string }>();
    expect(events.results.map((r) => r.event_type)).toEqual(['review_sent_back']);
  });

  it('does not log a skipped email for an author who turned status emails off', async () => {
    await db.prepare('UPDATE users SET notification_opt_in = 0 WHERE id = ?').bind(AUTHOR).run();
    await sendBackPost(ctx(db, { reason: 'slurs' }));
    await flushBackground();
    expect(mockSend).not.toHaveBeenCalled();
    expect(loggedEvents()).not.toContain('review_sent_back_email_skipped');
  });
});
