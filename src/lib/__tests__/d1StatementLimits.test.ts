// Every records statement must run on D1, not only on node:sqlite. D1 caps an expression tree
// at depth 100 (node:sqlite: 1000), and SQLite counts a subquery's expressions into the depth
// of the expression around it, so an EXISTS over the owner-occupant rule's long loose-key
// expressions passed every unit test and failed every production request: the owner of record
// list answered 404 and landlord search found no owner names (December 2026). This suite runs
// each statement on D1's own engine (`helpers/realD1.ts`), so the next one fails here.
//
// Two halves. The static half compiles every statement-shaped string the covered modules
// export, every fragment wrapped in the smallest statement that uses it, and every builder's
// output. The dynamic half calls every exported reader of those modules on a seeded database
// and fails on any statement D1 refused, including the ones a reader caught and turned into a
// fallback. Every exported function of a covered module must be listed here as a builder, a
// reader or a helper that touches no database, and every exported string that reads like SQL
// as a statement or a wrapped fragment, so a new export fails the inventory tests until it is
// classified. A module outside the list that writes the loose-key or flag SQL fails until it
// is covered. The covered modules are the ones public pages read owner and records data
// through; the records writers (pulls, queue, corrections, settings) are not compiled here.
// Fictional owners and addresses only.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as ownerPrivacy from '../records/ownerPrivacy';
import * as ownerList from '../records/ownerList';
import * as owners from '../records/owners';
import * as query from '../records/query';
import * as coverage from '../records/coverage';
import * as sitemap from '../sitemap';
import * as sitemapChanges from '../sitemapChanges';
import { addPublicSiteAdmin, seedBuilding, seedLandlord, seedParcelPrivacy, seedReview } from './helpers/publicSite';
import { d1CompileError, parameterCount, recordingDb, startRealD1, type RealD1, type RecordingDb } from './helpers/realD1';

const MODULES: Record<string, Record<string, unknown>> = {
  'records/ownerPrivacy': ownerPrivacy,
  'records/ownerList': ownerList,
  'records/owners': owners,
  'records/query': query,
  'records/coverage': coverage,
  sitemap,
  sitemapChanges,
};

const STATEMENT = /^\s*(WITH|SELECT|INSERT|UPDATE|DELETE|REPLACE)\b/i;
const FRAGMENT_NAME = /_(SQL|FROM)$/;
// Upper-case SQL words, so an exported string that holds SQL counts as a fragment whatever its
// name. Plain labels and paths export no upper-case SQL words.
const SQL_WORDS = /\b(SELECT|EXISTS|CASE WHEN|JOIN|WHERE|FROM|HAVING|COALESCE|GROUP BY|ORDER BY)\b/;

/**
 * Exported SQL fragments, each wrapped in the smallest statement that uses it the way its
 * callers do. A fragment's depth adds to whatever surrounds it, so the statements that embed
 * it are checked too (below); this catches a fragment that is too deep on its own.
 */
const FRAGMENTS: Record<string, (fragment: string) => string> = {
  'records/ownerPrivacy.HIDDEN_PARCELS_SQL': (f) => `SELECT ${f} FROM building_owners bo ${ownerPrivacy.PARCEL_PRIVACY_JOIN_SQL}`,
  'records/ownerPrivacy.UNKNOWN_PARCELS_SQL': (f) => `SELECT ${f} FROM building_owners bo ${ownerPrivacy.PARCEL_PRIVACY_JOIN_SQL}`,
  'records/ownerPrivacy.PARCEL_PRIVACY_JOIN_SQL': (f) => `SELECT bo.owner_key FROM building_owners bo ${f}`,
  'records/ownerPrivacy.OWNER_SHOWN_HAVING_SQL': (f) =>
    `SELECT bo.owner_key FROM building_owners bo ${ownerPrivacy.PARCEL_PRIVACY_JOIN_SQL} GROUP BY bo.owner_key HAVING ${f}`,
  'sitemap.LANDLORD_SITEMAP_FROM': (f) => `SELECT l.id ${f}`,
};

