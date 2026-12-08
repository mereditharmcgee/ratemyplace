import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { APIContext } from 'astro';
import { sqliteAvailable, type TestD1Database } from './helpers/sqliteD1';
import { createRecordsTestDb, insertBuilding } from './helpers/recordsDb';
import {
  SITEMAP_CHUNK,
  STATIC_SITEMAP_PATHS,
  buildingChunkCount,
  buildingSitemapEntries,
  landlordSitemapEntries,
  renderSitemapIndex,
  renderUrlSet,
  toLastmod,
} from '../sitemap';
import { GET as indexGet } from '../../pages/sitemap.xml';
import { GET as staticGet } from '../../pages/sitemaps/static.xml';
import { GET as buildingsGet } from '../../pages/sitemaps/buildings-[n].xml';
import { GET as robotsGet } from '../../pages/robots.txt';

const suite = sqliteAvailable ? describe : describe.skip;
const SITE = 'https://ratemyplace.org';

async function review(db: TestD1Database, buildingId: string, createdAt: number, status = 'approved'): Promise<void> {
  await db
    .prepare('INSERT INTO reviews (id, building_id, status, created_at) VALUES (?, ?, ?, ?)')
    .bind(`${buildingId}-${createdAt}`, buildingId, status, createdAt)
    .run();
}

/**
 * `insertPull` cannot set `retrieved_at` (it takes the column default), and the lastmod rule
 * is entirely about which timestamp is newest, so this suite writes its own pull rows.
 */
async function pull(db: TestD1Database, buildingId: string, retrievedAt: number): Promise<void> {
  await db
    .prepare(
      "INSERT INTO record_pulls (id, building_id, jurisdiction, source_id, source_label, query, status, row_count, error_message, triggered_by, correction_id, trigger_reason, retrieved_at) VALUES (?, ?, 'boston', 's', 'l', 'q', 'ok', 0, NULL, NULL, NULL, 'seed', ?)",
    )
    .bind(`${buildingId}-${retrievedAt}`, buildingId, retrievedAt)
    .run();
}

