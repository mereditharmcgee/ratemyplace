// The moderator tools (privacy round 1, piece 5), end to end against every migration: the
// admin routes under /api/admin/reviews/[id]/, the author's edit route, and every public
// surface a reader or crawler can reach (publicSite helpers). Fictional names and addresses
// only. The send-back cases here read the slots as they are written; the email with fixed test
// copy is in moderationSendBackEmail.test.ts and the email while its slots are empty in
// moderationSendBackEmailUnwritten.test.ts, because each mocks the slot file for the whole
// module.
import type { APIContext } from 'astro';
import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockSend = vi.fn();
vi.mock('resend', () => ({
  Resend: class MockResend {
    emails = { send: mockSend };
    constructor(_apiKey: string) {}
  },
}));
vi.mock('../ownerNotify', () => ({ queueOwnerNotice: vi.fn() }));

import { GET as moderationGet } from '../../pages/api/admin/reviews/[id]/moderation';
import { POST as redactPost } from '../../pages/api/admin/reviews/[id]/redactions';
import { DELETE as undoDelete } from '../../pages/api/admin/reviews/[id]/redactions/[redactionId]';
import { PATCH as landlordPatch } from '../../pages/api/admin/reviews/[id]/landlord-fields';
import { POST as sendBackPost } from '../../pages/api/admin/reviews/[id]/send-back';
import { PATCH as adminReviewPatch } from '../../pages/api/admin/reviews/[id]';
import { GET as adminReviewsList } from '../../pages/api/admin/reviews/index';
import { PATCH as adminBuildingPatch } from '../../pages/api/admin/buildings/[id]';
import { GET as authorReviewGet, PATCH as authorPatch } from '../../pages/api/reviews/[id]';
import { GET as userReviewsGet } from '../../pages/api/reviews/user';
import { GET as notificationsGet } from '../../pages/api/notifications/index';
import ReviewListItem from '../../components/profile/ReviewListItem';
import {
  REDACTION_MARKER,
  SEND_BACK_EMAIL_SUBJECT,
  SEND_BACK_NOTIFICATION,
  SEND_BACK_PROFILE_LABEL,
  SEND_BACK_REASON_DESCRIPTIONS,
  slotIsEmpty,
} from '../ownerSlots';
import { sendBackEmailWritten } from '../email';
import { STALE_REDACTION_ERROR } from '../moderation';
import { redactReview, type RedactionRow } from '../redaction';
import { rentRangeLabel, squareFootageRangeLabel } from '../reviewDisplay';
import { REVISION_COLUMNS } from '../reviewRevisions';
import type { ModerationView } from '../moderation';
import type { UserReview } from '../api-types';
import { flushBackground } from './helpers/flush';
import {
  headOf,
  ORIGIN,
  publicJson,
  publicSiteDb,
  renderBuilding,
  renderLandlord,
  renderManager,
  seedBuilding,
  seedLandlord,
  seedManager,
  seedReview,
} from './helpers/publicSite';
import { sqliteAvailable, type TestD1Database } from './helpers/sqliteD1';

const ADMIN = { id: 'admin-public-site', isAdmin: true };
const AUTHOR = 'author-rev-1';
// A fictional name and phrase that must never reach a public surface once redacted.
const SECRET = 'Quillfeather Zephyrine';
const TEXT = `The radiators clanked all winter and ${SECRET} from the second floor kept the hallway clean. Repairs took weeks.`;

type Init = { method?: string; body?: unknown; params?: Record<string, string>; user?: unknown; rawBody?: string; env?: Record<string, unknown> };

function ctx(db: TestD1Database, path: string, init: Init = {}): APIContext {
  const url = `${ORIGIN}${path}`;
  const hasBody = init.body !== undefined || init.rawBody !== undefined;
  const request = new Request(url, {
    method: init.method ?? 'GET',
    headers: {
      'X-Forwarded-For': '127.0.0.1',
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(init.rawBody !== undefined ? { 'Content-Type': 'text/plain' } : {}),
    },
    body: hasBody ? (init.rawBody ?? JSON.stringify(init.body)) : undefined,
  });
  return {
    request,
    url: new URL(url),
    params: init.params ?? {},
    locals: {
      user: init.user === undefined ? ADMIN : init.user,
      session: null,
      runtime: { env: { DB: db, SITE_URL: ORIGIN, RESEND_API_KEY: 'k', ...init.env } },
    },
  } as unknown as APIContext;
}