/** Exported functions that build SQL, with the statements to check for each. */
const BUILDERS: Record<string, () => string[]> = {
  'records/ownerPrivacy.looseOwnerKeySql': () => [
    `SELECT ${ownerPrivacy.looseOwnerKeySql('bo.owner_key')} AS loose FROM building_owners bo`,
    `SELECT ${ownerPrivacy.looseOwnerKeySql('owner_key')} AS loose FROM parcel_privacy WHERE owner_hidden = 1`,
  ],
  'records/ownerPrivacy.initialOwnerKeySql': () => [
    `SELECT ${ownerPrivacy.initialOwnerKeySql('bo.owner_key')} AS initial FROM building_owners bo`,
    `SELECT ${ownerPrivacy.initialOwnerKeySql('owner_key')} AS initial FROM parcel_privacy WHERE owner_hidden = 1`,
  ],
  'records/ownerPrivacy.ownerFlaggedSql': () => [
    `WITH q(k, l, i, e) AS (SELECT ?, ?, ?, ?) SELECT ${ownerPrivacy.ownerFlaggedSql('q.k', 'q.l', 'q.i', 'q.e')} AS flagged FROM q`,
  ],
  'records/ownerList.ownerSearchSql': () => [ownerList.ownerSearchSql(true), ownerList.ownerSearchSql(false)],
  'sitemapChanges.lastmodOverridesSql': () =>
    sitemapChanges
      .lastmodOverridesSql(
        {
          buildings: new Map([['b-1', [sitemapChanges.CHANGE_REASONS.ownerNameHidden]]]),
          landlords: new Map([['l-1', [sitemapChanges.CHANGE_REASONS.landlordProfile]]]),
          unknownSlugs: 0,
        },
        sitemapChanges.changedAtSeconds('2026-12-10'),
      )
      .split('\n')
      .filter((line) => !line.startsWith('--'))
      .join('\n')
      .split(/;\s*(?:\n|$)/)
      .filter((statement) => statement.trim() !== ''),
};

/** Every exported reader that takes the database, as the dynamic half below calls it. */
const READERS = [
  'records/ownerPrivacy.readOwnerFlagged',
  'records/ownerPrivacy.ownerPrivacyFacts',
  'records/ownerList.ownerOfRecordDisplay',
  'records/ownerList.ownerOfRecordHref',
  'records/ownerList.loadOwnerList',
  'records/ownerList.searchOwnerNames',
  'records/owners.ownersTableExists',
  'records/owners.ownerStatements',
  'records/owners.ownerRolloverStatement',
  'records/query.getBuildingRecords',
  'records/query.getRecordsViews',
  'records/query.getCurrentAssessment',
  'records/coverage.hasDeeperPull',
  'records/coverage.pendingQueueReason',
  'records/coverage.recordsRequestState',
  'sitemap.buildingChunkCount',
  'sitemap.buildingSitemapEntries',
  'sitemap.landlordSitemapEntries',
  'sitemapChanges.buildingsWithHiddenOwner',
  'sitemapChanges.buildingsOnFlaggedParcels',
  'sitemapChanges.buildingsWithRecordsButNoOwnerRow',
  'sitemapChanges.smallReviewedBuildings',
  'sitemapChanges.selectChangedPages',
];

/** Exported functions that never touch a database: key and URL helpers, renderers, formatters. */
const HELPERS = [
  'records/ownerPrivacy.ownerNameHidden',
  'records/ownerPrivacy.looseOwnerKey',
  'records/ownerPrivacy.initialOwnerKey',
  'records/ownerPrivacy.ownerFlaggedBinds',
  'records/ownerPrivacy.factsFromRow',
  'records/ownerList.ownerListHref',
  'records/ownerList.ownerRecordCounts',
  'records/query.validatePayload',
  'records/coverage.isPulledState',
  'sitemap.toLastmod',
  'sitemap.renderUrlSet',
  'sitemap.renderSitemapIndex',
  'sitemap.siteUrlFrom',
  'sitemapChanges.changeCounts',
  'sitemapChanges.changedAtSeconds',
];

function exportsOf(predicate: (name: string, value: unknown) => boolean): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = [];
  for (const [module, ns] of Object.entries(MODULES)) {
    for (const [name, value] of Object.entries(ns)) if (predicate(name, value)) out.push([`${module}.${name}`, value]);
  }
  return out;
}

