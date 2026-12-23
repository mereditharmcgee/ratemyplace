// Landlord and property manager pages (privacy round 1, piece 2): no stored profile field is
// rendered, and a name with no business word is noindex and out of every sitemap. Fictional
// names, phone numbers and addresses only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADDED_BUSINESS_WORDS, BUSINESS_WORDS, REQUIRED_BUSINESS_WORDS, isBusinessName, nameWords } from '../businessWords';
import { allSitemaps, headOf, publicSiteDb, renderLandlord, renderManager, seedBuilding, seedLandlord, seedManager, seedReview } from './helpers/publicSite';
import { sqliteAvailable, type TestD1Database } from './helpers/sqliteD1';

const suite = sqliteAvailable ? describe : describe.skip;

describe('isBusinessName', () => {
  it('holds every word the brief requires', () => {
    for (const word of ['LLC', 'Inc', 'Corp', 'Co', 'LP', 'LLP', 'Trust', 'Management', 'Realty', 'Properties', 'Property', 'Group', 'Partners', 'Apartments', 'Associates', 'Holdings', 'Company']) {
      expect(BUSINESS_WORDS.has(word.toUpperCase()), word).toBe(true);
    }
    expect(REQUIRED_BUSINESS_WORDS).toHaveLength(17);
    for (const word of ['BUILDERS', 'HOUSING', 'DEVELOPMENT', 'RENTALS', 'ESTATES', 'LTD', 'PC']) expect(ADDED_BUSINESS_WORDS).toContain(word);
  });

  it.each([
    ['Hollowmere LLC', true],
    ['Hollowmere L.L.C.', true],
    ['hollowmere llc', true],
    ['Hollowmere, Inc.', true],
    ['Hollowmere Inc', true],
    ['Quillfeather & Co.', true],
    ['Quillfeather Co', true],
    ['Bristlecone Family Trust', true],
    ['Fennimore Property Management', true],
    ['Fennimore Realty Group', true],
    ['Lanternwick Apartments', true],
    ['Lanternwick Builders', true],
    ['Lanternwick Ltd.', true],
    ['Margo Quillfeather', false],
    ['Margo Quillfeather Jr.', false],
    ["Margo O'Coastal", false],
    ['Coastal Margo', false],
    ['Incognito Partridge', false],
    ['Trusty Lane', false],
    ['Margo the Landlord', false],
    // Initials are a person's, not an entity abbreviation, however they are written.
    ['L P Smith', false],
    ['L. P. Smith', false],
    ['L.P. Smith', false],
    ['LP Smith', false],
    ['C O Jones', false],
    ['C. O. Jones', false],
    ['P C Nguyen', false],
    ['P.C. Nguyen', false],
    ['PC Nguyen', false],
    ['L L C Smith', false],
    ['Margo L. P. Quillfeather', false],
    ['Margo C. Quillfeather', false],
    // A first name Co is a person; Co after a name is a business.
    ['Co Quillfeather', false],
    ['Co. Quillfeather', false],
    ['Quillfeather & Co', true],
    ['Quillfeather Co.', true],
    // Entity abbreviations at the end of the name, written as one word.
    ['Quillfeather L.P.', true],
    ['Quillfeather L.P', true],
    ['Quillfeather LP', true],
    ['Nguyen P.C.', true],
    ['Nguyen PC', true],
    ['Hollowmere L.L.P.', true],
    ['Hollowmere L.L.C.,', true],
    ['Hollowmere P.L.L.C.', true],
    ['Hollowmere, LLC', true],
    ['Hollowmere Realty, P.C.', true],
    // Surname first with spaced initials is a person, with or without periods.
    ['SMITH L P', false],
    ['Smith P C', false],
    ['Nguyen P. C.', false],
    ['Quillfeather L L C', false],
    ['Hollowmere L. L. L. P.', false],
    // So is a comma name whose given names read like an abbreviation.
    ['Nguyen, P. C.', false],
    ['Nguyen, P.C.', false],
    ['Nguyen, PC', false],
    ['Smith, L.P.', false],
    ['Quillfeather, Co', false],
    // A trailing run that spells nothing is still initials.
    ['Hollowmere J. Q.', false],
    ['', false],
  ])('%s -> %s', (name, business) => {
    expect(isBusinessName(name)).toBe(business);
  });

  it('is null-safe', () => {
    expect(isBusinessName(null)).toBe(false);
    expect(isBusinessName(undefined)).toBe(false);
  });

  it('splits on punctuation and joins dotted letters only into a final entity abbreviation written as one word', () => {
    expect(nameWords('Hollowmere, L.L.C.')).toEqual(['HOLLOWMERE', 'LLC']);
    expect(nameWords('A B C Holdings')).toEqual(['A', 'B', 'C', 'HOLDINGS']);
    expect(nameWords('L. P. Smith')).toEqual(['L', 'P', 'SMITH']);
    expect(nameWords('Smith L L C')).toEqual(['SMITH', 'L', 'L', 'C']);
    expect(nameWords('Smith L. L. C.')).toEqual(['SMITH', 'L', 'L', 'C']);
    expect(nameWords('Smith L.L.C')).toEqual(['SMITH', 'LLC']);
    expect(nameWords('L.L.C. Smith')).toEqual(['L', 'L', 'C', 'SMITH']);
    expect(nameWords('Smith J.Q.')).toEqual(['SMITH', 'J', 'Q']);
    expect(nameWords('Smith J. Q.')).toEqual(['SMITH', 'J', 'Q']);
    expect(nameWords("O'Coastal Ventures")).toEqual(['OCOASTAL', 'VENTURES']);
  });
});