suite('sitemap', () => {
  it('includes Boston parcels and reviewed buildings elsewhere, excludes the rest', async () => {
    const db = createRecordsTestDb();
    await insertBuilding(db, { id: 'a', slug: 'a', parcel_id: '1' });
    await insertBuilding(db, { id: 'b', slug: 'b', parcel_id: null });
    await insertBuilding(db, { id: 'c', slug: 'c', city: 'New Haven', parcel_id: null });
    await insertBuilding(db, { id: 'd', slug: 'd', city: 'New Haven', parcel_id: null });
    await review(db, 'c', 1_700_000_000);
    await review(db, 'd', 1_700_000_000, 'pending');
    const slugs = (await buildingSitemapEntries(db, 1)).map((e) => e.slug);
    expect(slugs).toEqual(['a', 'c']);
  });

  it('lastmod is the later of updated_at and the last pull, never a review date', async () => {
    // A sitemap date that tracks reviews tells anyone watching it when a tenant posted, so a
    // newer approved review (or a pending one) must not move it.
    const db = createRecordsTestDb();
    await insertBuilding(db, { id: 'a', slug: 'a', parcel_id: '1' });
    await db.prepare("UPDATE buildings SET updated_at = 1600000000 WHERE id = 'a'").run();
    await pull(db, 'a', 1_650_000_000);
    await review(db, 'a', 1_700_000_000);
    await review(db, 'a', 1_800_000_000, 'pending');
    const [entry] = await buildingSitemapEntries(db, 1);
    expect(entry.lastmod).toBe(1_650_000_000);
  });

  it('a reviewed building with no pull keeps updated_at as its lastmod', async () => {
    const db = createRecordsTestDb();
    await insertBuilding(db, { id: 'c', slug: 'c', city: 'New Haven', parcel_id: null });
    await db.prepare("UPDATE buildings SET updated_at = 1600000000 WHERE id = 'c'").run();
    await review(db, 'c', 1_700_000_000);
    const [entry] = await buildingSitemapEntries(db, 1);
    expect(entry).toEqual({ slug: 'c', lastmod: 1_600_000_000 });
  });

  it('lastmod is the last pull when the pull is newer than updated_at', async () => {
    const db = createRecordsTestDb();
    await insertBuilding(db, { id: 'a', slug: 'a', parcel_id: '1' });
    await db.prepare("UPDATE buildings SET updated_at = 1600000000 WHERE id = 'a'").run();
    await review(db, 'a', 1_650_000_000);
    await pull(db, 'a', 1_700_000_000);
    const [entry] = await buildingSitemapEntries(db, 1);
    expect(entry.lastmod).toBe(1_700_000_000);
  });

  it('falls back to updated_at when a building has no pull and no approved review', async () => {
    const db = createRecordsTestDb();
    await insertBuilding(db, { id: 'a', slug: 'a', parcel_id: '1' });
    await db.prepare("UPDATE buildings SET updated_at = 1600000000 WHERE id = 'a'").run();
    const [entry] = await buildingSitemapEntries(db, 1);
    expect(entry.lastmod).toBe(1_600_000_000);
  });

  it('chunks by SITEMAP_CHUNK in a stable order', async () => {
    const db = createRecordsTestDb();
    for (let i = 0; i < 5; i += 1) await insertBuilding(db, { id: `b${i}`, slug: `b${i}`, parcel_id: String(i) });
    expect(SITEMAP_CHUNK).toBe(10_000);
    expect(await buildingChunkCount(db)).toBe(1);
    expect((await buildingSitemapEntries(db, 2)).length).toBe(0);
  });

  it('advertises no building chunk when nothing qualifies', async () => {
    // The index only lists chunks that exist, so a crawler is never handed a 404 for a URL
    // the index named. This is why the count is not floored at 1.
    const db = createRecordsTestDb();
    await insertBuilding(db, { id: 'b', slug: 'b', parcel_id: null });
    expect(await buildingChunkCount(db)).toBe(0);
  });

  it('lists landlords with an approved review only, once each and with no date', async () => {
    // No lastmod: the only landlord timestamps are review dates and the profile's own
    // created/updated time, which is usually set while an admin moderates a review.
    const db = createRecordsTestDb();
    await db.prepare("INSERT INTO landlords (id, name, slug) VALUES ('l1', 'A Realty', 'a'), ('l2', 'B Realty', 'b'), ('l3', 'C Realty', 'c')").run();
    await insertBuilding(db, { id: 'x', slug: 'x' });
    await insertBuilding(db, { id: 'y', slug: 'y', parcel_id: '2' });
    await insertBuilding(db, { id: 'z', slug: 'z', parcel_id: '3' });
    await db.prepare("UPDATE buildings SET landlord_id = 'l1' WHERE id IN ('x', 'y')").run();
    await db.prepare("UPDATE buildings SET landlord_id = 'l3' WHERE id = 'z'").run();
    await review(db, 'x', 1_650_000_000);
    await review(db, 'x', 1_700_000_000);
    await review(db, 'y', 1_710_000_000);
    await review(db, 'z', 1_720_000_000, 'pending');
    expect(await landlordSitemapEntries(db)).toEqual([{ slug: 'a', lastmod: null }]);
  });

  it('leaves out a reviewed landlord whose name carries no business word', async () => {
    // Privacy round 1: such a page may name a private person, so it is noindex and unlisted.
    const db = createRecordsTestDb();
    await db
      .prepare("INSERT INTO landlords (id, name, slug) VALUES ('l1', 'Quillfeather Properties', 'qp'), ('l2', 'Margo Quillfeather', 'mq'), ('l3', 'Hollowmere L.L.C.', 'hm')")
      .run();
    for (const [id, landlord] of [['x', 'l1'], ['y', 'l2'], ['z', 'l3']]) {
      await insertBuilding(db, { id, slug: id, parcel_id: id });
      await db.prepare('UPDATE buildings SET landlord_id = ? WHERE id = ?').bind(landlord, id).run();
      await review(db, id, 1_700_000_000);
    }
    expect(await landlordSitemapEntries(db)).toEqual([{ slug: 'qp', lastmod: null }, { slug: 'hm', lastmod: null }]);
  });

  it('renders valid XML with escaped locations and ISO dates', () => {
    expect(toLastmod(1_700_000_000)).toBe('2023-11-14');
    const index = renderSitemapIndex(SITE, ['static.xml', 'buildings-1.xml']);
    expect(index).toContain('<sitemapindex');
    expect(index).toContain(`<loc>${SITE}/sitemaps/buildings-1.xml</loc>`);
    const urlset = renderUrlSet([
      { loc: `${SITE}/building/a&b`, lastmod: 1_700_000_000 },
      { loc: `${SITE}/about`, lastmod: null },
    ]);
    expect(urlset).toContain('<loc>https://ratemyplace.org/building/a&amp;b</loc>');
    expect(urlset).toContain('<lastmod>2023-11-14</lastmod>');
    expect(urlset).not.toContain('<lastmod></lastmod>');
  });

  it('allowlists only public static pages', () => {
    expect(STATIC_SITEMAP_PATHS).toEqual([
      '/', '/about', '/contact',
      '/districts/', '/districts/1/', '/districts/2/', '/districts/3/', '/districts/4/', '/districts/5/', '/districts/6/',
      '/districts/7/', '/districts/8/', '/districts/9/', '/districts/how-we-counted',
      '/districts/trash-and-snow', '/districts/what-the-list-would-count', '/districts/ward-map',
      '/districts/complaint-types', '/districts/heat-by-month',
      '/guidelines', '/map', '/methodology', '/privacy', '/search', '/terms',
    ]);
    for (const path of STATIC_SITEMAP_PATHS) expect(path).not.toMatch(/admin|auth|profile|review|api/);
  });
});

