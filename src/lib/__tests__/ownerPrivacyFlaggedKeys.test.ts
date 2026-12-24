// The flagged-key set (privacy round 1 fix round): an owner is hidden when their key is the owner
// key of a flagged parcel_privacy row, or of a building_owners row on a flagged parcel, or equals
// one of those once single-letter tokens are dropped from both. Fictional owners only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  INDIVIDUAL_OWNER_LABEL,
  OWNER_FLAGGED_SQL,
  initialOwnerKey,
  initialOwnerKeySql,
  looseOwnerKey,
  looseOwnerKeySql,
  ownerPrivacyFacts,
} from '../records/ownerPrivacy';
import { OWNER_LIST_ROWS_SQL, loadOwnerList, ownerOfRecordDisplay, searchOwnerNames } from '../records/ownerList';
import { isEntityOwner, ownerKey } from '../records/ownerOfRecord';
import { allSitemaps, publicJson, publicSiteDb, renderBuilding, renderOwnerList, renderSearch, seedBuilding, seedParcelPrivacy, seedReview, visibleText } from './helpers/publicSite';
import { sqliteAvailable, type TestD1Database } from './helpers/sqliteD1';

const suite = sqliteAvailable ? describe : describe.skip;
const NOW = new Date('2026-12-08T12:00:00Z');
const PERSON = 'QUILLFEATHER MARGO';

describe('looseOwnerKey', () => {
  it.each([
    ['QUILLFEATHER MARGO J', 'QUILLFEATHER MARGO'],
    ['QUILLFEATHER J MARGO', 'QUILLFEATHER MARGO'],
    ['J QUILLFEATHER MARGO', 'QUILLFEATHER MARGO'],
    ['QUILLFEATHER MARGO', 'QUILLFEATHER MARGO'],
    ['QUILLFEATHER A A A MARGO', 'QUILLFEATHER MARGO'],
    ['QUILLFEATHER MARGOT', 'QUILLFEATHER MARGOT'],
    ['J Q', ''],
    ['DOE & CO', 'DOE & CO'],
    ['16 EXAMPLE RD NOMINEE TRUST', '16 EXAMPLE RD NOMINEE TRUST'],
    // Hyphens are spaces, and generational suffixes go.
    ['QUILLFEATHER-ASH MARGO', 'QUILLFEATHER ASH MARGO'],
    ['QUILLFEATHER - ASH MARGO', 'QUILLFEATHER ASH MARGO'],
    ['QUILLFEATHER MARGO JR', 'QUILLFEATHER MARGO'],
    ['QUILLFEATHER MARGO SR', 'QUILLFEATHER MARGO'],
    ['QUILLFEATHER MARGO II', 'QUILLFEATHER MARGO'],
    ['QUILLFEATHER MARGO III', 'QUILLFEATHER MARGO'],
    ['QUILLFEATHER MARGO J IV', 'QUILLFEATHER MARGO'],
    ['QUILLFEATHER JRS MARGO', 'QUILLFEATHER JRS MARGO'],
  ])('%s -> %s', (key, loose) => {
    expect(looseOwnerKey(key)).toBe(loose);
  });
});

describe('initialOwnerKey', () => {
  it.each([
    ['QUILLFEATHER MARGO', 'QUILLFEATHER M'],
    ['QUILLFEATHER MARGOT', 'QUILLFEATHER M'],
    ['QUILLFEATHER M', 'QUILLFEATHER M'],
    ['QUILLFEATHER MARGO J', 'QUILLFEATHER M'],
    ['QUILLFEATHER-ASH MARGO', 'QUILLFEATHER A'],
    ['QUILLFEATHER JR MARGO', 'QUILLFEATHER M'],
    ['QUILLFEATHER', ''],
    ['J QUILLFEATHER', ''],
    ['J Q', ''],
    ['16 EXAMPLE RD NOMINEE TRUST', ''],
    ['DOE & CO', ''],
  ])('%s -> %s', (key, initial) => {
    expect(initialOwnerKey(key)).toBe(initial);
  });
});