/** Text as email.ts escapes it into the send-back email's HTML. */
function escapeForEmail(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function seedSite(db: TestD1Database): Promise<void> {
  await seedLandlord(db, { id: 'll-1', name: 'Fictional Holdings LLC', slug: 'fictional-holdings' });
  await seedManager(db, { id: 'pm-1', name: 'Imaginary Property Management', slug: 'imaginary-pm' });
  await seedBuilding(db, { id: 'bldg-1', slug: 'bldg-1', address: '12 Fictional Way', landlordId: 'll-1', managerId: 'pm-1' });
  await seedReview(db, {
    id: 'rev-1',
    buildingId: 'bldg-1',
    review_title: 'Warm enough, slow repairs',
    review_text: TEXT,
    rent_amount: 2345,
    landlord_name: 'Invented Realty',
  });
}

const redact = (db: TestD1Database, body: unknown, user?: unknown) =>
  redactPost(ctx(db, '/api/admin/reviews/rev-1/redactions', { method: 'POST', body, params: { id: 'rev-1' }, user }));

async function moderation(db: TestD1Database): Promise<ModerationView> {
  const res = await moderationGet(ctx(db, '/api/admin/reviews/rev-1/moderation', { params: { id: 'rev-1' } }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: ModerationView }).data;
}

async function publicSurfaces(db: TestD1Database): Promise<string[]> {
  const pages = [await renderBuilding(db, 'bldg-1'), await renderLandlord(db, 'fictional-holdings'), await renderManager(db, 'imaginary-pm')];
  for (const page of pages) expect(page.status).toBe(200);
  const json = await publicJson(db, '12 Fictional');
  return [...pages.map((p) => p.html), ...json.map((j) => j.body)];
}

async function auditRows(db: TestD1Database, action: string): Promise<Array<{ entity_id: string; old_value: string | null; new_value: string | null; notes: string | null; admin_user_id: string }>> {
  const { results } = await db
    .prepare('SELECT entity_id, old_value, new_value, notes, admin_user_id FROM audit_logs WHERE action_type = ? ORDER BY id')
    .bind(action)
    .all<{ entity_id: string; old_value: string | null; new_value: string | null; notes: string | null; admin_user_id: string }>();
  return results;
}

async function authorEdit(db: TestD1Database, body: Record<string, unknown>): Promise<Response> {
  return authorPatch(ctx(db, '/api/reviews/rev-1', { method: 'PATCH', body, params: { id: 'rev-1' }, user: { id: AUTHOR, emailVerified: true } }));
}

describe.skipIf(!sqliteAvailable)('redaction', () => {
  let db: TestD1Database;
  beforeEach(async () => {
    db = await publicSiteDb();
    await seedSite(db);
  });

  it('shows the words on every public review surface before any redaction (control)', async () => {
    const pages = [await renderBuilding(db, 'bldg-1'), await renderLandlord(db, 'fictional-holdings'), await renderManager(db, 'imaginary-pm')];
    for (const page of pages) expect(page.html).toContain(SECRET);
    // Rent shows as a range on every building (reviewDisplay.ts), never the exact amount.
    expect(pages[0].html).toContain(rentRangeLabel(2345) as string);
  });

  it('hides a span on the building, landlord and property-manager pages, with the marker in its place', async () => {
    const start = TEXT.indexOf(SECRET);
    const res = await redact(db, { field: 'review_text', kind: 'span', start, end: start + SECRET.length, note: 'names a neighbour' });
    expect(res.status).toBe(200);

    const pages = [await renderBuilding(db, 'bldg-1'), await renderLandlord(db, 'fictional-holdings'), await renderManager(db, 'imaginary-pm')];
    for (const page of pages) {
      expect(page.html).not.toContain(SECRET);
      expect(page.html).not.toContain('Quillfeather');
      expect(headOf(page.html)).not.toContain('Quillfeather');
      expect(page.html).toContain(REDACTION_MARKER);
      // The rest of the review still shows.
      expect(page.html).toContain('The radiators clanked all winter');
    }
    for (const body of (await publicJson(db, 'Quillfeather')).map((j) => j.body)) expect(body).not.toContain('Quillfeather');

    // The stored review is unchanged; the original is kept privately.
    const row = await db.prepare("SELECT review_text FROM reviews WHERE id = 'rev-1'").first<{ review_text: string }>();
    expect(row?.review_text).toBe(TEXT);
    const kept = await db.prepare("SELECT original_text, note, created_by FROM review_redactions WHERE review_id = 'rev-1'").first();
    expect(kept).toEqual({ original_text: SECRET, note: 'names a neighbour', created_by: ADMIN.id });
  });

  it('hides a whole text field and an answer field', async () => {
    expect((await redact(db, { field: 'review_text', kind: 'field' })).status).toBe(200);
    expect((await redact(db, { field: 'rent_amount', kind: 'field' })).status).toBe(200);
    for (const surface of await publicSurfaces(db)) {
      expect(surface).not.toContain('radiators clanked');
      expect(surface).not.toContain('2,250');
      expect(surface).not.toContain('2345');
    }
    const building = await renderBuilding(db, 'bldg-1');
    expect(building.html).toContain(REDACTION_MARKER);
    // The title was not redacted.
    expect(building.html).toContain('Warm enough, slow repairs');
  });

  it('never writes the hidden words into the audit row', async () => {
    const start = TEXT.indexOf(SECRET);
    await redact(db, { field: 'review_text', kind: 'span', start, end: start + SECRET.length });
    const [row] = await auditRows(db, 'review_redacted');
    expect(row.entity_id).toBe('rev-1');
    expect(row.admin_user_id).toBe(ADMIN.id);
    expect(JSON.stringify(row)).not.toContain('Quillfeather');
    expect(JSON.parse(row.new_value!)).toMatchObject({ field: 'review_text', kind: 'span', start, end: start + SECRET.length, length: SECRET.length });
  });

  it('undo puts the words back and is audited', async () => {
    const start = TEXT.indexOf(SECRET);
    const created = (await (await redact(db, { field: 'review_text', kind: 'span', start, end: start + SECRET.length })).json()) as { data: { id: number } };
    const id = String(created.data.id);

    const res = await undoDelete(ctx(db, `/api/admin/reviews/rev-1/redactions/${id}`, { method: 'DELETE', body: { note: 'checked, fine' }, params: { id: 'rev-1', redactionId: id } }));
    expect(res.status).toBe(200);

    expect((await renderBuilding(db, 'bldg-1')).html).toContain(SECRET);
    const [undo] = await auditRows(db, 'review_redaction_undone');
    expect(undo.entity_id).toBe('rev-1');
    expect(undo.notes ?? undo.new_value).toContain('checked, fine');
    const row = await db.prepare('SELECT undone_at, undone_by, undo_note FROM review_redactions WHERE id = ?').bind(Number(id)).first<{ undone_at: number | null; undone_by: string; undo_note: string }>();
    expect(row?.undone_at).not.toBeNull();
    expect(row?.undone_by).toBe(ADMIN.id);
    expect(row?.undo_note).toBe('checked, fine');
    expect((await moderation(db)).redactions[0].status).toBe('undone');

    // A second undo of the same redaction is refused.
    const again = await undoDelete(ctx(db, `/api/admin/reviews/rev-1/redactions/${id}`, { method: 'DELETE', params: { id: 'rev-1', redactionId: id } }));
    expect(again.status).toBeGreaterThanOrEqual(400);
  });

  it('re-finds the words after an author edit moves them, and marks the redaction stale once they are gone', async () => {
    const start = TEXT.indexOf(SECRET);
    await redact(db, { field: 'review_text', kind: 'span', start, end: start + SECRET.length });
    expect((await moderation(db)).redactions[0].status).toBe('active');

    // The author adds a sentence in front: the words move, and are still hidden.
    expect((await authorEdit(db, { review_text: `Update after a year. ${TEXT}` })).status).toBe(200);
    expect((await moderation(db)).redactions[0].status).toBe('refound');
    // The edit sent it back to pending; approve it again to read the public page.
    await db.prepare("UPDATE reviews SET status = 'approved' WHERE id = 'rev-1'").run();
    let html = (await renderBuilding(db, 'bldg-1')).html;
    expect(html).not.toContain('Quillfeather');
    expect(html).toContain('Update after a year.');

    // The author takes the words out: nothing is left to hide, and the admin sees it as stale.
    expect((await authorEdit(db, { review_text: 'The radiators clanked all winter. Repairs took weeks, and the hallway was clean.' })).status).toBe(200);
    expect((await moderation(db)).redactions[0].status).toBe('stale');
    await db.prepare("UPDATE reviews SET status = 'approved' WHERE id = 'rev-1'").run();
    html = (await renderBuilding(db, 'bldg-1')).html;
    expect(html).toContain('the hallway was clean');
    expect(html).not.toContain(REDACTION_MARKER);
  });

  it('a whole-field redaction survives an author edit to that field and shows as changed', async () => {
    await redact(db, { field: 'review_text', kind: 'field' });
    expect((await authorEdit(db, { review_text: `${TEXT} One more line.` })).status).toBe(200);
    expect((await moderation(db)).redactions[0].status).toBe('changed');
    await db.prepare("UPDATE reviews SET status = 'approved' WHERE id = 'rev-1'").run();
    expect((await renderBuilding(db, 'bldg-1')).html).not.toContain('One more line.');
  });

  it('withholds every redactable field when the redactions cannot be read (fail closed)', async () => {
    db.exec('DROP TABLE review_redactions');
    const html = (await renderBuilding(db, 'bldg-1')).html;
    expect(html).not.toContain('radiators clanked');
    expect(html).not.toContain('2,250');
  });

  it('refuses a span that does not fit the text, and an unknown field', async () => {
    expect((await redact(db, { field: 'review_text', kind: 'span', start: 5, end: 5000 })).status).toBe(400);
    expect((await redact(db, { field: 'overall_score', kind: 'field' })).status).toBe(400);
    expect(await auditRows(db, 'review_redacted')).toEqual([]);
  });
});

describe.skipIf(!sqliteAvailable)('author edits keep the original', () => {
  it('snapshots the previous review before each author edit and the admin can read the history', async () => {
    const db = await publicSiteDb();
    await seedSite(db);
    expect((await authorEdit(db, { review_text: `${TEXT} Edited once.` })).status).toBe(200);

    const rows = await db.prepare("SELECT user_id, previous_status, previous FROM review_revisions WHERE review_id = 'rev-1'").all<{ user_id: string; previous_status: string; previous: string }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0].user_id).toBe(AUTHOR);
    expect(rows.results[0].previous_status).toBe('approved');
    expect(JSON.parse(rows.results[0].previous).review_text).toBe(TEXT);

    const view = await moderation(db);
    expect(view.revisions).toHaveLength(1);
    expect(view.revisions[0].changes.find((c) => c.field === 'review_text')).toMatchObject({ before: TEXT, after: `${TEXT} Edited once.` });
  });

  it('snapshots every column the author edit route writes', () => {
    const source = readFileSync(join(process.cwd(), 'src/pages/api/reviews/[id].ts'), 'utf8');
    const update = source.match(/UPDATE reviews SET([\s\S]*?)WHERE id = \?/);
    expect(update).not.toBeNull();
    const written = [...update![1].matchAll(/(\w+)\s*=\s*(?:\?|COALESCE|CASE)/g)].map((m) => m[1]);
    expect(written.length).toBeGreaterThan(20);
    for (const column of written) {
      if (column === 'updated_at' || column === 'status' || column.startsWith('sent_back_')) continue;
      expect(REVISION_COLUMNS as readonly string[], column).toContain(column);
    }
  });
});