/** Migration 0045, which createRecordsTestDb does not apply (so its other tests are the fallback). */
function withOverrides(db: TestD1Database): TestD1Database {
  db.exec(readFileSync(join(process.cwd(), 'migrations', '0045_sitemap_lastmod_overrides.sql'), 'utf8'));
  return db;
}

async function override(db: TestD1Database, kind: 'building' | 'landlord', id: string, changedAt: number): Promise<void> {
  await db
    .prepare("INSERT OR REPLACE INTO sitemap_lastmod_overrides (path_kind, entity_id, changed_at, reason) VALUES (?, ?, ?, 'explicit')")
    .bind(kind, id, changedAt)
    .run();
}

suite('sitemap lastmod overrides (migration 0045)', () => {
  it('a newer override is the lastmod; an older one changes nothing', async () => {
    const db = withOverrides(createRecordsTestDb());
    for (const id of ['a', 'b', 'c']) await insertBuilding(db, { id, slug: id, parcel_id: id });
    await db.prepare('UPDATE buildings SET updated_at = 1600000000').run();
    await pull(db, 'b', 1_700_000_000);
    await override(db, 'building', 'a', 1_750_000_000);
    await override(db, 'building', 'b', 1_650_000_000);
    expect(await buildingSitemapEntries(db, 1)).toEqual([
      { slug: 'a', lastmod: 1_750_000_000 },
      { slug: 'b', lastmod: 1_700_000_000 },
      { slug: 'c', lastmod: 1_600_000_000 },
    ]);
  });

  it('falls back to the old dates when the table does not exist', async () => {
    const db = createRecordsTestDb();
    const table = await db.prepare("SELECT name FROM sqlite_master WHERE name = 'sitemap_lastmod_overrides'").first();
    expect(table).toBeNull();
    await insertBuilding(db, { id: 'a', slug: 'a', parcel_id: '1' });
    await db.prepare("UPDATE buildings SET updated_at = 1600000000 WHERE id = 'a'").run();
    expect(await buildingSitemapEntries(db, 1)).toEqual([{ slug: 'a', lastmod: 1_600_000_000 }]);
    await db.prepare("INSERT INTO landlords (id, name, slug) VALUES ('l1', 'Acme Realty', 'acme-realty')").run();
    await db.prepare("UPDATE buildings SET landlord_id = 'l1' WHERE id = 'a'").run();
    await review(db, 'a', 1_700_000_000);
    expect(await landlordSitemapEntries(db)).toEqual([{ slug: 'acme-realty', lastmod: null }]);
  });

  it('gives a listed landlord its override date, in the static file too, and never a person-named one', async () => {
    const db = withOverrides(createRecordsTestDb());
    await db.prepare("INSERT INTO landlords (id, name, slug) VALUES ('l1', 'Acme Realty', 'acme-realty'), ('l2', 'Margo Quillfeather', 'mq'), ('l3', 'Talloway Holdings', 'th')").run();
    for (const [id, landlord] of [['x', 'l1'], ['y', 'l2'], ['z', 'l3']]) {
      await insertBuilding(db, { id, slug: id, parcel_id: id });
      await db.prepare('UPDATE buildings SET landlord_id = ? WHERE id = ?').bind(landlord, id).run();
      await review(db, id, 1_700_000_000);
    }
    await override(db, 'landlord', 'l1', 1_750_000_000);
    await override(db, 'landlord', 'l2', 1_750_000_000);
    expect(await landlordSitemapEntries(db)).toEqual([
      { slug: 'acme-realty', lastmod: 1_750_000_000 },
      { slug: 'th', lastmod: null },
    ]);
    const body = await (await staticGet(createContext(db, '/sitemaps/static.xml'))).text();
    expect(body).toContain(`<url><loc>${SITE}/landlord/acme-realty</loc><lastmod>${toLastmod(1_750_000_000)}</lastmod></url>`);
    expect(body).toContain(`<url><loc>${SITE}/landlord/th</loc></url>`);
    expect(body).not.toContain('/landlord/mq');
  });
});

