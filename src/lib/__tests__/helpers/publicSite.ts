// Every public surface of the main site, rendered or called against one database built from
// every migration (`schemaDb`). The privacy round's tests (owner names, landlord profiles,
// small-building review fields, unit numbers) seed fictional rows here and then read every
// surface a reader or a crawler can reach, so a new leak on any one of them fails a test.
// Fictional names, addresses and parcels only.
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import reactRenderer from '@astrojs/react/server.js';
import type { APIContext } from 'astro';
import BuildingPage from '../../../pages/building/[slug].astro';
import LandlordPage from '../../../pages/landlord/[slug].astro';
import PropertyManagerPage from '../../../pages/property-manager/[slug].astro';
import SearchPage from '../../../pages/search.astro';
import OwnerOfRecordPage from '../../../pages/owner-of-record.astro';
import NotFoundPage from '../../../pages/404.astro';
import { GET as sitemapIndexGet } from '../../../pages/sitemap.xml';
import { GET as staticSitemapGet } from '../../../pages/sitemaps/static.xml';
import { GET as buildingChunkGet } from '../../../pages/sitemaps/buildings-[n].xml';
import { GET as searchResultsGet } from '../../../pages/api/search/results';
import { GET as autocompleteGet } from '../../../pages/api/search/autocomplete';
import { GET as mapGet } from '../../../pages/api/buildings/map';
import { pullBuildingRecords } from '../../records/pull';
import type { BuildingRowForIdentity } from '../../records/identity';
import { FY2026_RESOURCE_ID } from '../../records/sources/boston/assessor';
import { schemaDb } from './migratedDb';
import { fixtureFetch } from './records/fixtureFetch';
import type { TestD1Database } from './sqliteD1';

export const ORIGIN = 'https://ratemyplace.org';
const ADMIN_ID = 'admin-public-site';
const AUTHOR_PREFIX = 'author-';

export async function publicSiteDb(): Promise<TestD1Database> {
  const db = schemaDb();
  await addPublicSiteAdmin(db);
  return db;
}

/** The admin every seeded pull is triggered by. `publicSiteDb` adds it; a database built elsewhere (`realD1.ts`) needs it too. */
export async function addPublicSiteAdmin(db: TestD1Database): Promise<void> {
  await db.prepare('INSERT INTO users (id, email, is_admin) VALUES (?, ?, 1)').bind(ADMIN_ID, 'admin@example.com').run();
}

export interface BuildingSeed {
  id: string;
  /** The page slug. Defaults to the id. */
  slug?: string;
  address: string;
  parcel?: string | null;
  landlordId?: string | null;
  managerId?: string | null;
  /** The assessor's owner of record. When given, the building is pulled with an FY2026 assessor row naming it. */
  owner?: string;
  /** Assessor land use for the pulled row. */
  landUse?: string;
  landUseDescription?: string;
  /** Mailing address fields on the pulled row. */
  mailStreet?: string;
  unitCount?: number | null;
}

/** A Boston building with coordinates (so the map lists it once it has a review), optionally pulled. */
export async function seedBuilding(db: TestD1Database, seed: BuildingSeed): Promise<void> {
  await db
    .prepare(
      `INSERT INTO buildings (id, address, slug, neighborhood, city, state, zip_code, parcel_id, latitude, longitude,
                              landlord_id, property_manager_id, unit_count)
       VALUES (?, ?, ?, 'Allston', 'Boston', 'MA', '02134', ?, 42.35, -71.13, ?, ?, ?)`,
    )
    .bind(seed.id, seed.address, seed.slug ?? seed.id, seed.parcel ?? null, seed.landlordId ?? null, seed.managerId ?? null, seed.unitCount ?? null)
    .run();
  if (seed.owner === undefined || !seed.parcel) return;
  const building = await db
    .prepare('SELECT id, address, city, state, zip_code, parcel_id, sam_id FROM buildings WHERE id = ?')
    .bind(seed.id)
    .first<BuildingRowForIdentity>();
  await pullBuildingRecords(db, building!, {
    triggeredBy: ADMIN_ID,
    fetchImpl: fixtureFetch([
      {
        resourceId: FY2026_RESOURCE_ID,
        records: [
          {
            PID: seed.parcel,
            OWNER: seed.owner,
            LU: seed.landUse ?? 'R3',
            LU_DESC: seed.landUseDescription ?? 'THREE-FAM DWELLING',
            MAIL_ADDRESSEE: null,
            MAIL_STREET_ADDRESS: seed.mailStreet ?? null,
            MAIL_CITY: seed.mailStreet ? 'BOSTON' : null,
            MAIL_STATE: seed.mailStreet ? 'MA' : null,
            MAIL_ZIP_CODE: seed.mailStreet ? '02134' : null,
          },
        ],
      },
    ]),
  });
}