suite('looseOwnerKeySql', () => {
  it('computes exactly what looseOwnerKey and initialOwnerKey compute', async () => {
    const db = await publicSiteDb();
    const raws = [
      'QUILLFEATHER MARGO J',
      'J. QUILLFEATHER, MARGO',
      'A A A B',
      'QUILLFEATHER  M  M  MARGO',
      "O'WICKERY T",
      'X',
      'DOE JANE M TR',
      'QUILLFEATHER-ASH MARGO JR',
      'QUILLFEATHER -- ASH MARGO',
      '-QUILLFEATHER MARGO-',
      'QUILLFEATHER III M',
      'AB CD',
      'A BC',
      '16 EXAMPLE RD',
      'DOE & CO',
      'ÉLAN MARGO',
    ];
    for (const raw of raws) {
      const key = ownerKey(raw)!;
      const row = await db
        // Bind once through a one-row CTE: Node 22's sqlite rejects a ?1 repeated this many times.
        .prepare(`WITH t(k) AS (VALUES (?)) SELECT ${looseOwnerKeySql('t.k')} AS loose, ${initialOwnerKeySql('t.k')} AS initial FROM t`)
        .bind(key)
        .first<{ loose: string; initial: string }>();
      expect(row!.loose, raw).toBe(looseOwnerKey(key));
      expect(row!.initial, raw).toBe(initialOwnerKey(key));
    }
  });

  it('is the expression migration 0040 indexes, so the flag queries use the indexes', async () => {
    const migration = readFileSync(join(process.cwd(), 'migrations', '0040_parcel_privacy.sql'), 'utf8');
    expect(migration).toContain(`ON parcel_privacy(${looseOwnerKeySql('owner_key')}) WHERE owner_hidden = 1;`);
    expect(migration).toContain(`ON building_owners(${looseOwnerKeySql('owner_key')});`);
    expect(migration).toContain(`ON parcel_privacy(${initialOwnerKeySql('owner_key')}) WHERE owner_hidden = 1;`);
    expect(migration).toContain(`ON building_owners(${initialOwnerKeySql('owner_key')});`);
    const db = await publicSiteDb();
    const plan = (await db.prepare(`EXPLAIN QUERY PLAN ${OWNER_FLAGGED_SQL}`).bind('A', 'A', 'A', 0).all<{ detail: string }>()).results
      .map((r) => r.detail)
      .join('\n');
    expect(plan).toMatch(/idx_parcel_privacy_owner_key/);
    expect(plan).toMatch(/idx_parcel_privacy_owner_loose/);
    expect(plan).toMatch(/idx_building_owners_owner_loose/);
    expect(plan).toMatch(/idx_parcel_privacy_owner_initial/);
    expect(plan).toMatch(/idx_building_owners_owner_initial/);
    expect(plan).not.toMatch(/SCAN (pl|fl|pk|fk|pi|fi)\b/);
  });
});

/** The owner's two buildings on the site, both on parcels the export clears. */
async function twoShownBuildings(owner = PERSON): Promise<TestD1Database> {
  const db = await publicSiteDb();
  await seedBuilding(db, { id: 'b-1', address: '3 Fennimore Ct', parcel: '0900000001', owner });
  await seedBuilding(db, { id: 'b-2', address: '5 Fennimore Ct', parcel: '0900000002', owner });
  await seedParcelPrivacy(db, '0900000001', { ownerHidden: 0, smallBuilding: 1 });
  await seedParcelPrivacy(db, '0900000002', { ownerHidden: 0, smallBuilding: 1 });
  for (const id of ['b-1', 'b-2']) await seedReview(db, { id: `r-${id}`, buildingId: id });
  return db;
}