describe.skipIf(!sqliteAvailable)('send back', () => {
  let db: TestD1Database;
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    mockSend.mockReset();
    mockSend.mockResolvedValue({ data: { id: 'msg_1' }, error: null });
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    db = await publicSiteDb();
    await seedSite(db);
  });
  afterEach(() => logSpy.mockRestore());

  const sendBack = (body: unknown = { reason: 'names_person', note: 'Please take out the neighbour\'s name.' }, user?: unknown) =>
    sendBackPost(ctx(db, '/api/admin/reviews/rev-1/send-back', { method: 'POST', body, params: { id: 'rev-1' }, user }));

  function loggedEvents(): string[] {
    return logSpy.mock.calls.map((call: unknown[]) => {
      try {
        return (JSON.parse(String(call[0])) as { event?: string }).event ?? '';
      } catch {
        return '';
      }
    });
  }

  async function mapEntry(): Promise<{ reviewCount: number; avgScore: number | null } | undefined> {
    const [, , , , , map] = await publicJson(db, '12 Fictional');
    const { buildings } = JSON.parse(map.body) as { buildings: Array<{ id: string; reviewCount: number; avgScore: number | null }> };
    return buildings.find((b) => b.id === 'bldg-1');
  }

  type SearchRow = { slug: string; review_count: number; avg_overall: number | null };
  /** The building's row in an address search and in browse mode (which lists reviewed buildings only). */
  async function searchEntries(): Promise<{ byQuery?: SearchRow; browse?: SearchRow }> {
    const [byQuery, , browse] = await publicJson(db, '12 Fictional');
    const find = (body: string) => (JSON.parse(body) as { results: SearchRow[] }).results.find((r) => r.slug === 'bldg-1');
    return { byQuery: find(byQuery.body), browse: find(browse.body) };
  }

  it('takes the review off every public surface and out of the counts and scores', async () => {
    const before = await mapEntry();
    expect(before?.reviewCount).toBe(1);
    const searchBefore = await searchEntries();
    expect(searchBefore.byQuery).toMatchObject({ review_count: 1 });
    expect(searchBefore.byQuery?.avg_overall).not.toBeNull();
    expect(searchBefore.browse).toMatchObject({ review_count: 1 });
    expect((await renderBuilding(db, 'bldg-1')).html).toContain('radiators clanked');

    const res = await sendBack();
    expect(res.status).toBe(200);

    for (const surface of await publicSurfaces(db)) expect(surface).not.toContain('radiators clanked');
    const after = await mapEntry();
    expect(after?.reviewCount ?? 0).toBe(0);
    expect(after?.avgScore ?? null).toBeNull();
    // An address search still finds the building, with no review and no score; browse mode
    // lists only reviewed buildings, so it drops out there.
    const searchAfter = await searchEntries();
    expect(searchAfter.byQuery).toMatchObject({ review_count: 0, avg_overall: null });
    expect(searchAfter.browse).toBeUndefined();

    const row = await db.prepare("SELECT status, sent_back_at, sent_back_reason, sent_back_by, sent_back_note FROM reviews WHERE id = 'rev-1'").first<Record<string, unknown>>();
    expect(row?.status).toBe('rejected');
    expect(row?.sent_back_at).not.toBeNull();
    expect(row?.sent_back_reason).toBe('names_person');
    expect(row?.sent_back_by).toBe(ADMIN.id);
    expect(row?.sent_back_note).toBe("Please take out the neighbour's name.");
  });

  it('writes the review_sent_back notification and audit row, never the rejection ones', async () => {
    await sendBack();
    await flushBackground();

    const events = await db.prepare("SELECT event_type FROM notifications WHERE user_id = ?").bind(AUTHOR).all<{ event_type: string }>();
    expect(events.results.map((r) => r.event_type)).toEqual(['review_sent_back']);
    expect(await auditRows(db, 'review_rejected')).toEqual([]);
    const [audit] = await auditRows(db, 'review_sent_back');
    expect(audit.entity_id).toBe('rev-1');
    expect(JSON.parse(audit.new_value!)).toMatchObject({ status: 'rejected', reason: 'names_person' });
    expect(JSON.parse(audit.old_value!)).toMatchObject({ status: 'approved' });
  });

  // While the email slots are empty the email is skipped and logged instead; that side is
  // pinned in moderationSendBackEmailUnwritten.test.ts, whatever this branch's slots hold.
  it.runIf(sendBackEmailWritten())('emails the author with the slots as written', async () => {
    await sendBack();
    await vi.waitFor(() => expect(mockSend).toHaveBeenCalledOnce());
    const message = mockSend.mock.calls[0][0] as { to: string; subject: string; html: string };
    expect(message.to).toBe(`${AUTHOR}@example.com`);
    expect(message.subject).toBe(SEND_BACK_EMAIL_SUBJECT.split('{address}').join('12 Fictional Way'));
    // Every placeholder is filled, the reason is in, and the admin's note is escaped.
    expect(`${message.subject} ${message.html}`).not.toMatch(/\{(address|reason|note)\}|\[SLOT/);
    expect(message.html).toContain(escapeForEmail(SEND_BACK_REASON_DESCRIPTIONS.names_person));
    expect(message.html).toContain('Please take out the neighbour&#39;s name.');
    expect(message.html).toContain(`${ORIGIN}/profile`);
    expect(loggedEvents()).not.toContain('review_sent_back_email_skipped');
  });

  it('does not log a skipped email for an author who turned status emails off', async () => {
    await db.prepare('UPDATE users SET notification_opt_in = 0 WHERE id = ?').bind(AUTHOR).run();
    await sendBack();
    await flushBackground();
    expect(mockSend).not.toHaveBeenCalled();
    expect(loggedEvents()).not.toContain('review_sent_back_email_skipped');
  });

  it('refuses an unknown reason and a second send-back', async () => {
    expect((await sendBack({ reason: 'rude' })).status).toBe(400);
    expect((await sendBack()).status).toBe(200);
    expect((await sendBack()).status).toBe(409);
    expect(await auditRows(db, 'review_sent_back')).toHaveLength(1);
  });

  it("shows in the author's profile as a review to edit, and resubmitting returns it to pending", async () => {
    await sendBack();
    const res = await userReviewsGet(ctx(db, '/api/reviews/user', { user: { id: AUTHOR, emailVerified: true } }));
    const { reviews } = (await res.json()) as { reviews: UserReview[] };
    const review = reviews.find((r) => r.id === 'rev-1')!;
    expect(review.status).toBe('rejected');
    expect(review.sent_back_reason).toBe('names_person');
    expect(review).not.toHaveProperty('sent_back_by');

    render(createElement(ReviewListItem, { review, onVerifyClick: () => {} }));
    expect(document.querySelector('[data-sent-back]')).not.toBeNull();
    expect(document.querySelector('[data-sent-back-label]')?.textContent).toContain(SEND_BACK_PROFILE_LABEL);
    expect(screen.queryByText(/^Rejected:/)).toBeNull();
    const editLinks = [...document.querySelectorAll('a')].filter((a) => a.getAttribute('href') === '/review/edit/rev-1');
    expect(editLinks.length).toBeGreaterThan(0);

    // The author's own read of the review never carries who sent it back.
    const own = await authorReviewGet(ctx(db, '/api/reviews/rev-1', { params: { id: 'rev-1' }, user: { id: AUTHOR, emailVerified: true } }));
    expect(JSON.stringify(await own.json())).not.toContain(ADMIN.id);

    expect((await authorEdit(db, { review_text: 'The radiators clanked all winter. A neighbour kept the hallway clean. Repairs took weeks.' })).status).toBe(200);
    const row = await db.prepare("SELECT status, sent_back_at, sent_back_reason, sent_back_by, sent_back_note FROM reviews WHERE id = 'rev-1'").first();
    expect(row).toEqual({ status: 'pending', sent_back_at: null, sent_back_reason: null, sent_back_by: null, sent_back_note: null });
  });

  it('is its own state in the admin list counts, and an admin status change clears it', async () => {
    await sendBack();
    const list = await adminReviewsList(ctx(db, '/api/admin/reviews'));
    const body = (await list.json()) as { statusCounts: Record<string, number> };
    expect(body.statusCounts.sent_back).toBe(1);
    expect(body.statusCounts.rejected).toBe(0);

    const res = await adminReviewPatch(ctx(db, '/api/admin/reviews/rev-1', { method: 'PATCH', body: { status: 'approved' }, params: { id: 'rev-1' } }));
    expect(res.status).toBe(200);
    const row = await db.prepare("SELECT status, sent_back_at, sent_back_reason FROM reviews WHERE id = 'rev-1'").first();
    expect(row).toEqual({ status: 'approved', sent_back_at: null, sent_back_reason: null });
  });
});

