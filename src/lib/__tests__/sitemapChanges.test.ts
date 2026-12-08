// Privacy round 1, piece 7: which pages changed, the SQL that records them, and the same answer
// from the private wrangler exports the coordinator saves. Fictional owners and addresses only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHANGE_REASONS, changeCounts, changedAtSeconds, lastmodOverridesSql, selectChangedPages } from '../sitemapChanges';
import { buildingSitemapEntries, landlordSitemapEntries } from '../sitemap';
import { IMPORT_SUMMARY_KEY } from '../wranglerJson';
import { EXPORT_COLUMNS, EXPORT_ORDER, EXPORT_TABLES, exportRowsFromTexts, exportSelect, localDbFromExports, type ExportTable } from '../../../scripts/lib/sitemapExports';
import { publicSiteDb, seedBuilding, seedLandlord, seedParcelPrivacy, seedReview } from './helpers/publicSite';
import { sqliteAvailable, type TestD1Database } from './helpers/sqliteD1';

const suite = sqliteAvailable ? describe : describe.skip;
const PERSON = 'QUILLFEATHER MARGO';
const CHANGED_AT = changedAtSeconds('2026-12-10');

/**
 * b-hidden: a person on a cleared, large parcel, hidden only by the flagged parcel P9 that has no
 * building (spillover). b-variant: the same person with a middle initial (loose match).
 * b-business: a business on a cleared, large parcel, unreviewed. b-small: small, approved review.
 * b-large: large, approved review, business owner. b-pending: small, pending review only.
 * b-pulled: large, unreviewed, named on the command line. b-flagged: on a flagged parcel (stored
 * without its leading zero) with no owner row and no records. b-records: a records panel but no
 * owner row (cleared, large parcel).
 */
async function fixture(): Promise<TestD1Database> {
  const db = await publicSiteDb();
  const building = async (id: string, parcel: string, owner: string, small: 0 | 1) => {
    await seedBuilding(db, { id, slug: `${id}-fennimore-ct`, address: `${parcel.slice(-2)} Fennimore Ct`, parcel, owner });
    await seedParcelPrivacy(db, parcel, { ownerHidden: 0, smallBuilding: small });
  };
  await building('b-hidden', '0900000001', PERSON, 0);
  await building('b-variant', '0900000002', 'QUILLFEATHER MARGO J', 0);
  await building('b-business', '0900000003', 'HOLLOWMERE REALTY LLC', 0);
  await building('b-small', '0900000004', 'BRISTLECONE HOLDINGS LLC', 1);
  await building('b-large', '0900000005', 'LANTERNWICK APARTMENTS LLC', 0);
  await building('b-pending', '0900000006', 'FENNIMORE PROPERTIES LLC', 1);
  await building('b-pulled', '0900000007', 'TALLOWAY HOUSING LLC', 0);
  await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: PERSON });
  await seedBuilding(db, { id: 'b-flagged', slug: 'b-flagged-fennimore-ct', address: '98 Fennimore Ct', parcel: '900000098' });
  await seedParcelPrivacy(db, '0900000098', { ownerHidden: 1, smallBuilding: 0, ownerKey: 'TALLOWAY TOBIAS' });
  await building('b-records', '0900000008', 'TALLOWAY MARGO', 0);
  await db.prepare("DELETE FROM building_owners WHERE building_id = 'b-records'").run();
  await seedReview(db, { id: 'r-small', buildingId: 'b-small' });
  await seedReview(db, { id: 'r-large', buildingId: 'b-large' });
  await seedReview(db, { id: 'r-pending', buildingId: 'b-pending', status: 'pending' });
  await seedLandlord(db, { id: 'l-business', name: 'Hollowmere Property Management', slug: 'hollowmere-pm' });
  await seedLandlord(db, { id: 'l-person', name: 'Margo Quillfeather', slug: 'margo-q' });
  await seedLandlord(db, { id: 'l-unreviewed', name: 'Talloway Realty', slug: 'talloway' });
  await db.prepare("UPDATE buildings SET landlord_id = 'l-business' WHERE id = 'b-small'").run();
  await db.prepare("UPDATE buildings SET landlord_id = 'l-person' WHERE id = 'b-large'").run();
  await db.prepare("UPDATE buildings SET landlord_id = 'l-unreviewed' WHERE id = 'b-pulled'").run();
  return db;
}

