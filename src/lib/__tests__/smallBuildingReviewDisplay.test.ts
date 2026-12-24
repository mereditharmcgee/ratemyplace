// Reviews on a small building (privacy round 1, piece 3): dates as years only, no tenant-status
// line and no voucher answer, on the building, landlord and property manager pages. A large
// building shows those as before. Rent is a range on both, never the exact amount
// (reviewDisplay.ts; rentSizeRanges.test.ts pins the wording). Every other public surface
// carries none of these fields, and no surface ever carries a unit number. Fictional fixtures only.
import { describe, expect, it } from 'vitest';
import { rentRangeAcross, rentRangeLabel, resolveUnitType, unitTypeLabel } from '../reviewDisplay';
import { isSmallBuilding, smallBuildingFlags } from '../reviewPrivacy';
import {
  allSitemaps,
  headOf,
  publicJson,
  publicSiteDb,
  renderBuilding,
  renderLandlord,
  renderManager,
  renderSearch,
  seedBuilding,
  seedLandlord,
  seedManager,
  seedParcelPrivacy,
  seedReview,
  visibleText,
} from './helpers/publicSite';
import { sqliteAvailable, type TestD1Database } from './helpers/sqliteD1';

const suite = sqliteAvailable ? describe : describe.skip;

describe('the small-building decision', () => {
  it.each([
    ['a parcel the export marks small', { parcelId: '0900000001', smallBuildingFlag: 1 }, true],
    ['a parcel the export marks large', { parcelId: '0900000001', smallBuildingFlag: 0 }, false],
    ['a parcel with no parcel_privacy row', { parcelId: '0900000001', smallBuildingFlag: null }, true],
    ['a building with no parcel', { parcelId: null, smallBuildingFlag: 0 }, true],
  ])('%s', (_label, facts, small) => {
    expect(isSmallBuilding(facts)).toBe(small);
  });
});

suite('smallBuildingFlags', () => {
  async function db(): Promise<TestD1Database> {
    const d = await publicSiteDb();
    await seedBuilding(d, { id: 'large', address: '1 Fennimore Ct', parcel: '0900000001' });
    await seedBuilding(d, { id: 'small', address: '2 Fennimore Ct', parcel: '0900000002' });
    await seedBuilding(d, { id: 'unflagged', address: '3 Fennimore Ct', parcel: '0900000003' });
    await seedBuilding(d, { id: 'no-parcel', address: '4 Fennimore Ct', parcel: null });
    // Stored without the leading zero: still finds its row.
    await seedBuilding(d, { id: 'short', address: '5 Fennimore Ct', parcel: '900000004' });
    await seedParcelPrivacy(d, '0900000001', { ownerHidden: 0, smallBuilding: 0 });
    await seedParcelPrivacy(d, '0900000002', { ownerHidden: 0, smallBuilding: 1 });
    await seedParcelPrivacy(d, '0900000004', { ownerHidden: 0, smallBuilding: 0 });
    return d;
  }

  it('reads each building', async () => {
    const flags = await smallBuildingFlags(await db(), ['large', 'small', 'unflagged', 'no-parcel', 'short', 'missing']);
    expect(Object.fromEntries(flags)).toEqual({ large: false, small: true, unflagged: true, 'no-parcel': true, short: false, missing: true });
  });

  it('counts every building small when parcel_privacy cannot be read', async () => {
    const d = await db();
    d.exec('DROP TABLE parcel_privacy');
    const flags = await smallBuildingFlags(d, ['large', 'small']);
    expect(Object.fromEntries(flags)).toEqual({ large: true, small: true });
  });
});

// Fictional review values, distinctive enough to find anywhere they leak.
const UNIT_NUMBER = 'ZQX-UNIT-7731';
const CURRENT = {
  rent_amount: 2612,
  move_in_season: 'fall',
  move_in_year: 2023,
  move_in_given: 'season_and_year',
  is_current_tenant: 1,
  move_out_year_new: 'current',
  accepts_housing_vouchers: 'yes',
  unit_number: UNIT_NUMBER,
  unit_type: '2br',
  bedrooms: '2',
  bathrooms: '1',
};
const PAST = {
  rent_amount: 3100,
  move_in_season: 'spring',
  move_in_year: 2021,
  move_in_given: 'season_and_year',
  is_current_tenant: 0,
  move_out_year_new: '2024',
  accepts_housing_vouchers: 'no',
  unit_number: UNIT_NUMBER,
  unit_type: '2br',
  bedrooms: '2',
  bathrooms: '1',
};
const UNIT_LABEL = unitTypeLabel(resolveUnitType(CURRENT));
// Every building shows rent as a range: these are the two cards' labels and the unit group's.
const CURRENT_RENT = rentRangeLabel(CURRENT.rent_amount) as string;
const PAST_RENT = rentRangeLabel(PAST.rent_amount) as string;
const GROUP_RENT = rentRangeAcross([CURRENT.rent_amount, PAST.rent_amount]) as string;