const EXPORTED_STATEMENTS = exportsOf((_name, value) => typeof value === 'string' && STATEMENT.test(value)) as Array<[string, string]>;
const EXPORTED_FRAGMENTS = exportsOf(
  (name, value) => typeof value === 'string' && !STATEMENT.test(value) && (FRAGMENT_NAME.test(name) || SQL_WORDS.test(value)),
) as Array<[string, string]>;
const ALL_STATEMENTS: Array<[string, string]> = [
  ...EXPORTED_STATEMENTS,
  ...EXPORTED_FRAGMENTS.filter(([name]) => FRAGMENTS[name]).map(([name, fragment]): [string, string] => [name, FRAGMENTS[name](fragment)]),
  ...Object.entries(BUILDERS).flatMap(([name, build]) => build().map((sql, i): [string, string] => [`${name} #${i + 1}`, sql])),
];

let real: RealD1;

beforeAll(async () => {
  real = await startRealD1();
}, 60_000);

afterAll(async () => {
  await real?.dispose();
});

describe('the real D1 engine', () => {
  it('enforces the limits node:sqlite does not, so a pass here means something', async () => {
    let deep = '1';
    for (let i = 0; i < 99; i++) deep = `(${deep} + 1)`;
    expect(await d1CompileError(real.db, `SELECT ${deep}`)).toBeNull();
    expect(await d1CompileError(real.db, `SELECT (${deep} + 1)`)).toMatch(/Expression tree is too large \(maximum depth 100\)/);
    // A subquery's depth counts into the expression around it.
    let half = '1';
    for (let i = 0; i < 50; i++) half = `(${half} + 1)`;
    expect(await d1CompileError(real.db, `SELECT EXISTS (SELECT 1 WHERE ${half} > 0)`)).toMatch(/Expression tree is too large/);
    expect(await d1CompileError(real.db, 'SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5')).toBeNull();
    expect(
      await d1CompileError(real.db, 'SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6'),
    ).toMatch(/too many terms in compound SELECT/);
  });

  it('counts parameters the way D1 binds them', () => {
    expect(parameterCount('SELECT ?, ? FROM t WHERE a = ?')).toBe(3);
    expect(parameterCount("SELECT '?' || ? FROM t WHERE a LIKE ? ESCAPE '\\'")).toBe(2);
    expect(parameterCount('SELECT ?1, ?2, ?1')).toBe(2);
    expect(parameterCount('SELECT 1 -- ?\nFROM t /* ? */ WHERE "?" = ?')).toBe(1);
  });
});

describe('every records statement compiles on D1', () => {
  it('covers every SQL string, fragment and builder the covered modules export', () => {
    expect(EXPORTED_STATEMENTS.length).toBeGreaterThan(5);
    // A new fragment needs a wrapping statement in FRAGMENTS.
    expect(EXPORTED_FRAGMENTS.map(([name]) => name).filter((name) => !FRAGMENTS[name])).toEqual([]);
    expect(Object.keys(FRAGMENTS).filter((name) => !EXPORTED_FRAGMENTS.some(([n]) => n === name))).toEqual([]);
    // A new SQL builder needs its statements in BUILDERS.
    const builders = exportsOf((name, value) => typeof value === 'function' && /Sql$/.test(name)).map(([name]) => name);
    expect(builders.sort()).toEqual(Object.keys(BUILDERS).sort());
    // A new reader needs a call in the dynamic half.
    const readers = exportsOf((_name, value) => typeof value === 'function' && /^(async\s+)?function\s*\w*\s*\(\s*db\b/.test(String(value))).map(
      ([name]) => name,
    );
    expect(readers.sort()).toEqual([...READERS].sort());
    // Every exported function is classified, so a reader written as an arrow function, or with
    // its database argument under another name, cannot slip past the pattern above.
    const classified = [...Object.keys(BUILDERS), ...READERS, ...HELPERS];
    expect(new Set(classified).size).toBe(classified.length);
    const functions = exportsOf((_name, value) => typeof value === 'function').map(([name]) => name);
    expect(functions.filter((name) => !classified.includes(name))).toEqual([]);
    expect(classified.filter((name) => !functions.includes(name))).toEqual([]);
  });

  it('covers every module that writes the owner-occupant rule in SQL', () => {
    // Any source outside the tests that calls the loose or initial key SQL, or the flagged SQL,
    // builds a statement this suite must compile. scripts/sql/flagged-owner-names.sql is the
    // one exception: it runs on a local node:sqlite copy of the exports, never on D1, and says so.
    const root = process.cwd();
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) {
          if (entry !== '__tests__' && entry !== 'node_modules') walk(path);
        } else if (/\.(ts|tsx|astro|mjs|js)$/.test(entry)) {
          if (/\b(looseOwnerKeySql|initialOwnerKeySql|ownerFlaggedSql|OWNER_FLAGGED_SQL)\b/.test(readFileSync(path, 'utf8'))) {
            found.push(relative(root, path).replace(/\\/g, '/'));
          }
        }
      }
    };
    for (const dir of ['src', 'scripts', 'workers']) walk(join(root, dir));
    const covered = Object.keys(MODULES).map((m) => `src/lib/${m}.ts`);
    expect(found.filter((file) => !covered.includes(file))).toEqual([]);
    expect(readFileSync(join(root, 'scripts', 'sql', 'flagged-owner-names.sql'), 'utf8')).toMatch(
      /Do not run it with `wrangler d1 execute --remote --file`/,
    );
  });

  it.each(ALL_STATEMENTS)('%s', async (_name, sql) => {
    expect(await d1CompileError(real.db, sql)).toBeNull();
  });

  it('refuses to build the flag check over the loose SQL itself, the shape that broke production', async () => {
    const loose = ownerPrivacy.looseOwnerKeySql('bo.owner_key');
    const initial = ownerPrivacy.initialOwnerKeySql('bo.owner_key');
    expect(() => ownerPrivacy.ownerFlaggedSql('bo.owner_key', loose, initial, 'bo.is_entity')).toThrow(/a column or a parameter/);
    expect(() => ownerPrivacy.ownerFlaggedSql(`upper(${'bo.owner_key'})`, 'q.l', 'q.i', 'q.e')).toThrow(/a column or a parameter/);
    // The same branch written the old way, the deep comparison straight in the EXISTS's WHERE
    // under an expression that holds the loose SQL too, is past D1's limit.
    const oldBranch =
      `SELECT (bo.is_entity = 0 AND ${loose} <> '' AND EXISTS (SELECT 1 FROM parcel_privacy pl ` +
      `WHERE pl.owner_hidden = 1 AND ${ownerPrivacy.looseOwnerKeySql('pl.owner_key')} = ${loose})) AS flagged FROM building_owners bo`;
    expect(await d1CompileError(real.db, oldBranch)).toMatch(/Expression tree is too large \(maximum depth 100\)/);
  });
});