const EXPECTED_BUILDINGS = {
  'b-flagged': [CHANGE_REASONS.flaggedParcel],
  'b-hidden': [CHANGE_REASONS.ownerNameHidden],
  'b-records': [CHANGE_REASONS.recordsWithoutOwnerRow],
  'b-variant': [CHANGE_REASONS.ownerNameHidden],
  'b-small': [CHANGE_REASONS.smallBuildingReviews],
  'b-pulled': [CHANGE_REASONS.explicit],
};

suite('selectChangedPages', () => {
  it('picks hidden owners (spillover and variants), small reviewed buildings, explicit slugs and listed landlords', async () => {
    const db = await fixture();
    const pages = await selectChangedPages(db, { explicitSlugs: ['b-pulled-fennimore-ct', ' b-pulled-fennimore-ct ', 'no-such-building'] });
    expect(Object.fromEntries(pages.buildings)).toEqual(EXPECTED_BUILDINGS);
    expect(Object.fromEntries(pages.landlords)).toEqual({ 'l-business': [CHANGE_REASONS.landlordProfile] });
    expect(pages.unknownSlugs).toBe(1);
    expect(changeCounts(pages)).toEqual({
      owner_name_hidden: 2,
      flagged_parcel: 1,
      records_without_owner_row: 1,
      small_building_reviews: 1,
      explicit: 1,
      landlord_profile: 1,
      buildings: 6,
      landlords: 1,
    });
  });

  it('joins the reasons of a page that changed twice', async () => {
    const db = await fixture();
    const pages = await selectChangedPages(db, { explicitSlugs: ['b-small-fennimore-ct'] });
    expect(pages.buildings.get('b-small')).toEqual([CHANGE_REASONS.smallBuildingReviews, CHANGE_REASONS.explicit]);
  });

  it('writes SQL that the sitemap then reads, without moving updated_at', async () => {
    const db = await fixture();
    await db.prepare('UPDATE buildings SET updated_at = 1600000000').run();
    await db.prepare('UPDATE record_pulls SET retrieved_at = 1650000000').run();
    const before = Object.fromEntries((await buildingSitemapEntries(db, 1)).map((e) => [e.slug, e.lastmod]));
    expect(before['b-hidden-fennimore-ct']).toBe(1_650_000_000);
    const sql =lastmodOverridesSql(await selectChangedPages(db, { explicitSlugs: ['b-pulled-fennimore-ct'] }), CHANGED_AT);
    expect(sql).not.toMatch(/QUILLFEATHER|Quillfeather|Fennimore|fennimore/);
    expect(sql).toContain('INSERT OR REPLACE INTO sitemap_lastmod_overrides');
    db.exec(sql);
    db.exec(sql); // re-running replaces, never duplicates
    const rows = (await db.prepare('SELECT path_kind, entity_id, changed_at, reason FROM sitemap_lastmod_overrides ORDER BY path_kind, entity_id').all()).results;
    expect(rows).toHaveLength(7);
    expect(rows).toContainEqual({ path_kind: 'building', entity_id: 'b-hidden', changed_at: CHANGED_AT, reason: 'owner_name_hidden' });
    const lastmods = Object.fromEntries((await buildingSitemapEntries(db, 1)).map((e) => [e.slug, e.lastmod]));
    expect(lastmods['b-hidden-fennimore-ct']).toBe(CHANGED_AT);
    expect(lastmods['b-pulled-fennimore-ct']).toBe(CHANGED_AT);
    expect(lastmods['b-business-fennimore-ct']).toBe(1_650_000_000);
    expect(lastmods['b-large-fennimore-ct']).toBe(1_650_000_000);
    expect(await landlordSitemapEntries(db)).toEqual([{ slug: 'hollowmere-pm', lastmod: CHANGED_AT }]);
    const updated = await db.prepare('SELECT COUNT(*) AS n FROM buildings WHERE updated_at <> 1600000000').first<{ n: number }>();
    expect(updated!.n).toBe(0);
  });

  it('refuses a date that is not one', () => {
    expect(CHANGED_AT).toBe(Date.UTC(2026, 11, 10) / 1000);
    expect(() => changedAtSeconds('2026-02-30')).toThrow();
    expect(() => changedAtSeconds('12/10/2026')).toThrow();
    expect(() => lastmodOverridesSql({ buildings: new Map(), landlords: new Map(), unknownSlugs: 0 }, 0)).toThrow();
  });
});

