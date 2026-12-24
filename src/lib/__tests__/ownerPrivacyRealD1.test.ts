// The owner-occupant rule on every public surface, on D1's own engine (`helpers/realD1.ts`).
// The node:sqlite suites (`ownerPrivacyFlaggedKeys`, `ownerPrivacyRender`) prove the decisions;
// this proves them where they run. Until December 2026 the flag check could not compile on D1:
// the owner list and landlord search failed closed (a 404 and no owner matches), and every
// building page fell back to hiding each person's name. A broken query hid everything, so a
// working one could leak where the broken one could not; every case below therefore checks a
// hidden owner on each surface, and a shown owner on the surfaces that list owners. Every
// statement each surface ran is recorded, and any D1 refusal fails the case.
// Fictional owners, addresses and parcels only.
import { afterEach, describe, expect, it } from 'vitest';
import { INDIVIDUAL_OWNER_LABEL, ownerPrivacyFacts } from '../records/ownerPrivacy';
import { OWNER_LIST_ROWS_SQL, loadOwnerList, ownerListHref, ownerOfRecordDisplay, ownerSearchSql, searchOwnerNames } from '../records/ownerList';
import { CHANGE_REASONS, selectChangedPages } from '../sitemapChanges';
import {
  addPublicSiteAdmin,
  allSitemaps,
  publicJson,
  renderBuilding,
  renderOwnerList,
  renderSearch,
  seedBuilding,
  seedParcelPrivacy,
  seedReview,
  visibleText,
} from './helpers/publicSite';
import { recordingDb, startRealD1, type RealD1, type RecordingDb } from './helpers/realD1';

const NOW = new Date('2026-12-24T12:00:00Z');
const PERSON = 'QUILLFEATHER MARGO';
const BUSINESS = 'HOLLOWMERE HOLDINGS LLC';
const NEAR_BUSINESS = 'QUILLFEATHER MANAGEMENT LLC';
const SHOWN_PERSON = 'TALLOWAY TOBIAS';

let open: RealD1[] = [];

afterEach(async () => {
  for (const real of open) await real.dispose();
  open = [];
});

/**
 * The site's buildings: `owner` on b-1 and b-2 (both parcels cleared, so only a flagged key can
 * hide it), a business with three buildings, a person with two cleared parcels, and a business
 * that shares the flagged person's surname and first initial. Every building has a review, so
 * every one is on the map, in the sitemap and in browse.
 */
async function site(owner: string): Promise<RecordingDb> {
  const real = await startRealD1();
  open.push(real);
  const recording = recordingDb(real.db);
  const db = recording.db;
  await addPublicSiteAdmin(db);
  const buildings: Array<[string, string, string]> = [
    ['b-1', '0900000001', owner],
    ['b-2', '0900000002', owner],
    ['b-3', '0900000003', BUSINESS],
    ['b-4', '0900000004', BUSINESS],
    ['b-5', '0900000005', `${BUSINESS}.`],
    ['b-6', '0900000006', SHOWN_PERSON],
    ['b-7', '0900000007', SHOWN_PERSON],
    ['b-8', '0900000008', NEAR_BUSINESS],
    ['b-9', '0900000009', NEAR_BUSINESS],
  ];
  for (const [id, parcel, name] of buildings) {
    await seedBuilding(db, { id, address: `${Number(parcel.slice(-2)) * 2 + 1} Fennimore Ct`, parcel, owner: name });
    await seedParcelPrivacy(db, parcel, { ownerHidden: 0, smallBuilding: 0 });
    await seedReview(db, { id: `r-${id}`, buildingId: id });
  }
  return recording;
}