/** One building of each size, each with a current and a past tenant, under one landlord and one manager. */
async function site(): Promise<TestD1Database> {
  const db = await publicSiteDb();
  await seedLandlord(db, { id: 'l-1', name: 'Hollowmere Realty LLC', slug: 'hollowmere' });
  await seedManager(db, { id: 'm-1', name: 'Fennimore Property Management', slug: 'fennimore' });
  await seedLandlord(db, { id: 'l-2', name: 'Lanternwick Holdings LLC', slug: 'lanternwick' });
  await seedManager(db, { id: 'm-2', name: 'Bristlecone Management', slug: 'bristlecone' });
  await seedBuilding(db, { id: 'small', address: '7 Wickery Ln', parcel: '0900000071', landlordId: 'l-1', managerId: 'm-1' });
  await seedBuilding(db, { id: 'large', address: '9 Wickery Ln', parcel: '0900000072', landlordId: 'l-2', managerId: 'm-2' });
  await seedParcelPrivacy(db, '0900000071', { ownerHidden: 0, smallBuilding: 1 });
  await seedParcelPrivacy(db, '0900000072', { ownerHidden: 0, smallBuilding: 0 });
  for (const b of ['small', 'large']) {
    await seedReview(db, { id: `r-${b}-current`, buildingId: b, ...CURRENT, created_at: 1_765_000_100 });
    await seedReview(db, { id: `r-${b}-past`, buildingId: b, ...PAST, created_at: 1_765_000_000 });
  }
  return db;
}

const SEASON = /\b(Spring|Summer|Fall|Winter)\b/;

function expectRentRanges(text: string, where: string): void {
  expect(text, where).not.toContain('2,612');
  expect(text, where).not.toContain('3,100');
  expect(text, where).toContain(CURRENT_RENT);
  expect(text, where).toContain(PAST_RENT);
}

function expectSmallDisplay(text: string, where: string): void {
  expectRentRanges(text, where);
  expect(text, where).not.toMatch(SEASON);
  expect(text, where).not.toContain('Current');
  expect(text, where).not.toContain('Past tenant');
  expect(text, where).not.toContain('Section 8');
  // Years only: the current tenant's open end is left off, the past tenant's range is kept.
  expect(text, where).toContain('2021 · 2024');
  expect(text, where).toMatch(/\b2023\b/);
  // Unit type, bedrooms and bathrooms stay.
  expect(text, where).toContain(UNIT_LABEL);
  expect(text, where).toContain('1 bath');
}

function expectLargeDisplay(text: string, where: string): void {
  expectRentRanges(text, where);
  expect(text, where).toContain('Fall 2023 · Current');
  expect(text, where).toContain('Spring 2021 · 2024');
  expect(text, where).toContain('Current tenant');
  expect(text, where).toContain('Section 8: Accepted');
  expect(text, where).toContain('Section 8: Not accepted');
  expect(text, where).toContain(UNIT_LABEL);
}