async function expectHiddenEverywhere(db: TestD1Database, owner: string): Promise<void> {
  const page = await renderBuilding(db, 'b-1');
  expect(visibleText(page.html)).toContain(INDIVIDUAL_OWNER_LABEL);
  expect(page.html.toUpperCase()).not.toContain(owner);
  expect(await ownerOfRecordDisplay(db, 'b-2', { owner, condominium: false, parcelId: '0900000002' })).toEqual({ hidden: true, href: null });
  expect(await loadOwnerList(db, owner, 1, NOW)).toEqual({ found: false });
  const list = await renderOwnerList(db, owner);
  expect(list.status).toBe(404);
  expect(list.headers.get('X-Robots-Tag')).toBe('noindex');
  expect(await searchOwnerNames(db, owner.split(' ')[0])).toEqual({ matches: [], total: 0 });
  expect((await renderSearch(db, owner.split(' ')[0], 'landlords')).html.toUpperCase()).not.toContain(owner);
  for (const response of [...(await publicJson(db, 'Fennimore')), ...(await allSitemaps(db))]) {
    expect(response.body.toUpperCase(), response.path).not.toContain(owner);
  }
}

suite('a flagged parcel the site holds no building for', () => {
  it('is shown while no flagged row names the owner', async () => {
    const db = await twoShownBuildings();
    expect((await searchOwnerNames(db, 'quillfeather')).matches.map((m) => m.key)).toEqual([PERSON]);
    expect((await loadOwnerList(db, PERSON, 1, NOW)).found).toBe(true);
  });

  it('hides the owner on every other building, the list and search, through parcel_privacy.owner_key', async () => {
    const db = await twoShownBuildings();
    // A third parcel, flagged, with no building and no building_owners row on the site.
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: PERSON });
    expect((await ownerPrivacyFacts(db, PERSON, '0900000001')).flaggedKey).toBe(true);
    await expectHiddenEverywhere(db, PERSON);
  });
});

suite('spelling variants of a flagged owner', () => {
  it('hides a spelling with an initial before the given name, matched by the loose key alone', async () => {
    // Loose keys agree (QUILLFEATHER MARGO) but initial keys differ (QUILLFEATHER J against
    // QUILLFEATHER M), and no building sits on the flagged parcel, so only the pl branch can match.
    const db = await twoShownBuildings('QUILLFEATHER J MARGO');
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: PERSON });
    await expectHiddenEverywhere(db, 'QUILLFEATHER J MARGO');
  });

  it('hides a site spelling with a middle initial when the flagged key has none', async () => {
    const db = await twoShownBuildings('QUILLFEATHER MARGO J');
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: PERSON });
    await expectHiddenEverywhere(db, 'QUILLFEATHER MARGO J');
  });

  it('hides a site spelling without the initial when a building_owners row on a flagged parcel has one', async () => {
    const db = await twoShownBuildings();
    // A flagged parcel the site does hold, recorded under a spelling with an initial, and no key
    // in parcel_privacy (an export from before the owner column, say).
    await seedBuilding(db, { id: 'b-3', address: '7 Fennimore Ct', parcel: '0900000003', owner: 'QUILLFEATHER J MARGO' });
    await seedParcelPrivacy(db, '0900000003', { ownerHidden: 1, smallBuilding: 1 });
    await expectHiddenEverywhere(db, PERSON);
  });

  it('hides a hyphenated spelling of the flagged surname', async () => {
    const db = await twoShownBuildings('QUILLFEATHER-ASH MARGO');
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: 'QUILLFEATHER ASH MARGO' });
    await expectHiddenEverywhere(db, 'QUILLFEATHER-ASH MARGO');
  });

  it('hides a spelling with a generational suffix', async () => {
    const db = await twoShownBuildings('QUILLFEATHER MARGO JR');
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: 'QUILLFEATHER MARGO III' });
    await expectHiddenEverywhere(db, 'QUILLFEATHER MARGO JR');
  });

  it('hides an owner who shares the flagged surname and first initial (over-hiding is accepted)', async () => {
    const db = await twoShownBuildings('QUILLFEATHER MARGOT');
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: PERSON });
    await expectHiddenEverywhere(db, 'QUILLFEATHER MARGOT');
  });

  it('hides by surname and initial through a building_owners row on a flagged parcel too', async () => {
    const db = await twoShownBuildings('QUILLFEATHER M');
    await seedBuilding(db, { id: 'b-3', address: '7 Fennimore Ct', parcel: '0900000003', owner: 'QUILLFEATHER MARGO' });
    await seedParcelPrivacy(db, '0900000003', { ownerHidden: 1, smallBuilding: 1 });
    await expectHiddenEverywhere(db, 'QUILLFEATHER M');
  });

  it('does not hide another surname, or the same surname with another first initial', async () => {
    for (const other of ['QUILLFEATHERS MARGO', 'QUILLFEATHER TOBIAS']) {
      const db = await twoShownBuildings(other);
      await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: PERSON });
      expect((await searchOwnerNames(db, 'quillfeather')).matches.map((m) => m.key), other).toEqual([other]);
      expect((await loadOwnerList(db, other, 1, NOW)).found, other).toBe(true);
    }
  });

  it('never matches two names that are nothing but initials', async () => {
    const db = await twoShownBuildings('J Q');
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: 'K L' });
    expect((await ownerPrivacyFacts(db, 'J Q', '0900000001')).flaggedKey).toBe(false);
  });
});