describe.skipIf(!sqliteAvailable)('landlord fields', () => {
  it("corrects the review's typed landlord and manager names, audited with old and new values", async () => {
    const db = await publicSiteDb();
    await seedSite(db);
    const res = await landlordPatch(ctx(db, '/api/admin/reviews/rev-1/landlord-fields', {
      method: 'PATCH',
      body: { landlord_name: 'Invented Realty Trust', property_manager_name: 'Pretend Managers' },
      params: { id: 'rev-1' },
    }));
    expect(res.status).toBe(200);
    const row = await db.prepare("SELECT landlord_name, property_manager_name FROM reviews WHERE id = 'rev-1'").first();
    expect(row).toEqual({ landlord_name: 'Invented Realty Trust', property_manager_name: 'Pretend Managers' });
    const [audit] = await auditRows(db, 'review_landlord_updated');
    expect(JSON.parse(audit.old_value!)).toEqual({ landlord_name: 'Invented Realty', property_manager_name: null });
    expect(JSON.parse(audit.new_value!)).toEqual({ landlord_name: 'Invented Realty Trust', property_manager_name: 'Pretend Managers' });
  });

  it("audits a building's landlord and manager link change with the old and new ids", async () => {
    const db = await publicSiteDb();
    await seedSite(db);
    await seedLandlord(db, { id: 'll-2', name: 'Other Fictional LLC', slug: 'other-fictional' });
    const res = await adminBuildingPatch(ctx(db, '/api/admin/buildings/bldg-1', { method: 'PATCH', body: { landlord_id: 'll-2', property_manager_id: null }, params: { id: 'bldg-1' } }));
    expect(res.status).toBe(200);
    const [audit] = await auditRows(db, 'building_updated');
    expect(JSON.parse(audit.old_value!)).toEqual({ landlord_id: 'll-1', property_manager_id: 'pm-1' });
    expect(JSON.parse(audit.new_value!)).toMatchObject({ landlord_id: 'll-2', property_manager_id: null });
  });
});

