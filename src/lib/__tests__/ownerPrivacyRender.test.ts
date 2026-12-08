// The owner-occupant rule on every main-site surface (privacy round 1, piece 1). Keyed on the
// flag in `parcel_privacy`, never on a particular name: each fixture owner is fictional, and the
// same owner is shown or hidden only by what the flag says.
import { describe, expect, it } from 'vitest';
import {
  INDIVIDUAL_OWNER_LABEL,
  OWNER_SHOWN_HAVING_SQL,
  UNREADABLE_OWNER_FACTS,
  ownerNameHidden,
  ownerPrivacyFacts,
} from '../records/ownerPrivacy';
import { loadOwnerList, ownerOfRecordDisplay, searchOwnerNames } from '../records/ownerList';
import { ownerKey } from '../records/ownerOfRecord';
import {
  allSitemaps,
  headOf,
  publicJson,
  publicSiteDb,
  renderBuilding,
  renderOwnerList,
  renderSearch,
  seedBuilding,
  seedParcelPrivacy,
  seedReview,
  visibleText,
} from './helpers/publicSite';
import { sqliteAvailable, type TestD1Database } from './helpers/sqliteD1';

const suite = sqliteAvailable ? describe : describe.skip;
const NOW = new Date('2026-12-08T12:00:00Z');

// Fictional owners. PERSON is an individual (the site's classifier reads no business word);
// FAMILY is a family trust whose mailing address the panel would otherwise print; COMPANY is a business.
const PERSON = 'QUILLFEATHER MARGO';
const FAMILY = 'BRISTLECONE FAMILY TR';
const COMPANY = 'LANTERNWICK HOLDINGS LLC';

describe('ownerNameHidden, the one decision', () => {
  it.each([
    ['a flagged parcel hides a person', PERSON, { hiddenParcels: 1, unknownParcels: 0 }, true],
    ['a flagged parcel hides a business name too: the export decides', COMPANY, { hiddenParcels: 1, unknownParcels: 0 }, true],
    ['parcels the export clears show a person', PERSON, { hiddenParcels: 0, unknownParcels: 0 }, false],
    ['a parcel the export does not cover hides a person', PERSON, { hiddenParcels: 0, unknownParcels: 1 }, true],
    ['a parcel the export does not cover shows a business', COMPANY, { hiddenParcels: 0, unknownParcels: 1 }, false],
    ['a family trust is a person to the fallback', FAMILY, { hiddenParcels: 0, unknownParcels: 1 }, true],
    ['a blank name has nothing to hide', '  ', { hiddenParcels: 1, unknownParcels: 1 }, false],
  ])('%s', (_label, owner, facts, hidden) => {
    expect(ownerNameHidden(owner, facts)).toBe(hidden);
  });

  it('treats unreadable facts as the fallback', () => {
    expect(ownerNameHidden(PERSON, UNREADABLE_OWNER_FACTS)).toBe(true);
    expect(ownerNameHidden(COMPANY, UNREADABLE_OWNER_FACTS)).toBe(false);
  });

  it('keeps the SQL spelling free of anything but counts and the stored entity flag', () => {
    expect(OWNER_SHOWN_HAVING_SQL).toBe(
      'COUNT(CASE WHEN p.owner_hidden = 1 THEN 1 END) = 0 AND NOT (COUNT(CASE WHEN p.parcel_id IS NULL THEN 1 END) > 0 AND MAX(bo.is_entity) = 0)',
    );
  });
});

/** Two buildings under one owner (so the person rule would list them), plus a business with two. */
async function portfolio(ownerFlag: { first: 0 | 1 | null; second: 0 | 1 | null }): Promise<TestD1Database> {
  const db = await publicSiteDb();
  await seedBuilding(db, { id: 'b-home', address: '3 Fennimore Ct', parcel: '0900000001', owner: PERSON });
  await seedBuilding(db, { id: 'b-rental', address: '5 Fennimore Ct', parcel: '0900000002', owner: PERSON });
  await seedBuilding(db, { id: 'b-co-1', address: '7 Fennimore Ct', parcel: '0900000003', owner: COMPANY });
  await seedBuilding(db, { id: 'b-co-2', address: '9 Fennimore Ct', parcel: '0900000004', owner: COMPANY });
  if (ownerFlag.first !== null) await seedParcelPrivacy(db, '0900000001', { ownerHidden: ownerFlag.first, smallBuilding: 1 });
  if (ownerFlag.second !== null) await seedParcelPrivacy(db, '0900000002', { ownerHidden: ownerFlag.second, smallBuilding: 1 });
  await seedParcelPrivacy(db, '0900000003', { ownerHidden: 0, smallBuilding: 0 });
  await seedParcelPrivacy(db, '0900000004', { ownerHidden: 0, smallBuilding: 0 });
  // One approved review on each, so every surface that lists reviewed buildings lists them.
  for (const id of ['b-home', 'b-rental', 'b-co-1', 'b-co-2']) await seedReview(db, { id: `r-${id}`, buildingId: id });
  return db;
}