suite('review cards on a small building', () => {
  it('the building page shows bands, years and no tenant status or voucher answer', async () => {
    const page = await renderBuilding(await site(), 'small');
    const text = visibleText(page.html);
    expectSmallDisplay(text, '/building/small');
    // The unit-group rent runs from the lowest band's floor to the highest band's last amount.
    expect(text).toContain(`Rent ${GROUP_RENT}`);
  });

  it('the landlord and property manager pages show the same', async () => {
    const db = await site();
    expectSmallDisplay(visibleText((await renderLandlord(db, 'hollowmere')).html), '/landlord/hollowmere');
    expectSmallDisplay(visibleText((await renderManager(db, 'fennimore')).html), '/property-manager/fennimore');
  });

  it('a building with no parcel_privacy row, or no parcel, is small', async () => {
    const db = await site();
    await db.prepare("DELETE FROM parcel_privacy WHERE parcel_id = '0900000072'").run();
    expectSmallDisplay(visibleText((await renderBuilding(db, 'large')).html), 'unflagged parcel');
    await db.prepare("UPDATE buildings SET parcel_id = NULL WHERE id = 'large'").run();
    expectSmallDisplay(visibleText((await renderBuilding(db, 'large')).html), 'no parcel');
  });

  it('never leaves an empty voucher row behind', async () => {
    const page = await renderBuilding(await site(), 'small');
    expect(page.html).not.toMatch(/<div class="flex flex-wrap gap-2 mb-4">\s*<\/div>/);
  });
});

suite('review cards on a large building', () => {
  it('show dates, tenant status and voucher answers as before, and rent as ranges', async () => {
    const db = await site();
    const building = visibleText((await renderBuilding(db, 'large')).html);
    expectLargeDisplay(building, '/building/large');
    expect(building).toContain(`Rent ${GROUP_RENT}`);
    expectLargeDisplay(visibleText((await renderLandlord(db, 'lanternwick')).html), '/landlord/lanternwick');
    expectLargeDisplay(visibleText((await renderManager(db, 'bristlecone')).html), '/property-manager/bristlecone');
  });
});

suite('surfaces that never show review details', () => {
  // Search cards, map popups (built in the browser from the map JSON), autocomplete, page heads
  // and the sitemaps: none of them carries a rent, a season, a tenant status or a voucher answer.
  const FORBIDDEN_KEYS = /"(rent_amount|rent|move_in_season|move_in_year|move_out_year_new|is_current_tenant|accepts_housing_vouchers|unit_number)"/;

  it('public JSON carries none of the fields', async () => {
    const db = await site();
    for (const query of ['Wickery', '7 Wickery Ln']) {
      for (const response of await publicJson(db, query)) {
        expect(response.status, response.path).toBe(200);
        expect(response.body, response.path).not.toMatch(FORBIDDEN_KEYS);
        expect(response.body, response.path).not.toMatch(/2,?612|3,?100|2,?500|Section 8|Current tenant/);
      }
    }
  });

  it('search cards and every page head carry none of them', async () => {
    const db = await site();
    for (const type of ['buildings', 'landlords'] as const) {
      const text = visibleText((await renderSearch(db, 'Wickery', type)).html);
      expect(text).not.toMatch(/2,?612|3,?100|\$2,500|Section 8|Current tenant|Past tenant/);
      expect(text).not.toMatch(SEASON);
    }
    for (const page of [await renderBuilding(db, 'small'), await renderBuilding(db, 'large'), await renderLandlord(db, 'hollowmere'), await renderManager(db, 'fennimore')]) {
      const head = headOf(page.html);
      expect(head).not.toMatch(/2,?612|3,?100|\$2,500|Section 8|Current|Past tenant/);
      expect(head).not.toMatch(SEASON);
    }
  });

  it('no surface carries a unit number, on a small building or a large one', async () => {
    const db = await site();
    const bodies: Array<[string, string]> = [
      ['/building/small', (await renderBuilding(db, 'small')).html],
      ['/building/large', (await renderBuilding(db, 'large')).html],
      ['/landlord/hollowmere', (await renderLandlord(db, 'hollowmere')).html],
      ['/landlord/lanternwick', (await renderLandlord(db, 'lanternwick')).html],
      ['/property-manager/fennimore', (await renderManager(db, 'fennimore')).html],
      ['/property-manager/bristlecone', (await renderManager(db, 'bristlecone')).html],
      ['/search buildings', (await renderSearch(db, 'Wickery', 'buildings')).html],
      ['/search landlords', (await renderSearch(db, 'Hollowmere', 'landlords')).html],
      ...(await publicJson(db, 'Wickery')).map((r): [string, string] => [r.path, r.body]),
      ...(await allSitemaps(db)).map((r): [string, string] => [r.path, r.body]),
    ];
    for (const [where, body] of bodies) {
      expect(body, where).not.toContain(UNIT_NUMBER);
      expect(body.toUpperCase(), where).not.toContain('ZQX');
    }
  });
});