describe.skipIf(!sqliteAvailable)('admin-only routes', () => {
  const routes: Array<[string, (db: TestD1Database, user: unknown, body?: unknown, raw?: string) => Promise<Response>]> = [
    ['GET moderation', (db, user) => moderationGet(ctx(db, '/api/admin/reviews/rev-1/moderation', { params: { id: 'rev-1' }, user }))],
    ['POST redactions', (db, user, body, raw) => redactPost(ctx(db, '/api/admin/reviews/rev-1/redactions', { method: 'POST', body, rawBody: raw, params: { id: 'rev-1' }, user }))],
    ['DELETE redaction', (db, user) => undoDelete(ctx(db, '/api/admin/reviews/rev-1/redactions/1', { method: 'DELETE', params: { id: 'rev-1', redactionId: '1' }, user }))],
    ['PATCH landlord-fields', (db, user, body, raw) => landlordPatch(ctx(db, '/api/admin/reviews/rev-1/landlord-fields', { method: 'PATCH', body, rawBody: raw, params: { id: 'rev-1' }, user }))],
    ['POST send-back', (db, user, body, raw) => sendBackPost(ctx(db, '/api/admin/reviews/rev-1/send-back', { method: 'POST', body, rawBody: raw, params: { id: 'rev-1' }, user }))],
  ];

  it.each(routes)('%s refuses a signed-out visitor (401) and a non-admin (403), and changes nothing', async (_name, call) => {
    const db = await publicSiteDb();
    await seedSite(db);
    await db.prepare("INSERT INTO review_redactions (review_id, field, kind, original_text, field_hash, created_by) VALUES ('rev-1', 'rent_amount', 'field', '2345', 'h', 'x')").run();
    const body = { field: 'review_text', kind: 'field', reason: 'slurs', landlord_name: 'X' };
    expect((await call(db, null, body)).status).toBe(401);
    expect((await call(db, { id: AUTHOR, isAdmin: false }, body)).status).toBe(403);
    const audit = await db.prepare('SELECT COUNT(*) AS n FROM audit_logs').first<{ n: number }>();
    expect(audit?.n).toBe(0);
    const row = await db.prepare("SELECT status, sent_back_at, landlord_name FROM reviews WHERE id = 'rev-1'").first();
    expect(row).toEqual({ status: 'approved', sent_back_at: null, landlord_name: 'Invented Realty' });
  });

  it.each(routes.filter(([name]) => !name.startsWith('GET') && !name.startsWith('DELETE')))('%s refuses a body that is not JSON (415)', async (_name, call) => {
    const db = await publicSiteDb();
    await seedSite(db);
    expect((await call(db, ADMIN, undefined, 'field=review_text')).status).toBe(415);
  });
});