/** `owner` as a whole name in `text`, so "QUILLFEATHER M" does not match inside "QUILLFEATHER MANAGEMENT". */
function namesOwner(text: string, owner: string): boolean {
  const escaped = owner.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Z0-9])${escaped}($|[^A-Z0-9])`).test(text.toUpperCase());
}

/**
 * Every surface a reader or a crawler can reach, and the sitemap change list, for a hidden
 * owner. `alsoChanged` is any other building the change list carries (one on a flagged parcel).
 */
async function expectHiddenEverywhere(recording: RecordingDb, owner: string, alsoChanged: string[] = []): Promise<void> {
  const db = recording.db;
  for (const id of ['b-1', 'b-2']) {
    const page = await renderBuilding(db, id);
    expect(page.status, id).toBe(200);
    expect(visibleText(page.html), id).toContain(INDIVIDUAL_OWNER_LABEL);
    expect(namesOwner(page.html, owner), id).toBe(false);
    expect(await ownerOfRecordDisplay(db, id, { owner, condominium: false, parcelId: `090000000${id.slice(-1)}` }), id).toEqual({
      hidden: true,
      href: null,
    });
  }
  expect(await loadOwnerList(db, owner, 1, NOW)).toEqual({ found: false });
  const list = await renderOwnerList(db, owner);
  expect(list.status).toBe(404);
  expect(list.headers.get('X-Robots-Tag')).toBe('noindex');
  expect(namesOwner(list.html, owner)).toBe(false);
  // Landlord search, by surname and by the whole name, finds the nearby business but not the person.
  const surname = owner.split(/[ -]/)[0];
  for (const typed of [surname, owner]) {
    const found = await searchOwnerNames(db, typed);
    expect(found.matches.map((m) => m.key), typed).not.toContain(owner);
    expect(found.matches.map((m) => m.key).filter((key) => !key.includes('LLC')), typed).toEqual([]);
  }
  expect((await searchOwnerNames(db, surname)).matches.map((m) => m.key)).toEqual([NEAR_BUSINESS]);
  for (const type of ['landlords', 'buildings'] as const) {
    // Typed by surname, the page must not name the owner anywhere.
    const bySurname = await renderSearch(db, surname, type);
    expect(bySurname.status, `${type} ${surname}`).toBe(200);
    expect(namesOwner(bySurname.html, owner), `${type} ${surname}`).toBe(false);
    // Typed in full, the page repeats what was typed (title, search box, tab links); the owner
    // matches and every link to an owner list must still leave the owner out.
    const byName = await renderSearch(db, owner, type);
    expect(byName.status, `${type} ${owner}`).toBe(200);
    const matches = byName.html.match(/<section[^>]*aria-labelledby="owner-of-record-matches"[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(namesOwner(matches, owner), `${type} ${owner}`).toBe(false);
    const ownerLinks = [...byName.html.matchAll(/href="(\/owner-of-record\?[^"]*)"/g)].map((m) => decodeURIComponent(m[1].replace(/\+/g, ' ')));
    expect(ownerLinks.filter((href) => namesOwner(href, owner)), `${type} ${owner}`).toEqual([]);
  }
  // Search results (both kinds), autocomplete and the map JSON, typed both ways (none of them
  // echoes the query), and every sitemap file. Each answered, so an empty error body cannot pass.
  for (const response of [...(await publicJson(db, surname)), ...(await publicJson(db, owner)), ...(await allSitemaps(db))]) {
    expect(response.status, response.path).toBe(200);
    expect(namesOwner(response.body, owner), response.path).toBe(false);
  }
  const changed = await selectChangedPages(db);
  expect(changed.buildings.get('b-1')).toEqual([CHANGE_REASONS.ownerNameHidden]);
  expect(changed.buildings.get('b-2')).toEqual([CHANGE_REASONS.ownerNameHidden]);
  expect([...changed.buildings.keys()].sort()).toEqual(['b-1', 'b-2', ...alsoChanged].sort());
}

/** The owners the case did not flag: the business's list and search, and a person with two cleared parcels. */
async function expectOthersShown(recording: RecordingDb): Promise<void> {
  const db = recording.db;
  const list = await loadOwnerList(db, BUSINESS, 1, NOW);
  expect(list.found && list.buildings.map((b) => b.id)).toEqual(['b-3', 'b-4', 'b-5']);
  const page = await renderOwnerList(db, BUSINESS);
  expect(page.status).toBe(200);
  expect(visibleText(page.html)).toContain(BUSINESS);
  expect(await searchOwnerNames(db, 'hollowmere')).toEqual({ matches: [{ key: BUSINESS, owner: BUSINESS, buildings: 3 }], total: 1 });
  const search = await renderSearch(db, 'hollowmere', 'landlords');
  expect(search.html).toContain(ownerListHref(BUSINESS).replace(/&/g, '&amp;'));
  const building = await renderBuilding(db, 'b-3');
  expect(building.html).toContain(BUSINESS);
  // A person the export clears, with two parcels here, keeps the name and the link: no over-hiding.
  const shown = await renderBuilding(db, 'b-6');
  expect(visibleText(shown.html)).toContain(SHOWN_PERSON);
  expect(await ownerOfRecordDisplay(db, 'b-6', { owner: SHOWN_PERSON, condominium: false, parcelId: '0900000006' })).toEqual({
    hidden: false,
    href: ownerListHref(SHOWN_PERSON),
  });
  expect((await loadOwnerList(db, SHOWN_PERSON, 1, NOW)).found).toBe(true);
  expect((await searchOwnerNames(db, 'talloway')).matches.map((m) => m.key)).toEqual([SHOWN_PERSON]);
  // The business that shares the person's surname and first initial is never hidden by the flag.
  expect((await ownerPrivacyFacts(db, NEAR_BUSINESS, '0900000008')).flaggedKey).toBe(false);
  expect((await loadOwnerList(db, NEAR_BUSINESS, 1, NOW)).found).toBe(true);
}

function expectNoRefusals(recording: RecordingDb): void {
  expect(recording.failures).toEqual([]);
  const prepared = [...recording.prepared];
  expect(prepared).toContain(OWNER_LIST_ROWS_SQL);
  expect(prepared).toContain(ownerSearchSql(true));
}

describe('on D1, with nothing flagged', { timeout: 120_000 }, () => {
  it('shows and links every owner the linking rules allow, and lists and finds them', async () => {
    const recording = await site(PERSON);
    await expectOthersShown(recording);
    expect((await loadOwnerList(recording.db, PERSON, 1, NOW)).found).toBe(true);
    expect((await searchOwnerNames(recording.db, 'quillfeather')).matches.map((m) => m.key).sort()).toEqual([NEAR_BUSINESS, PERSON]);
    expect((await selectChangedPages(recording.db)).buildings.size).toBe(0);
    expectNoRefusals(recording);
  });
});

describe('on D1, a flagged individual is hidden on every surface', { timeout: 120_000 }, () => {
  it.each([
    // The exact key, flagged on a parcel the site holds no building for (pk branch).
    ['the exact key', PERSON, [{ parcel: '0900000099', ownerKey: PERSON }]],
    // Loose matches against a parcel_privacy key. Only the first reaches the pl branch alone: its
    // initial key (QUILLFEATHER J) differs from the flagged one (QUILLFEATHER M). The next three
    // also match through pi.
    ['an initial before the given name', 'QUILLFEATHER J MARGO', [{ parcel: '0900000099', ownerKey: PERSON }]],
    ['a middle initial', `${PERSON} J`, [{ parcel: '0900000099', ownerKey: PERSON }]],
    ['a hyphenated surname', 'QUILLFEATHER-ASH MARGO', [{ parcel: '0900000099', ownerKey: 'QUILLFEATHER ASH MARGO' }]],
    ['a generational suffix', `${PERSON} JR`, [{ parcel: '0900000099', ownerKey: `${PERSON} III` }]],
    // Surname and first initial (pi branch).
    ['the same surname and first initial', 'QUILLFEATHER MARGOT', [{ parcel: '0900000099', ownerKey: PERSON }]],
  ])('%s', async (_label, owner, flags) => {
    const recording = await site(owner);
    for (const flag of flags) await seedParcelPrivacy(recording.db, flag.parcel, { ownerHidden: 1, smallBuilding: 1, ownerKey: flag.ownerKey });
    await expectHiddenEverywhere(recording, owner);
    await expectOthersShown(recording);
    expectNoRefusals(recording);
  });

  it.each([
    // A building_owners row on a flagged parcel carries the flagged spelling (fk, fl and fi branches).
    ['the exact key on a flagged parcel the site holds', PERSON, PERSON],
    ['a loose match to a building on a flagged parcel', PERSON, 'QUILLFEATHER J MARGO'],
    ['an initial match to a building on a flagged parcel', 'QUILLFEATHER M', PERSON],
  ])('%s', async (_label, owner, flaggedSpelling) => {
    const recording = await site(owner);
    await seedBuilding(recording.db, { id: 'b-10', address: '41 Fennimore Ct', parcel: '0900000010', owner: flaggedSpelling });
    await seedParcelPrivacy(recording.db, '0900000010', { ownerHidden: 1, smallBuilding: 1 });
    // b-10 is on the flagged parcel, so the change list carries it as well.
    await expectHiddenEverywhere(recording, owner, ['b-10']);
    await expectOthersShown(recording);
    expectNoRefusals(recording);
  });
});
