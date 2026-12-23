// Migrations 0041 to 0044 (privacy round 1, piece 5).
//
// 0041 rebuilds audit_logs and 0042 rebuilds notifications to widen their CHECK lists. Both
// start from definitions that live on feat/tenant-protections (0038 for audit_logs, 0037 for
// notifications) and are already on production, so those lists are copied here as fixtures:
// a rebuild that dropped one of their values (verification_viewed above all, whose writer
// fails closed) would fail here before it could reach production. Each rebuild must also work
// without 0037/0038 having run, because this branch's schema does not have them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { schemaDb } from './helpers/migratedDb';
import { seedBuilding, seedReview } from './helpers/publicSite';
import { sqliteAvailable, type TestD1Database } from './helpers/sqliteD1';

/** audit_logs.action_type as migration 0038 (feat/tenant-protections) allows it. */
const AUDIT_ACTIONS_0038 = [
  'review_approved', 'review_rejected', 'review_flagged', 'review_pending', 'review_deleted',
  'dispute_resolved', 'dispute_dismissed', 'dispute_upheld', 'dispute_partially_valid',
  'landlord_created', 'landlord_updated', 'landlord_deleted',
  'building_updated', 'building_deleted', 'buildings_bulk_deleted',
  'manager_created', 'manager_updated',
  'verification_approved', 'verification_rejected',
  'admin_granted', 'admin_revoked',
  'bug_report_updated',
  'records_pulled', 'record_correction_resolved',
  'verification_viewed',
];

/** audit_logs.entity_type as migration 0038 allows it. */
const AUDIT_ENTITIES_0038 = ['review', 'dispute', 'landlord', 'building', 'manager', 'verification', 'user', 'bug_report'];

/** notifications.event_type as migration 0037 (feat/tenant-protections) allows it. */
const NOTIFICATION_EVENTS_0037 = [
  'review_approved', 'review_rejected', 'review_disputed', 'dispute_resolved',
  'verification_approved', 'verification_rejected',
];

const NEW_AUDIT_ACTIONS = ['review_redacted', 'review_redaction_undone', 'review_sent_back', 'review_landlord_updated'];

const MIGRATIONS = join(process.cwd(), 'migrations');
const sql = (file: string) => readFileSync(join(MIGRATIONS, file), 'utf8');
const AUDIT_0041 = sql('0041_audit_moderation_actions.sql');
const NOTIFICATIONS_0042 = sql('0042_notifications_review_sent_back.sql');
const REDACTIONS_0043 = sql('0043_review_redactions_and_revisions.sql');