describe.skipIf(!sqliteAvailable)('a span redaction hides every occurrence of its words', () => {
  let db: TestD1Database;
  const TWICE = `${SECRET} fixed the boiler. Later ${SECRET} fixed it again, and QUILLFEATHER   zephyrine said it was fine.`;

  beforeEach(async () => {
    db = await publicSiteDb();
    await seedLandlord(db, { id: 'll-1', name: 'Fictional Holdings LLC', slug: 'fictional-holdings' });
    await seedManager(db, { id: 'pm-1', name: 'Imaginary Property Management', slug: 'imaginary-pm' });
    await seedBuilding(db, { id: 'bldg-1', slug: 'bldg-1', address: '12 Fictional Way', landlordId: 'll-1', managerId: 'pm-1' });
    await seedReview(db, { id: 'rev-1', buildingId: 'bldg-1', review_title: `Ask for ${SECRET.toLowerCase()}`, review_text: TWICE });
  });

  async function redactSecondOccurrence(): Promise<void> {
    const start = TWICE.indexOf(SECRET, 1);
    expect((await redact(db, { field: 'review_text', kind: 'span', start, end: start + SECRET.length })).status).toBe(200);
  }

  it('hides the repeated name, any letter case or spacing, in the title and the text, on every surface', async () => {
    await redactSecondOccurrence();
    for (const surface of await publicSurfaces(db)) {
      expect(surface.toLowerCase()).not.toContain('quillfeather');
    }
    const html = (await renderBuilding(db, 'bldg-1')).html;
    expect(html).toContain('fixed the boiler');
    expect(html).toContain(`Ask for ${REDACTION_MARKER}`);
  });

  it('shows the admin every occurrence as hidden, in every text field', async () => {
    await redactSecondOccurrence();
    const view = await moderation(db);
    const hiddenText = (field: 'review_title' | 'review_text') =>
      (view.review.segments[field] ?? []).filter((s) => s.redacted).map((s) => s.text.toLowerCase().replace(/\s+/g, ' '));
    expect(hiddenText('review_text')).toEqual(['quillfeather zephyrine', 'quillfeather zephyrine', 'quillfeather zephyrine']);
    expect(hiddenText('review_title')).toEqual(['quillfeather zephyrine']);
    expect(view.redactions[0].status).toBe('active');
  });

  it('keeps hiding the name wherever an author edit puts it, comments included', async () => {
    await redactSecondOccurrence();
    expect((await authorEdit(db, { review_title: 'Quiet street', review_text: `New text. ${SECRET.toUpperCase()} moved out.`, comments: `Thanks to ${SECRET}.` })).status).toBe(200);
    expect((await moderation(db)).redactions[0].status).toBe('refound');
    await db.prepare("UPDATE reviews SET status = 'approved' WHERE id = 'rev-1'").run();
    for (const surface of await publicSurfaces(db)) expect(surface.toLowerCase()).not.toContain('quillfeather');

    // Comments show only when a review has no text; check the copy the card is handed.
    const stored = await db.prepare("SELECT * FROM reviews WHERE id = 'rev-1'").first<Record<string, unknown>>();
    const rows = await db.prepare("SELECT * FROM review_redactions WHERE review_id = 'rev-1'").all<RedactionRow>();
    const shown = redactReview(stored!, rows.results);
    expect(shown.comments).toBe(`Thanks to ${REDACTION_MARKER}.`);
    expect(shown.review_text).toBe(`New text. ${REDACTION_MARKER} moved out.`);
  });
});