function ownerCell(html: string): Element {
  const root = document.createElement('div');
  root.innerHTML = html;
  const term = Array.from(root.querySelectorAll('dt')).find((dt) => dt.textContent?.trim() === 'Owner of record');
  if (!term?.nextElementSibling) throw new Error('no owner of record cell');
  return term.nextElementSibling;
}

/** Every place the name could be spelled: as recorded, as keyed, and the way search links encode it. */
function spellings(owner: string): string[] {
  const key = ownerKey(owner)!;
  return [owner, key, encodeURIComponent(key), new URLSearchParams({ name: key }).toString().slice('name='.length)];
}

function expectAbsent(text: string, owner: string, where: string): void {
  for (const spelling of spellings(owner)) {
    expect(text.toUpperCase().includes(spelling.toUpperCase()), `${where} carries the flagged name`).toBe(false);
  }
}

suite('a flagged owner on the records panel', () => {
  it('prints the label with no link and no mailing address, and the name is nowhere on the building page', async () => {
    const db = await publicSiteDb();
    await seedBuilding(db, { id: 'b-1', address: '11 Wickery Ln', parcel: '0900000011', owner: FAMILY, mailStreet: '2 Hollowmere Rd' });
    await seedReview(db, { id: 'r-1', buildingId: 'b-1' });

    // Shown first: the export says this parcel's owner is not hidden.
    await seedParcelPrivacy(db, '0900000011', { ownerHidden: 0, smallBuilding: 1 });
    let page = await renderBuilding(db, 'b-1');
    expect(ownerCell(page.html).textContent).toContain(FAMILY);
    expect(page.html).toContain('Tax mailing address');

    // Then flagged: the label, nothing else.
    await seedParcelPrivacy(db, '0900000011', { ownerHidden: 1, smallBuilding: 1 });
    page = await renderBuilding(db, 'b-1');
    const cell = ownerCell(page.html);
    expect(cell.textContent).toContain(INDIVIDUAL_OWNER_LABEL);
    expect(cell.querySelector('a')).toBeNull();
    expect(page.html).not.toContain('Tax mailing address');
    expect(page.html).not.toContain('HOLLOWMERE');
    expectAbsent(page.html, FAMILY, 'the building page');
    expectAbsent(headOf(page.html), FAMILY, 'the head (title, meta, Open Graph, JSON-LD)');
  });

  it('hides the name on every building of a flagged owner, not only the flagged parcel', async () => {
    const db = await portfolio({ first: 1, second: 0 });
    for (const slug of ['b-home', 'b-rental']) {
      const page = await renderBuilding(db, slug);
      expect(visibleText(page.html)).toContain(INDIVIDUAL_OWNER_LABEL);
      expectAbsent(page.html, PERSON, `/building/${slug}`);
    }
    // The business next door is unaffected and still links to its list.
    const company = ownerCell((await renderBuilding(db, 'b-co-1')).html);
    expect(company.querySelector('a')?.getAttribute('href')).toBe('/owner-of-record?name=LANTERNWICK+HOLDINGS+LLC');
  });

  it('shows and links the same owner when the export clears every parcel', async () => {
    const db = await portfolio({ first: 0, second: 0 });
    const cell = ownerCell((await renderBuilding(db, 'b-home')).html);
    expect(cell.textContent).toContain(PERSON);
    expect(cell.querySelector('a')?.getAttribute('href')).toBe('/owner-of-record?name=QUILLFEATHER+MARGO');
  });

  it('falls back to the site classifier for a parcel the export does not cover', async () => {
    const db = await portfolio({ first: null, second: 0 });
    expect(await ownerOfRecordDisplay(db, 'b-rental', { owner: PERSON, condominium: false, parcelId: '0900000002' })).toEqual({ hidden: true, href: null });
    const company = await publicSiteDb();
    await seedBuilding(company, { id: 'b-co', address: '7 Fennimore Ct', parcel: '0900000003', owner: COMPANY });
    expect(await ownerOfRecordDisplay(company, 'b-co', { owner: COMPANY, condominium: false, parcelId: '0900000003' })).toEqual({ hidden: false, href: null });
    expect(ownerCell((await renderBuilding(company, 'b-co')).html).textContent).toContain(COMPANY);
  });

  it('hides a person, and shows a business, when parcel_privacy does not exist yet', async () => {
    const db = await portfolio({ first: 0, second: 0 });
    db.exec('DROP TABLE parcel_privacy');
    // Three unknowns: the key's flag read, the key's parcels and the building's own parcel.
    expect(await ownerPrivacyFacts(db, PERSON, '0900000001')).toEqual({ hiddenParcels: 0, unknownParcels: 3, flaggedKey: false });
    expect(visibleText((await renderBuilding(db, 'b-home')).html)).toContain(INDIVIDUAL_OWNER_LABEL);
    expectAbsent((await renderBuilding(db, 'b-home')).html, PERSON, 'the building page before 0040');
    expect(ownerCell((await renderBuilding(db, 'b-co-1')).html).textContent).toContain(COMPANY);
  });
});