/** The fixture's rows as `wrangler d1 execute --remote --json --command` would save them. */
async function wranglerExports(db: TestD1Database): Promise<Record<ExportTable, string[]>> {
  const out = {} as Record<ExportTable, string[]>;
  for (const table of EXPORT_TABLES) {
    const rows = (await db.prepare(exportSelect(table)).all<Record<string, unknown>>()).results;
    // Wrangler renders NULL as the string "null" on some paths; the reader folds it back.
    const asWrangler = rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === null ? 'null' : v])));
    out[table] = [`▲ [WARNING] a banner line\n${JSON.stringify([{ results: asWrangler, success: true, meta: { duration: 1 } }])}`];
  }
  return out;
}

suite('the private exports', () => {
  it('give the same answer through a local copy of the rows', async () => {
    const db = await fixture();
    const local = localDbFromExports(exportRowsFromTexts(await wranglerExports(db)), process.cwd());
    const pages = await selectChangedPages(local, { explicitSlugs: ['b-pulled-fennimore-ct'] });
    expect(Object.fromEntries(pages.buildings)).toEqual(EXPECTED_BUILDINGS);
    expect(Object.fromEntries(pages.landlords)).toEqual({ 'l-business': [CHANGE_REASONS.landlordProfile] });
    // A "null" owner key would have been a flagged key of its own.
    const keys = (await local.prepare('SELECT owner_key FROM parcel_privacy WHERE owner_key IS NOT NULL').all<{ owner_key: string }>()).results;
    expect(keys.map((k) => k.owner_key).sort()).toEqual([PERSON, 'TALLOWAY TOBIAS']);
  });

  it('refuses the summary --remote --file prints, a failed query and a missing column, without quoting the file', () => {
    const summary = JSON.stringify([{ results: [{ [IMPORT_SUMMARY_KEY]: 1, 'Rows read': 9 }], success: true }]);
    expect(() => exportRowsFromTexts({ buildings: [summary] })).toThrow(/--remote --file/);
    expect(() => exportRowsFromTexts({ landlords: [JSON.stringify([{ results: [], success: false }])] })).toThrow(/failed query/);
    const missing = JSON.stringify([{ results: [{ id: 'l1', slug: 's', nickname: 'QUILLFEATHER' }], success: true }]);
    expect(() => exportRowsFromTexts({ landlords: [missing] })).toThrow(/no name column/);
    try {
      exportRowsFromTexts({ landlords: [missing] });
    } catch (error) {
      expect(String(error)).not.toContain('QUILLFEATHER');
    }
  });

  it('can be saved in LIMIT/OFFSET parts without skipping or repeating a row', async () => {
    const db = await fixture();
    const whole = await wranglerExports(db);
    const parts = { ...whole };
    for (const table of EXPORT_TABLES) {
      const select = exportSelect(table).replace(/;$/, '');
      expect(select).toMatch(new RegExp(`ORDER BY ${EXPORT_ORDER[table]}$`));
      const texts: string[] = [];
      for (let offset = 0; ; offset += 2) {
        const rows = (await db.prepare(`${select} LIMIT 2 OFFSET ${offset}`).all()).results;
        texts.push(JSON.stringify([{ results: rows, success: true }]));
        if (rows.length === 0) break;
      }
      parts[table] = texts;
    }
    expect(exportRowsFromTexts(parts)).toEqual(exportRowsFromTexts(whole));
    const local = localDbFromExports(exportRowsFromTexts(parts), process.cwd());
    expect(Object.fromEntries((await selectChangedPages(local, { explicitSlugs: ['b-pulled-fennimore-ct'] })).buildings)).toEqual(EXPECTED_BUILDINGS);
  });

  it('are read by the SELECT files the coordinator runs, which only read', () => {
    for (const table of EXPORT_TABLES) {
      const sql = readFileSync(join(process.cwd(), 'scripts', 'sql', 'sitemap-lastmod', `${table}.sql`), 'utf8');
      const body = sql.split(/\r?\n/).filter((line) => !line.startsWith('--')).join('\n').trim();
      expect(body).toBe(exportSelect(table));
      expect(body).toMatch(/^SELECT /);
      expect(body).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|PRAGMA)\b/i);
      expect(sql).toContain('--command');
      expect(body).toMatch(new RegExp(`ORDER BY ${EXPORT_ORDER[table]};$`));
      for (const column of EXPORT_COLUMNS[table]) expect(body).toContain(column);
    }
  });
});