describe.skipIf(!sqliteAvailable)('a stale redaction blocks approval', () => {
  it('refuses to approve until the stale redaction is undone, with an admin-only message', async () => {
    const db = await publicSiteDb();
    await seedSite(db);
    const start = TEXT.indexOf(SECRET);
    const created = (await (await redact(db, { field: 'review_text', kind: 'span', start, end: start + SECRET.length })).json()) as { data: { id: number } };
    expect((await authorEdit(db, { review_text: 'The radiators clanked all winter. Repairs took weeks, and the hallway was clean.' })).status).toBe(200);
    expect((await moderation(db)).redactions[0].status).toBe('stale');

    const approve = () => adminReviewPatch(ctx(db, '/api/admin/reviews/rev-1', { method: 'PATCH', body: { status: 'approved' }, params: { id: 'rev-1' } }));
    const refused = await approve();
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: STALE_REDACTION_ERROR, staleRedactionIds: [created.data.id] });
    const row = await db.prepare("SELECT status FROM reviews WHERE id = 'rev-1'").first<{ status: string }>();
    expect(row?.status).toBe('pending');
    expect(await auditRows(db, 'review_approved')).toEqual([]);

    // Other moves are not blocked.
    const flag = await adminReviewPatch(ctx(db, '/api/admin/reviews/rev-1', { method: 'PATCH', body: { status: 'flagged' }, params: { id: 'rev-1' } }));
    expect(flag.status).toBe(200);

    const id = String(created.data.id);
    await undoDelete(ctx(db, `/api/admin/reviews/rev-1/redactions/${id}`, { method: 'DELETE', params: { id: 'rev-1', redactionId: id } }));
    expect((await approve()).status).toBe(200);
  });

  it('approves a review whose redaction still finds its words', async () => {
    const db = await publicSiteDb();
    await seedSite(db);
    const start = TEXT.indexOf(SECRET);
    await redact(db, { field: 'review_text', kind: 'span', start, end: start + SECRET.length });
    await authorEdit(db, { review_text: `Edited. ${TEXT}` });
    const res = await adminReviewPatch(ctx(db, '/api/admin/reviews/rev-1', { method: 'PATCH', body: { status: 'approved' }, params: { id: 'rev-1' } }));
    expect(res.status).toBe(200);
  });

  it('refuses approval when the redactions cannot be read', async () => {
    const db = await publicSiteDb();
    await seedSite(db);
    await db.prepare("UPDATE reviews SET status = 'pending' WHERE id = 'rev-1'").run();
    db.exec('DROP TABLE review_redactions');
    const res = await adminReviewPatch(ctx(db, '/api/admin/reviews/rev-1', { method: 'PATCH', body: { status: 'approved' }, params: { id: 'rev-1' } }));
    expect(res.status).toBe(503);
    const row = await db.prepare("SELECT status FROM reviews WHERE id = 'rev-1'").first<{ status: string }>();
    expect(row?.status).toBe('pending');
  });
});