suite('a flagged owner on the owner of record list', () => {
  it('has no list: 404, noindex meta and an X-Robots-Tag header', async () => {
    const db = await portfolio({ first: 1, second: 0 });
    expect(await loadOwnerList(db, PERSON, 1, NOW)).toEqual({ found: false });
    const page = await renderOwnerList(db, PERSON);
    expect(page.status).toBe(404);
    expect(page.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(page.html).toMatch(/<meta name="robots" content="noindex, follow"/);
    expectAbsent(page.html, PERSON, 'the 404 for the owner list');
  });

  it('still lists the owner by name when every parcel is cleared, with the header too', async () => {
    const db = await portfolio({ first: 0, second: 0 });
    const page = await renderOwnerList(db, PERSON);
    expect(page.status).toBe(200);
    expect(page.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(visibleText(page.html)).toContain(PERSON);
  });

  it('answers 404 with the header for a name refused by the person rule as well', async () => {
    const db = await publicSiteDb();
    await seedBuilding(db, { id: 'b-1', address: '1 Fennimore Ct', parcel: '0900000021', owner: PERSON });
    await seedParcelPrivacy(db, '0900000021', { ownerHidden: 0, smallBuilding: 1 });
    const page = await renderOwnerList(db, PERSON);
    expect(page.status).toBe(404);
    expect(page.headers.get('X-Robots-Tag')).toBe('noindex');
  });
});

suite('a flagged owner in landlord search', () => {
  it('is neither listed nor counted', async () => {
    const db = await portfolio({ first: 1, second: 0 });
    expect(await searchOwnerNames(db, 'quillfeather')).toEqual({ matches: [], total: 0 });
    expect(await searchOwnerNames(db, 'fennimore')).toEqual({ matches: [], total: 0 });
    const page = await renderSearch(db, 'Quillfeather', 'landlords');
    expectAbsent(page.html, PERSON, 'the landlord search page');
    expect(page.html).not.toContain('/owner-of-record');
    // The business is found and counted on its own.
    expect(await searchOwnerNames(db, 'lanternwick')).toEqual({
      matches: [{ key: COMPANY, owner: COMPANY, buildings: 2 }],
      total: 1,
    });
  });

  it('finds the owner once the export clears every parcel', async () => {
    const db = await portfolio({ first: 0, second: 0 });
    expect((await searchOwnerNames(db, 'quillfeather')).matches.map((m) => m.key)).toEqual([PERSON]);
  });
});

suite('a flagged owner everywhere else a reader or crawler can reach', () => {
  it('never appears in the search pages, any public JSON or any sitemap', async () => {
    const db = await portfolio({ first: 1, second: 0 });
    for (const type of ['buildings', 'landlords'] as const) {
      for (const query of ['Quillfeather', 'Fennimore']) {
        const page = await renderSearch(db, query, type);
        expect(page.status).toBe(200);
        expectAbsent(page.html, PERSON, `/search?q=${query}&type=${type}`);
      }
    }
    for (const query of ['Quillfeather', 'Fennimore']) {
      for (const response of await publicJson(db, query)) {
        expect(response.status, response.path).toBe(200);
        expectAbsent(response.body, PERSON, response.path);
      }
    }
    const sitemaps = await allSitemaps(db);
    expect(sitemaps.length).toBeGreaterThanOrEqual(3);
    for (const file of sitemaps) {
      expect(file.status, file.path).toBe(200);
      expectAbsent(file.body, PERSON, file.path);
      expect(file.body, file.path).not.toContain('/owner-of-record');
    }
    // The buildings themselves stay in the sitemap: only the name is withheld.
    expect(sitemaps.map((f) => f.body).join('\n')).toContain('/building/b-home');
  });

  it('never puts any owner of record name in public JSON or a sitemap, flagged or not', async () => {
    // The map, search and autocomplete endpoints read no assessor name at all; this pins that.
    const db = await portfolio({ first: 0, second: 0 });
    for (const response of [...(await publicJson(db, 'Fennimore')), ...(await publicJson(db, 'Lanternwick')), ...(await allSitemaps(db))]) {
      expectAbsent(response.body, PERSON, response.path);
      expectAbsent(response.body, COMPANY, response.path);
    }
  });
});