const PERSON = 'QUILLFEATHER MARGO';
const BUSINESS = 'HOLLOWMERE HOLDINGS LLC';
const NOW = new Date('2026-12-24T12:00:00Z');

describe('every records reader runs on D1 without a refused statement', () => {
  let recording: RecordingDb;

  beforeAll(async () => {
    const fresh = await startRealD1();
    await real.dispose();
    real = fresh;
    recording = recordingDb(real.db);
    const db = recording.db;
    await addPublicSiteAdmin(db);
    // A business with three buildings, a person with two on cleared parcels, a person flagged by
    // a parcel the site holds no building for, and that person's loose and initial variants.
    await seedBuilding(db, { id: 'b-1', address: '3 Fennimore Ct', parcel: '0900000001', owner: BUSINESS });
    await seedBuilding(db, { id: 'b-2', address: '5 Fennimore Ct', parcel: '0900000002', owner: BUSINESS });
    await seedBuilding(db, { id: 'b-3', address: '7 Fennimore Ct', parcel: '0900000003', owner: `${BUSINESS}.` });
    await seedBuilding(db, { id: 'b-4', address: '9 Fennimore Ct', parcel: '0900000004', owner: 'TALLOWAY TOBIAS' });
    await seedBuilding(db, { id: 'b-5', address: '11 Fennimore Ct', parcel: '0900000005', owner: 'TALLOWAY TOBIAS' });
    await seedBuilding(db, { id: 'b-6', address: '13 Fennimore Ct', parcel: '0900000006', owner: `${PERSON} J` });
    await seedBuilding(db, { id: 'b-7', address: '15 Fennimore Ct', parcel: '0900000007', owner: 'QUILLFEATHER MARGOT' });
    for (const parcel of ['0900000001', '0900000002', '0900000003', '0900000004', '0900000005', '0900000006', '0900000007']) {
      await seedParcelPrivacy(db, parcel, { ownerHidden: 0, smallBuilding: 0 });
    }
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: PERSON });
    await seedLandlord(db, { id: 'l-1', name: 'Hollowmere Property Management', slug: 'hollowmere-pm' });
    await db.prepare("UPDATE buildings SET landlord_id = 'l-1' WHERE id = 'b-1'").run();
    await seedReview(db, { id: 'r-1', buildingId: 'b-1' });
    expect(recording.failures).toEqual([]);
  }, 60_000);

  it('reads the owner-occupant facts, the owner list and landlord search', async () => {
    const db = recording.db;
    expect(await ownerPrivacy.readOwnerFlagged(db, PERSON)).toBe(true);
    expect(await ownerPrivacy.readOwnerFlagged(db, BUSINESS)).toBe(false);
    expect((await ownerPrivacy.ownerPrivacyFacts(db, BUSINESS, '0900000001')).flaggedKey).toBe(false);
    expect(await ownerList.ownerOfRecordDisplay(db, 'b-1', { owner: BUSINESS, condominium: false, parcelId: '0900000001' })).toEqual({
      hidden: false,
      href: ownerList.ownerListHref(BUSINESS),
    });
    expect(await ownerList.ownerOfRecordHref(db, 'b-6', { owner: `${PERSON} J`, condominium: false, parcelId: '0900000006' })).toBeNull();
    const list = await ownerList.loadOwnerList(db, BUSINESS, 1, NOW);
    expect(list.found && list.buildings.map((b) => b.id)).toEqual(['b-1', 'b-2', 'b-3']);
    expect((await ownerList.searchOwnerNames(db, 'hollowmere')).matches.map((m) => m.key)).toEqual([BUSINESS]);
    expect((await ownerList.searchOwnerNames(db, 'x'.repeat(60))).matches).toEqual([]);
    expect(await ownerPrivacy.readOwnerFlagged(db, `${PERSON} J`)).toBe(true);
    expect(await ownerPrivacy.readOwnerFlagged(db, 'QUILLFEATHER MARGOT')).toBe(true);
    expect(recording.failures).toEqual([]);
  });

  it('reads the owners table, the records views and the request state', async () => {
    const db = recording.db;
    expect(await owners.ownersTableExists(db)).toBe(true);
    await db.batch([owners.ownerRolloverStatement(db, 'b-1', ['FY2026'])]);
    expect(await query.getBuildingRecords(db, 'b-1')).not.toBeNull();
    expect((await query.getRecordsViews(db, ['b-1', 'b-2'], ['permit', 'violation'])).size).toBe(2);
    expect((await query.getCurrentAssessment(db, 'b-1'))?.parcelId).toBe('0900000001');
    expect(await coverage.hasDeeperPull(db, 'b-1')).toBe(true);
    expect(await coverage.pendingQueueReason(db, 'b-1')).toBeNull();
    expect(await coverage.recordsRequestState(db, 'b-1')).toBe('pulled');
    // ownerStatements is the owner write every seeded pull ran on D1.
    expect([...recording.prepared].some((sql) => /^INSERT OR REPLACE INTO building_owners/.test(sql))).toBe(true);
    expect(recording.failures).toEqual([]);
  });

  it('reads the sitemap and the pages privacy round 1 changed', async () => {
    const db = recording.db;
    expect(await sitemap.buildingChunkCount(db)).toBe(1);
    expect((await sitemap.buildingSitemapEntries(db, 1)).length).toBeGreaterThan(0);
    expect((await sitemap.landlordSitemapEntries(db)).map((l) => l.slug)).toEqual(['hollowmere-pm']);
    expect(await sitemapChanges.buildingsWithHiddenOwner(db)).toEqual(['b-6', 'b-7']);
    expect(await sitemapChanges.buildingsOnFlaggedParcels(db)).toEqual([]);
    expect(await sitemapChanges.buildingsWithRecordsButNoOwnerRow(db)).toEqual([]);
    expect(await sitemapChanges.smallReviewedBuildings(db)).toEqual([]);
    const pages = await sitemapChanges.selectChangedPages(db);
    expect([...pages.buildings.keys()].sort()).toEqual(['b-6', 'b-7']);
    expect(recording.failures).toEqual([]);
  });

  it('ran the owner-occupant statements themselves, so a pass is not an empty run', () => {
    const prepared = [...recording.prepared];
    expect(prepared).toContain(ownerPrivacy.OWNER_FLAGGED_SQL);
    expect(prepared).toContain(ownerList.OWNER_LIST_ROWS_SQL);
    expect(prepared).toContain(ownerList.ownerSearchSql(true));
    expect(prepared).toContain(ownerList.ownerSearchSql(false));
    expect(recording.failures).toEqual([]);
  });
});