function createContext(db: unknown, url: string, params: Record<string, string> = {}): APIContext {
  return {
    request: new Request(`${SITE}${url}`),
    params,
    url: new URL(`${SITE}${url}`),
    locals: { user: null, runtime: { env: { DB: db, SITE_URL: SITE } } },
  } as unknown as APIContext;
}

suite('sitemap routes', () => {
  async function seeded(): Promise<TestD1Database> {
    const db = createRecordsTestDb();
    await db.prepare("INSERT INTO landlords (id, name, slug) VALUES ('l1', 'Acme Realty', 'acme-realty')").run();
    await insertBuilding(db, { id: 'a', slug: 'a', parcel_id: '1' });
    await db.prepare("UPDATE buildings SET landlord_id = 'l1' WHERE id = 'a'").run();
    await review(db, 'a', 1_700_000_000);
    return db;
  }

  it('serves an index naming the static file and each building chunk', async () => {
    const res = await indexGet(createContext(await seeded(), '/sitemap.xml'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/xml; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600');
    const body = await res.text();
    expect(body).toContain(`<loc>${SITE}/sitemaps/static.xml</loc>`);
    expect(body).toContain(`<loc>${SITE}/sitemaps/buildings-1.xml</loc>`);
    expect(body).not.toContain('buildings-2.xml');
  });

  it('serves the static file with the allowlisted pages and reviewed landlords', async () => {
    const res = await staticGet(createContext(await seeded(), '/sitemaps/static.xml'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/xml; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600');
    const body = await res.text();
    expect(body).toContain(`<loc>${SITE}/about</loc>`);
    expect(body).toContain(`<loc>${SITE}/</loc>`);
    expect(body).toContain(`<url><loc>${SITE}/landlord/acme-realty</loc></url>`);
  });

  it('serves a building chunk, 404s past the end, and 404s a non-chunk parameter', async () => {
    const db = await seeded();
    const one = await buildingsGet(createContext(db, '/sitemaps/buildings-1.xml', { n: '1' }));
    expect(one.status).toBe(200);
    expect(one.headers.get('Cache-Control')).toBe('public, max-age=3600');
    const body = await one.text();
    expect(body).toContain(`<loc>${SITE}/building/a</loc>`);
    // `updated_at` defaults to now, so the date is whatever today is — assert the shape.
    expect(body).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);

    const pastEnd = await buildingsGet(createContext(db, '/sitemaps/buildings-2.xml', { n: '2' }));
    expect(pastEnd.status).toBe(404);
    // Cacheable: reaching this 404 costs a sitemap query, so a bot must not be able to
    // repeat an in-range empty chunk as an uncacheable full scan.
    expect(pastEnd.headers.get('Cache-Control')).toBe('public, max-age=86400');
    expect((await buildingsGet(createContext(db, '/sitemaps/buildings-0.xml', { n: '0' }))).status).toBe(404);
    expect((await buildingsGet(createContext(db, '/sitemaps/buildings-x.xml', { n: 'x' }))).status).toBe(404);
  });

  it('404s a chunk number past the bound without touching D1', async () => {
    // A plain 404, not a 503: an out-of-range n must not reach the query at all. The huge
    // value used to overflow the OFFSET bind and surface as a 503 with a log line.
    const db = await seeded();
    expect((await buildingsGet(createContext(db, '/sitemaps/buildings-10000.xml', { n: '10000' }))).status).toBe(404);
    const huge = await buildingsGet(createContext(db, '/sitemaps/buildings-99999999999999999999.xml', { n: '99999999999999999999' }));
    expect(huge.status).toBe(404);
  });

  it('serves robots.txt naming the index and disallowing the private trees', async () => {
    const res = robotsGet(createContext(null, '/robots.txt'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    const text = await res.text();
    expect(text).toContain(`Sitemap: ${SITE}/sitemap.xml`);
    // Prefixes without a trailing slash, so each line covers the bare path as well as the
    // tree beneath it. Matching whole lines, not substrings, is what proves the slash is gone.
    for (const prefix of ['/admin', '/api', '/auth', '/profile', '/review', '/dispute', '/email-verified', '/bug-report']) {
      expect(text.split('\n')).toContain(`Disallow: ${prefix}`);
    }
    expect(text).toContain('Allow: /');
  });

  it('serves a disallow-all robots.txt on a non-canonical host', async () => {
    // Preview deploys answer on *.ratemyplace-64y.pages.dev with the same content as
    // production. A permissive robots.txt there invites a crawler to index the preview copy
    // of every page, which is duplicate content competing with the real domain.
    const preview = 'https://abc123.ratemyplace-64y.pages.dev';
    const res = robotsGet({
      request: new Request(`${preview}/robots.txt`),
      params: {},
      url: new URL(`${preview}/robots.txt`),
      locals: { user: null, runtime: { env: { DB: null, SITE_URL: SITE } } },
    } as unknown as APIContext);

    expect(res.status).toBe(200);
    // Same headers as the canonical answer — only the body changes.
    expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=86400');
    const text = await res.text();
    expect(text).toBe('User-agent: *\nDisallow: /\n');
    expect(text).not.toContain('Sitemap:');
    expect(text).not.toContain('Allow: /');
  });

  it('still serves the canonical body when SITE_URL carries no scheme', async () => {
    // `siteUrlFrom` returns SITE_URL as configured, so a value saved without a scheme used
    // to make `new URL(site)` throw — a 500 on the first file a crawler asks for. The host
    // comparison falls back to the scheme-less spelling instead, and this host is the
    // canonical one, so the permissive file with the sitemap line is what gets served.
    const bare = 'ratemyplace.org';
    const res = robotsGet({
      request: new Request(`https://${bare}/robots.txt`),
      params: {},
      url: new URL(`https://${bare}/robots.txt`),
      locals: { user: null, runtime: { env: { DB: null, SITE_URL: bare } } },
    } as unknown as APIContext);

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Allow: /');
    expect(text).toContain(`Sitemap: ${bare}/sitemap.xml`);
  });

  it('degrades to the static file rather than a 500 when D1 is unavailable', async () => {
    // A binding that throws on use, not a missing one: the same shape as D1 refusing a
    // query mid-request, which is the failure the index has to survive.
    const broken = {
      prepare(): never {
        throw new Error('D1 unavailable');
      },
    };
    const locs = (xml: string): string[] => Array.from(xml.matchAll(/<loc>([^<]*)<\/loc>/g), (match) => match[1]);

    const index = await indexGet(createContext(broken, '/sitemap.xml'));
    expect(index.status).toBe(200);
    // A minute, not an hour: a brief blip must not pin the truncated index in caches.
    expect(index.headers.get('Cache-Control')).toBe('public, max-age=60');
    // Exactly the static file: the degraded index names no building chunk. This is the shape
    // the release smoke (SEO-07) reports as "Sitemap degraded: static only".
    const indexBody = await index.text();
    expect(locs(indexBody)).toEqual([`${SITE}/sitemaps/static.xml`]);
    expect(indexBody).not.toMatch(/buildings-\d+\.xml/);

    const statics = await staticGet(createContext(null, '/sitemaps/static.xml'));
    expect(statics.status).toBe(200);
    expect(statics.headers.get('Cache-Control')).toBe('public, max-age=60');
    // Exactly the allowlisted pages, in order: no landlord, no building.
    const staticsBody = await statics.text();
    expect(locs(staticsBody)).toEqual(STATIC_SITEMAP_PATHS.map((path) => `${SITE}${path}`));
    expect(staticsBody).not.toContain('/landlord/');
    expect(staticsBody).not.toContain('/building/');

    const chunk = await buildingsGet(createContext(null, '/sitemaps/buildings-1.xml', { n: '1' }));
    expect(chunk.status).toBe(503);
    expect(chunk.headers.get('Retry-After')).toBe('300');
    expect(chunk.headers.get('Cache-Control')).toBe(null);
  });
});