/** One `parcel_privacy` row, as the loader writes it from the dashboard export. */
export async function seedParcelPrivacy(
  db: TestD1Database,
  parcel: string,
  flags: { ownerHidden: 0 | 1; smallBuilding: 0 | 1; ownerKey?: string | null },
): Promise<void> {
  await db
    .prepare('INSERT OR REPLACE INTO parcel_privacy (parcel_id, owner_hidden, small_building, owner_key, snapshot) VALUES (?, ?, ?, ?, ?)')
    .bind(parcel, flags.ownerHidden, flags.smallBuilding, flags.ownerKey ?? null, '2026-12-08')
    .run();
}

export async function seedLandlord(
  db: TestD1Database,
  row: { id: string; name: string; slug?: string; description?: string | null; website?: string | null; phone?: string | null; email?: string | null; ownerEntity?: string | null },
): Promise<void> {
  await db
    .prepare('INSERT INTO landlords (id, name, slug, description, website, phone, email, owner_entity) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(row.id, row.name, row.slug ?? row.id, row.description ?? null, row.website ?? null, row.phone ?? null, row.email ?? null, row.ownerEntity ?? null)
    .run();
}

export async function seedManager(
  db: TestD1Database,
  row: { id: string; name: string; slug?: string; companyName?: string | null; description?: string | null; website?: string | null; phone?: string | null; email?: string | null },
): Promise<void> {
  await db
    .prepare('INSERT INTO property_managers (id, name, slug, company_name, description, website, phone, email) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(row.id, row.name, row.slug ?? row.id, row.companyName ?? null, row.description ?? null, row.website ?? null, row.phone ?? null, row.email ?? null)
    .run();
}

/** Review columns a test may set. Anything left out takes the default below. */
export type ReviewSeed = { id: string; buildingId: string } & Record<string, string | number | null>;

const REVIEW_DEFAULTS: Record<string, string | number | null> = {
  status: 'approved',
  unit_type: '2br',
  bedrooms: '2',
  bathrooms: '1',
  move_in_season: 'fall',
  move_in_year: 2023,
  move_in_given: 'season_and_year',
  move_out_year_new: null,
  is_current_tenant: 0,
  rent_amount: null,
  accepts_housing_vouchers: null,
  overall_score: 4,
  unit_structural: 4,
  landlord_maintenance: 4,
  review_title: 'A fictional review',
  review_text: 'Fictional text about a fictional building.',
  created_at: 1_765_000_000,
};

export async function seedReview(db: TestD1Database, seed: ReviewSeed): Promise<void> {
  const userId = `${AUTHOR_PREFIX}${seed.id}`;
  await db.prepare('INSERT OR IGNORE INTO users (id, email) VALUES (?, ?)').bind(userId, `${userId}@example.com`).run();
  const row: Record<string, string | number | null> = { ...REVIEW_DEFAULTS, ...seed, user_id: userId };
  delete row.buildingId;
  row.building_id = seed.buildingId;
  const columns = Object.keys(row);
  await db
    .prepare(`INSERT INTO reviews (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
    .bind(...columns.map((c) => row[c]))
    .run();
}

function locals(db: TestD1Database): App.Locals {
  return { user: null, session: null, runtime: { env: { DB: db, SITE_URL: ORIGIN } } } as unknown as App.Locals;
}

async function container(): Promise<AstroContainer> {
  const c = await AstroContainer.create();
  c.addServerRenderer({ renderer: reactRenderer });
  c.addClientRenderer({ name: '@astrojs/react', entrypoint: '@astrojs/react/client.js' });
  // The owner of record page rewrites to /404 for a refused name; give the container that route.
  c.insertPageRoute('/404', NotFoundPage);
  return c;
}

export interface RenderedPage {
  status: number;
  headers: Headers;
  html: string;
}

async function renderPage(db: TestD1Database, page: Parameters<AstroContainer['renderToResponse']>[0], path: string, params: Record<string, string> = {}): Promise<RenderedPage> {
  const response = await (await container()).renderToResponse(page, {
    request: new Request(`${ORIGIN}${path}`),
    params,
    locals: locals(db),
  });
  return { status: response.status, headers: response.headers, html: await response.text() };
}

export const renderBuilding = (db: TestD1Database, slug: string) => renderPage(db, BuildingPage, `/building/${slug}`, { slug });
export const renderLandlord = (db: TestD1Database, slug: string) => renderPage(db, LandlordPage, `/landlord/${slug}`, { slug });
export const renderManager = (db: TestD1Database, slug: string) => renderPage(db, PropertyManagerPage, `/property-manager/${slug}`, { slug });
export const renderSearch = (db: TestD1Database, query: string, type: 'buildings' | 'landlords') =>
  renderPage(db, SearchPage, `/search?q=${encodeURIComponent(query)}&type=${type}`);
export const renderOwnerList = (db: TestD1Database, name: string) =>
  renderPage(db, OwnerOfRecordPage, `/owner-of-record?name=${encodeURIComponent(name)}`);

function apiContext(db: TestD1Database, path: string, params: Record<string, string> = {}): APIContext {
  const url = `${ORIGIN}${path}`;
  return {
    request: new Request(url, { headers: { 'X-Forwarded-For': '127.0.0.1' } }),
    url: new URL(url),
    params,
    locals: locals(db),
  } as unknown as APIContext;
}

export interface FetchedText {
  path: string;
  status: number;
  body: string;
}

async function call(get: (context: APIContext) => Promise<Response>, db: TestD1Database, path: string, params: Record<string, string> = {}): Promise<FetchedText> {
  const response = await get(apiContext(db, path, params));
  return { path, status: response.status, body: await response.text() };
}

/** Every sitemap file the index lists, the index included. */
export async function allSitemaps(db: TestD1Database): Promise<FetchedText[]> {
  const index = await call(sitemapIndexGet, db, '/sitemap.xml');
  const out = [index, await call(staticSitemapGet, db, '/sitemaps/static.xml')];
  for (const match of index.body.matchAll(/\/sitemaps\/buildings-(\d+)\.xml/g)) {
    out.push(await call(buildingChunkGet, db, `/sitemaps/buildings-${match[1]}.xml`, { n: match[1] }));
  }
  return out;
}

/** The public JSON a browser can ask for: search results (both kinds), autocomplete, the map. */
export async function publicJson(db: TestD1Database, query: string): Promise<FetchedText[]> {
  const q = encodeURIComponent(query);
  return [
    await call(searchResultsGet, db, `/api/search/results?q=${q}&type=buildings`),
    await call(searchResultsGet, db, `/api/search/results?q=${q}&type=landlords`),
    await call(searchResultsGet, db, '/api/search/results?type=buildings'),
    await call(searchResultsGet, db, '/api/search/results?type=landlords'),
    await call(autocompleteGet, db, `/api/search/autocomplete?q=${q}`),
    await call(mapGet, db, '/api/buildings/map'),
  ];
}

/** The page's `<head>`, for title, meta, Open Graph and JSON-LD checks. */
export function headOf(html: string): string {
  return html.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? '';
}

/** The page's visible text, comments and scripts dropped and whitespace collapsed. */
export function visibleText(html: string): string {
  const root = document.createElement('div');
  root.innerHTML = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
  return (root.textContent ?? '').replace(/\s+/g, ' ').trim();
}