// Distinctive fictional values, so a test can tell exactly which field leaked.
const PROFILE = {
  description: 'Zephyrine profile blurb about the owner',
  website: 'https://zephyrine-profile.example',
  phone: '(617) 555-0142',
  email: 'zephyrine.profile@example.com',
};
const PHONE_PATTERN = /\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b/;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

async function profiles(): Promise<TestD1Database> {
  const db = await publicSiteDb();
  await seedLandlord(db, { id: 'l-biz', name: 'Hollowmere Realty LLC', slug: 'hollowmere-realty', ...PROFILE, ownerEntity: 'ZEPHYRINE HOLDINGS LLC' });
  await seedLandlord(db, { id: 'l-person', name: 'Margo Quillfeather', slug: 'margo-quillfeather', ...PROFILE });
  await seedManager(db, { id: 'm-biz', name: 'Fennimore Property Management', slug: 'fennimore-pm', companyName: 'Zephyrine Company Name Co', ...PROFILE });
  await seedManager(db, { id: 'm-person', name: 'Tobias Wickery', slug: 'tobias-wickery', companyName: 'Zephyrine Company Name Co', ...PROFILE });
  await seedBuilding(db, { id: 'b-1', address: '3 Fennimore Ct', landlordId: 'l-biz', managerId: 'm-biz' });
  await seedBuilding(db, { id: 'b-2', address: '5 Fennimore Ct', landlordId: 'l-person', managerId: 'm-person' });
  await seedReview(db, { id: 'r-1', buildingId: 'b-1' });
  await seedReview(db, { id: 'r-2', buildingId: 'b-2' });
  return db;
}

/** Every address the page carries, the site's own and example.com fixtures for reviewers excluded. */
function emailsIn(html: string): string[] {
  return (html.match(EMAIL_PATTERN) ?? []).filter((e) => !/@ratemyplace\.org$/i.test(e) && !/^author-/.test(e));
}

suite('landlord and property manager pages', () => {
  const pages = [
    ['landlord, business name', (db: TestD1Database) => renderLandlord(db, 'hollowmere-realty'), false],
    ['landlord, person name', (db: TestD1Database) => renderLandlord(db, 'margo-quillfeather'), true],
    ['property manager, business name', (db: TestD1Database) => renderManager(db, 'fennimore-pm'), false],
    ['property manager, person name', (db: TestD1Database) => renderManager(db, 'tobias-wickery'), true],
  ] as const;

  it.each(pages)('%s renders no profile field: no phone, email, website, description or company name', async (_label, render) => {
    const page = await render(await profiles());
    expect(page.status).toBe(200);
    expect(page.html).not.toMatch(PHONE_PATTERN);
    expect(emailsIn(page.html)).toEqual([]);
    expect(page.html).not.toContain('mailto:');
    expect(page.html).not.toMatch(/zephyrine/i);
    expect(page.html).not.toContain('555-0142');
  });

  it.each(pages)('%s is noindex exactly when the name has no business word', async (_label, render, noindex) => {
    const page = await render(await profiles());
    const head = headOf(page.html);
    if (noindex) {
      expect(page.headers.get('X-Robots-Tag')).toBe('noindex');
      expect(head).toMatch(/<meta name="robots" content="noindex, follow"/);
      expect(head).not.toContain('rel="canonical"');
      expect(head).not.toContain('application/ld+json');
    } else {
      expect(page.headers.get('X-Robots-Tag')).toBeNull();
      expect(head).not.toContain('name="robots"');
      expect(head).toContain('rel="canonical"');
    }
  });

  it('lists only the business-named landlord in the sitemaps, and no property manager', async () => {
    const sitemaps = (await allSitemaps(await profiles())).map((f) => f.body).join('\n');
    expect(sitemaps).toContain('/landlord/hollowmere-realty');
    expect(sitemaps).not.toContain('/landlord/margo-quillfeather');
    expect(sitemaps).not.toContain('/property-manager/');
  });

  it('keeps the stored fields for admin editing', async () => {
    const db = await profiles();
    const row = await db.prepare('SELECT description, website, phone, email FROM landlords WHERE id = ?').bind('l-person').first();
    expect(row).toEqual(PROFILE);
  });
});

describe('the profile field audit query', () => {
  const sql = readFileSync(join(process.cwd(), 'scripts', 'sql', 'landlord-profile-fields.sql'), 'utf8');

  it('is read-only', () => {
    const statements = sql.replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) expect(statement).toMatch(/^(SELECT|WITH)\b/i);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE)\b/i);
  });

  (sqliteAvailable ? it : it.skip)('returns slugs and field names, never a field value', async () => {
    const db = await profiles();
    await seedLandlord(db, { id: 'l-empty', name: 'Blank Holdings', slug: 'blank-holdings', description: '  ', phone: '' });
    const { results } = await db.prepare(sql.replace(/;\s*$/, '')).all<Record<string, string>>();
    expect(results).toEqual([
      { kind: 'landlord', slug: 'hollowmere-realty', filled: 'description,website,phone,email' },
      { kind: 'landlord', slug: 'margo-quillfeather', filled: 'description,website,phone,email' },
      { kind: 'property_manager', slug: 'fennimore-pm', filled: 'company_name,description,website,phone,email' },
      { kind: 'property_manager', slug: 'tobias-wickery', filled: 'company_name,description,website,phone,email' },
    ]);
    expect(JSON.stringify(results)).not.toMatch(/zephyrine|555|@/i);
  });
});