/** The quoted values of `column ... CHECK (column IN (...))` in a migration, comments dropped. */
function checkList(source: string, column: string): string[] {
  const code = source.replace(/--[^\n]*/g, '');
  const match = code.match(new RegExp(`${column}\\s+TEXT\\s+NOT\\s+NULL\\s+CHECK\\s*\\(\\s*${column}\\s+IN\\s*\\(([^)]*)\\)`));
  if (!match) throw new Error(`No CHECK list for ${column}`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

describe('rebuilt CHECK lists', () => {
  it("0041's audit actions are a superset of 0038's, plus the four moderation actions", () => {
    const actions = checkList(AUDIT_0041, 'action_type');
    for (const action of AUDIT_ACTIONS_0038) expect(actions, action).toContain(action);
    for (const action of NEW_AUDIT_ACTIONS) expect(actions, action).toContain(action);
    expect(actions).toHaveLength(AUDIT_ACTIONS_0038.length + NEW_AUDIT_ACTIONS.length);
  });

  it("0041's audit entities are 0038's", () => {
    expect(checkList(AUDIT_0041, 'entity_type').sort()).toEqual([...AUDIT_ENTITIES_0038].sort());
  });

  it("0042's notification events are a superset of 0037's, plus review_sent_back", () => {
    const events = checkList(NOTIFICATIONS_0042, 'event_type');
    for (const event of NOTIFICATION_EVENTS_0037) expect(events, event).toContain(event);
    expect(events).toContain('review_sent_back');
    expect(events).toHaveLength(NOTIFICATION_EVENTS_0037.length + 1);
  });
});

async function indexNames(db: TestD1Database, table: string): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .bind(table)
    .all<{ name: string }>();
  return results.map((row) => row.name);
}

describe.skipIf(!sqliteAvailable)('applying the rebuilds', () => {
  it('copies every audit row with its id and keeps the four indexes, from this branch\'s schema', async () => {
    const db = schemaDb({ through: '0040_parcel_privacy.sql' });
    await db
      .prepare("INSERT INTO audit_logs (id, created_at, admin_user_id, admin_ip, action_type, entity_type, entity_id, old_value, new_value, notes) VALUES (7, 100, 'a', 'ip', 'review_approved', 'review', 'r1', '{}', '{}', 'n'), (9, 200, 'a', 'ip', 'records_pulled', 'building', 'b1', NULL, NULL, NULL)")
      .run();
    const before = await indexNames(db, 'audit_logs');

    db.exec(AUDIT_0041);

    const { results } = await db.prepare('SELECT * FROM audit_logs ORDER BY id').all();
    expect(results).toEqual([
      { id: 7, created_at: 100, admin_user_id: 'a', admin_ip: 'ip', action_type: 'review_approved', entity_type: 'review', entity_id: 'r1', old_value: '{}', new_value: '{}', notes: 'n' },
      { id: 9, created_at: 200, admin_user_id: 'a', admin_ip: 'ip', action_type: 'records_pulled', entity_type: 'building', entity_id: 'b1', old_value: null, new_value: null, notes: null },
    ]);
    expect(await indexNames(db, 'audit_logs')).toEqual(before);
    // New rows carry on after the highest copied id.
    await db.prepare("INSERT INTO audit_logs (admin_user_id, admin_ip, action_type, entity_type, entity_id) VALUES ('a', 'ip', 'review_sent_back', 'review', 'r1')").run();
    const last = await db.prepare('SELECT MAX(id) AS id FROM audit_logs').first<{ id: number }>();
    expect(last?.id).toBe(10);
  });

  it("keeps a 0038-only row (verification_viewed) when applied to production's 0038 table", async () => {
    const db = schemaDb({ through: '0040_parcel_privacy.sql' });
    const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');
    // Production's table, as 0038 left it: built from the fixture lists above.
    db.exec(`
      DROP TABLE audit_logs;
      CREATE TABLE audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL DEFAULT (unixepoch()),
        admin_user_id TEXT NOT NULL,
        admin_ip TEXT NOT NULL,
        action_type TEXT NOT NULL CHECK (action_type IN (${list(AUDIT_ACTIONS_0038)})),
        entity_type TEXT NOT NULL CHECK (entity_type IN (${list(AUDIT_ENTITIES_0038)})),
        entity_id TEXT NOT NULL,
        old_value TEXT,
        new_value TEXT,
        notes TEXT
      );
      INSERT INTO audit_logs (id, admin_user_id, admin_ip, action_type, entity_type, entity_id) VALUES (41, 'a', 'ip', 'verification_viewed', 'verification', 'v1');
    `);

    db.exec(AUDIT_0041);

    const row = await db.prepare('SELECT id, action_type FROM audit_logs').first();
    expect(row).toEqual({ id: 41, action_type: 'verification_viewed' });
    for (const action of [...AUDIT_ACTIONS_0038, ...NEW_AUDIT_ACTIONS]) {
      await db.prepare("INSERT INTO audit_logs (admin_user_id, admin_ip, action_type, entity_type, entity_id) VALUES ('a', 'ip', ?, 'review', 'r')").bind(action).run();
    }
  });

  it('copies every notification with its id and keeps the two indexes', async () => {
    const db = schemaDb({ through: '0040_parcel_privacy.sql' });
    await seedBuilding(db, { id: 'b1', address: '1 Fictional Way' });
    await seedReview(db, { id: 'r1', buildingId: 'b1' });
    await db
      .prepare("INSERT INTO notifications (id, user_id, event_type, review_id, message, read_at, created_at) VALUES (3, 'author-r1', 'review_approved', 'r1', 'm1', NULL, 100), (5, 'author-r1', 'dispute_resolved', NULL, 'm2', 150, 200)")
      .run();
    const before = await indexNames(db, 'notifications');

    db.exec(NOTIFICATIONS_0042);

    const { results } = await db.prepare('SELECT * FROM notifications ORDER BY id').all();
    expect(results).toEqual([
      { id: 3, user_id: 'author-r1', event_type: 'review_approved', review_id: 'r1', message: 'm1', read_at: null, created_at: 100 },
      { id: 5, user_id: 'author-r1', event_type: 'dispute_resolved', review_id: null, message: 'm2', read_at: 150, created_at: 200 },
    ]);
    expect(await indexNames(db, 'notifications')).toEqual(before);
    for (const event of [...NOTIFICATION_EVENTS_0037, 'review_sent_back']) {
      await db.prepare("INSERT INTO notifications (user_id, event_type, message) VALUES ('author-r1', ?, 'm')").bind(event).run();
    }
    // Still cascades from the review, as before the rebuild.
    await db.prepare("DELETE FROM reviews WHERE id = 'r1'").run();
    const left = await db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE review_id = 'r1'").first<{ n: number }>();
    expect(left?.n).toBe(0);
  });

  it('0043 is safe to run twice', () => {
    const db = schemaDb();
    expect(() => db.exec(REDACTIONS_0043)).not.toThrow();
  });

  it('review_redactions refuses a span without a valid range and an unknown field', async () => {
    const db = schemaDb();
    await seedBuilding(db, { id: 'b1', address: '1 Fictional Way' });
    await seedReview(db, { id: 'r1', buildingId: 'b1' });
    const insert = (field: string, kind: string, start: number | null, end: number | null) =>
      db
        .prepare("INSERT INTO review_redactions (review_id, field, kind, original_text, span_start, span_end, field_hash, created_by) VALUES ('r1', ?, ?, 'x', ?, ?, 'h', 'admin')")
        .bind(field, kind, start, end)
        .run();
    await expect(insert('review_text', 'span', null, null)).rejects.toThrow();
    await expect(insert('review_text', 'span', 4, 4)).rejects.toThrow();
    await expect(insert('overall_score', 'field', null, null)).rejects.toThrow();
    await expect(insert('review_text', 'span', 0, 1)).resolves.toBeTruthy();
    await expect(insert('rent_amount', 'field', null, null)).resolves.toBeTruthy();
  });

  it('0044 adds nullable sent_back columns and checks the reason', async () => {
    const db = schemaDb();
    await seedBuilding(db, { id: 'b1', address: '1 Fictional Way' });
    await seedReview(db, { id: 'r1', buildingId: 'b1' });
    const row = await db.prepare("SELECT sent_back_at, sent_back_reason, sent_back_by, sent_back_note FROM reviews WHERE id = 'r1'").first();
    expect(row).toEqual({ sent_back_at: null, sent_back_reason: null, sent_back_by: null, sent_back_note: null });
    await expect(db.prepare("UPDATE reviews SET sent_back_reason = 'rude' WHERE id = 'r1'").run()).rejects.toThrow();
    await expect(db.prepare("UPDATE reviews SET sent_back_reason = 'slurs' WHERE id = 'r1'").run()).resolves.toBeTruthy();
  });
});