suite('a business near a flagged person', () => {
  /** 1 when the list's per-row SQL check (by the row's stored is_entity) drops the building, else 0. */
  async function storedFlag(db: TestD1Database, buildingId: string): Promise<number> {
    const owner = await db.prepare('SELECT owner_key FROM building_owners WHERE building_id = ?').bind(buildingId).first<{ owner_key: string }>();
    const rows = await db.prepare(OWNER_LIST_ROWS_SQL).bind(owner!.owner_key, 100, 0).all<{ building_id: string }>();
    return rows.results.some((row) => row.building_id === buildingId) ? 0 : 1;
  }

  it.each([
    ['shares the surname and first initial', 'QUILLFEATHER MANAGEMENT LLC', PERSON],
    ['equals the flagged key once initials drop', 'HOLLOWMERE REALTY', 'HOLLOWMERE J REALTY'],
  ])('is never hidden by the flag of a person when it %s', async (_label, business, flaggedKey) => {
    expect(isEntityOwner(business)).toBe(true);
    const db = await twoShownBuildings(business);
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: flaggedKey });
    expect((await ownerPrivacyFacts(db, business, '0900000001')).flaggedKey).toBe(false);
    expect(await ownerOfRecordDisplay(db, 'b-2', { owner: business, condominium: false, parcelId: '0900000002' })).toMatchObject({ hidden: false });
    expect(await storedFlag(db, 'b-1')).toBe(0);
    expect((await renderBuilding(db, 'b-1')).html.toUpperCase()).toContain(business);
  });

  it('is still hidden by its own exact key on a flagged parcel', async () => {
    const business = 'QUILLFEATHER MANAGEMENT LLC';
    const db = await twoShownBuildings(business);
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: ownerKey(business) });
    expect((await ownerPrivacyFacts(db, business, '0900000001')).flaggedKey).toBe(true);
    expect(await storedFlag(db, 'b-1')).toBe(1);
    await expectHiddenEverywhere(db, business);
  });
});

suite('a stored is_entity the classifier no longer agrees with', () => {
  it('lets search ask again with the classifier as it stands now', async () => {
    const db = await twoShownBuildings('QUILLFEATHER MARGOT');
    await seedParcelPrivacy(db, '0900000099', { ownerHidden: 1, smallBuilding: 1, ownerKey: PERSON });
    // Written as an entity under an older classifier; the current one reads a person.
    await db.prepare("UPDATE building_owners SET is_entity = 1 WHERE owner_key = 'QUILLFEATHER MARGOT'").run();
    expect(isEntityOwner('QUILLFEATHER MARGOT')).toBe(false);
    expect(await searchOwnerNames(db, 'quillfeather')).toEqual({ matches: [], total: 0 });
    expect(await loadOwnerList(db, 'QUILLFEATHER MARGOT', 1, NOW)).toEqual({ found: false });
  });
});