describe.skipIf(!sqliteAvailable)('the send-back notification is built when read', () => {
  it('stores only the reason and note, and reads back as the current slot', async () => {
    const db = await publicSiteDb();
    await seedSite(db);
    const res = await sendBackPost(ctx(db, '/api/admin/reviews/rev-1/send-back', { method: 'POST', body: { reason: 'slurs', note: 'One word to change.' }, params: { id: 'rev-1' } }));
    expect(res.status).toBe(200);

    const stored = await db.prepare('SELECT message FROM notifications WHERE user_id = ?').bind(AUTHOR).first<{ message: string }>();
    expect(JSON.parse(stored!.message)).toEqual({ reason: 'slurs', note: 'One word to change.' });
    expect(stored!.message).not.toContain('[SLOT');

    const read = await notificationsGet(ctx(db, '/api/notifications', { user: { id: AUTHOR, emailVerified: true } }));
    const { notifications } = (await read.json()) as { notifications: Array<{ event_type: string; message: string }> };
    expect(notifications).toHaveLength(1);
    // The slot as written, filled with this building, reason and note; a blank part is tidied.
    const reason = slotIsEmpty(SEND_BACK_REASON_DESCRIPTIONS.slurs) ? '' : SEND_BACK_REASON_DESCRIPTIONS.slurs;
    const expected = SEND_BACK_NOTIFICATION.split('{address}')
      .join('12 Fictional Way')
      .split('{reason}')
      .join(reason)
      .split('{note}')
      .join('One word to change.')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
    expect(notifications[0]).toMatchObject({ event_type: 'review_sent_back', message: expected });
    expect(notifications[0].message).not.toMatch(/\{(address|reason|note)\}|\[SLOT/);
  });
});

describe.skipIf(!sqliteAvailable)('a hidden answer shows the marker in place of its value', () => {
  it('rent, square footage, pets, parking and dates each show the marker', async () => {
    const db = await publicSiteDb();
    await seedBuilding(db, { id: 'bldg-1', slug: 'bldg-1', address: '12 Fictional Way' });
    await seedReview(db, { id: 'rev-1', buildingId: 'bldg-1', rent_amount: 2345, square_footage: '850', pet_types: '["cat"]', parking_type: 'street' });

    const before = (await renderBuilding(db, 'bldg-1')).html;
    const rentShown = rentRangeLabel(2345) as string;
    const sizeShown = squareFootageRangeLabel('850') as string;
    for (const value of [rentShown, sizeShown, 'Cat', 'Street only', '2023']) expect(before).toContain(value);

    for (const field of ['rent_amount', 'square_footage', 'pet_types', 'parking_type', 'tenancy_dates']) {
      expect((await redact(db, { field, kind: 'field' })).status).toBe(200);
    }
    const html = (await renderBuilding(db, 'bldg-1')).html;
    for (const value of ['$2,250', sizeShown, '>Cat<', 'Street only']) expect(html).not.toContain(value);
    const root = document.createElement('div');
    root.innerHTML = html;
    const shownFor = (field: string) => root.querySelector(`[data-redacted-answer="${field}"]`)?.textContent?.replace(/\s+/g, ' ').trim();
    expect(shownFor('rent_amount')).toBe(`${REDACTION_MARKER}/mo`);
    expect(shownFor('square_footage')).toBe(REDACTION_MARKER);
    expect(shownFor('pet_types')).toBe(REDACTION_MARKER);
    expect(shownFor('parking_type')).toBe(`Parking: ${REDACTION_MARKER}`);
    expect(shownFor('tenancy_dates')).toBe(REDACTION_MARKER);
  });

  it('shows no marker for an answer the reviewer left blank', async () => {
    const db = await publicSiteDb();
    await seedBuilding(db, { id: 'bldg-1', slug: 'bldg-1', address: '12 Fictional Way' });
    await seedReview(db, { id: 'rev-1', buildingId: 'bldg-1' });
    const html = (await renderBuilding(db, 'bldg-1')).html;
    expect(html).not.toContain('data-redacted-answer');
  });
});

describe.skipIf(!sqliteAvailable)('span redactions match whole words', () => {
  const WORDS = 'It was fine, mostly. We lived in the back unit and Quillfeather Zephyrine lived in the front.';

  async function site(): Promise<TestD1Database> {
    const db = await publicSiteDb();
    await seedBuilding(db, { id: 'bldg-1', slug: 'bldg-1', address: '12 Fictional Way' });
    await seedReview(db, { id: 'rev-1', buildingId: 'bldg-1', review_title: 'Fine overall', review_text: WORDS });
    return db;
  }

  it('refuses a selection under 3 characters or inside a word, and stores nothing', async () => {
    const db = await site();
    const at = WORDS.indexOf(' in ') + 1;
    const short = await redact(db, { field: 'review_text', kind: 'span', start: at, end: at + 2 });
    expect(short.status).toBe(400);
    expect(((await short.json()) as { error: string }).error).toMatch(/at least 3 characters/);
    const fine = WORDS.indexOf('fine');
    const inside = await redact(db, { field: 'review_text', kind: 'span', start: fine + 1, end: fine + 4 });
    expect(inside.status).toBe(400);
    expect(((await inside.json()) as { error: string }).error).toMatch(/whole words/);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM review_redactions').first<{ n: number }>();
    expect(count?.n).toBe(0);
    expect(await auditRows(db, 'review_redacted')).toEqual([]);
  });

  it('leaves "fine" whole even for a stored "in" redaction', async () => {
    const db = await site();
    await db
      .prepare("INSERT INTO review_redactions (review_id, field, kind, original_text, span_start, span_end, field_hash, created_by) VALUES ('rev-1', 'review_text', 'span', 'in', 29, 31, 'h', 'admin')")
      .run();
    const html = (await renderBuilding(db, 'bldg-1')).html;
    expect(html).toContain('It was fine, mostly.');
    expect(html).toContain('Fine overall');
    expect(html).toContain(`We lived ${REDACTION_MARKER} the back unit`);
  });

  it('still hides a whole-word name everywhere', async () => {
    const db = await site();
    const at = WORDS.indexOf(SECRET);
    expect((await redact(db, { field: 'review_text', kind: 'span', start: at, end: at + SECRET.length })).status).toBe(200);
    const html = (await renderBuilding(db, 'bldg-1')).html;
    expect(html).not.toContain('Quillfeather');
    expect(html).toContain(`and ${REDACTION_MARKER} lived in the front.`);
    expect(html).toContain('It was fine, mostly.');
  });
});
