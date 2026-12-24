// Sitemap data and rendering, design spec Section 6. Included: an allowlist of static
// pages; every Boston building with a parcel; any other building, and any landlord whose name
// reads as a business (businessWords.ts), with an approved review. Excluded by construction: auth, profile, admin, review forms, property
// managers (their pages carry the named-party threshold and are reachable from buildings).
//
// No date in these files comes from a review. A lastmod that moved when a review was approved
// would tell anyone watching the sitemap the day a tenant posted, so a building's lastmod
// reads only its own row, its record pulls and its `sitemap_lastmod_overrides` row, and a
// landlord entry carries only its override, if any. An override is one date for a whole batch
// of changed pages (the day a change shipped; migration 0045, scripts/sitemap-lastmod-sql.ts),
// never a review date.
import type { RecordsDb } from './records/types';
import { isBusinessName } from './businessWords';

// The council district pages: plain files under public/districts/, built by dashboard/council-preview
// and served as they are (no Astro page, so no canonical, og or JSON-LD head; smoke does not index-probe
// them). Pages serves public/districts/7/index.html at /districts/7/ without a redirect; /districts/7
// redirects there, so the sitemap names the trailing-slash form. The how-we-counted page is a single
// file, public/districts/how-we-counted.html, which Pages serves at /districts/how-we-counted; so are
// the five council-scope views (T16), in the picker page's order: trash and snow, the list scenario,
// ward map, complaint types, heat by month. The one-pager PDFs are not listed.
export const DISTRICT_SITEMAP_PATHS: readonly string[] = [
  '/districts/',
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `/districts/${n}/`),
  '/districts/how-we-counted',
  '/districts/trash-and-snow',
  '/districts/what-the-list-would-count',
  '/districts/ward-map',
  '/districts/complaint-types',
  '/districts/heat-by-month',
];
export const STATIC_SITEMAP_PATHS: readonly string[] = [
  '/', '/about', '/contact', ...DISTRICT_SITEMAP_PATHS, '/guidelines', '/map', '/methodology', '/privacy', '/search', '/terms',
];
export const SITEMAP_CHUNK = 10_000;

export interface BuildingSitemapEntry {
  slug: string;
  /** Unix seconds: the latest of updated_at, the last record pull and the override. Never a review date. */
  lastmod: number;
}

/** True for the error a read gets before migration 0045 created the overrides table. */
function missingOverrides(error: unknown): boolean {
  return error instanceof Error && /no such table:\s*sitemap_lastmod_overrides/i.test(error.message);
}

// Membership is a WHERE with an EXISTS, and the pull timestamp is a correlated subquery in the
// select list. The earlier shape pre-grouped `record_pulls` and `reviews` into derived tables
// and LEFT JOINed them, which scanned both tables in full on every chunk request and built a
// transient automatic index over each; the correlated form runs the MAX seek only for the
// rows actually emitted, because SQLite does not evaluate result-column subqueries for rows
// skipped by OFFSET. `idx_record_pulls_building (building_id, source_id, retrieved_at)` serves
// the pull seek; `idx_reviews_building_status (building_id, status)` serves the EXISTS.
const BUILDING_FROM = `
  FROM buildings b
  WHERE (b.city = 'Boston' AND b.parcel_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM reviews r WHERE r.building_id = b.id AND r.status = 'approved')`;

/**
 * How many `buildings-<n>.xml` chunks exist. Zero when nothing qualifies — the index lists
 * only the chunks it can actually serve, so a crawler is never handed a 404 for a URL the
 * index named.
 */
export async function buildingChunkCount(db: RecordsDb): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n ${BUILDING_FROM}`).first<{ n: number }>();
  return Math.ceil((row?.n ?? 0) / SITEMAP_CHUNK);
}

/** Chunk `n` (1-based) of the building URLs, ordered by id so chunk membership is stable between requests. */
export async function buildingSitemapEntries(db: RecordsDb, n: number): Promise<BuildingSitemapEntry[]> {
  try {
    return await readBuildingEntries(db, n, true);
  } catch (error) {
    // Before migration 0045 there is no overrides table: the old dates still serve.
    if (!missingOverrides(error)) throw error;
    return readBuildingEntries(db, n, false);
  }
}

async function readBuildingEntries(db: RecordsDb, n: number, withOverrides: boolean): Promise<BuildingSitemapEntry[]> {
  // Scalar two-argument MAX(), not the aggregate: the larger of the two timestamps. It returns
  // NULL if any argument is NULL, hence the COALESCE around the subquery, which is NULL for a
  // building with no pull; `buildings.updated_at` is NOT NULL and needs none. The pull seek is
  // deliberately not filtered to the deeper sources: the assessor pull's `retrieved_at` is the
  // "as of" date the records panel shows, so it is exactly the date a crawler should read as
  // this page's last modification. Review timestamps stay out (see the top of this file). The
  // override is a primary-key seek on (path_kind, entity_id), run only for emitted rows too.
  const override = withOverrides
    ? `,
                  COALESCE((SELECT o.changed_at FROM sitemap_lastmod_overrides o WHERE o.path_kind = 'building' AND o.entity_id = b.id), 0)`
    : '';
  const { results } = await db
    .prepare(
      `SELECT b.slug,
              MAX(b.updated_at,
                  COALESCE((SELECT MAX(retrieved_at) FROM record_pulls p WHERE p.building_id = b.id), 0)${override}) AS lastmod
       ${BUILDING_FROM} ORDER BY b.id LIMIT ? OFFSET ?`,
    )
    .bind(SITEMAP_CHUNK, (n - 1) * SITEMAP_CHUNK)
    .all<BuildingSitemapEntry>();
  return results;
}

/**
 * A landlord's slug, and a lastmod only from its `sitemap_lastmod_overrides` row. A landlord's
 * own timestamps are its reviews' dates and the profile's `created_at` / `updated_at`, and a
 * profile is usually created (or linked) while an admin moderates a review, so those track
 * review dates and are never used.
 */
export interface LandlordSitemapEntry {
  slug: string;
  /** Unix seconds from the override, or null when the landlord has none. */
  lastmod: number | null;
}

/**
 * Only landlords whose name reads as a business (`isBusinessName`): a page named for what may be
 * a private person is served noindex and stays out of the sitemap (privacy round 1). The name is
 * read to decide and never returned.
 */
export async function landlordSitemapEntries(db: RecordsDb): Promise<LandlordSitemapEntry[]> {
  let rows: Array<{ slug: string; name: string | null; lastmod: number | null }>;
  try {
    rows = await readLandlordRows(db, true);
  } catch (error) {
    if (!missingOverrides(error)) throw error;
    rows = await readLandlordRows(db, false);
  }
  return rows
    .filter((row) => isBusinessName(row.name))
    .map((row) => ({ slug: row.slug, lastmod: row.lastmod === null || row.lastmod === undefined ? null : Number(row.lastmod) }));
}

/** The landlords the sitemap considers: those with an approved review (the name test follows). */
export const LANDLORD_SITEMAP_FROM =
  "FROM landlords l WHERE EXISTS (SELECT 1 FROM buildings b JOIN reviews r ON r.building_id = b.id AND r.status = 'approved' WHERE b.landlord_id = l.id)";

async function readLandlordRows(db: RecordsDb, withOverrides: boolean) {
  const lastmod = withOverrides
    ? "(SELECT o.changed_at FROM sitemap_lastmod_overrides o WHERE o.path_kind = 'landlord' AND o.entity_id = l.id)"
    : 'NULL';
  const { results } = await db
    .prepare(
      `SELECT l.slug, l.name, ${lastmod} AS lastmod ${LANDLORD_SITEMAP_FROM} ORDER BY l.id`,
    )
    .all<{ slug: string; name: string | null; lastmod: number | null }>();
  return results;
}

export function toLastmod(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10);
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export interface UrlEntry {
  loc: string;
  lastmod: number | null;
}

export function renderUrlSet(entries: readonly UrlEntry[]): string {
  const body = entries.map((e) => `  <url><loc>${escapeXml(e.loc)}</loc>${e.lastmod ? `<lastmod>${toLastmod(e.lastmod)}</lastmod>` : ''}</url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function renderSitemapIndex(siteUrl: string, files: readonly string[]): string {
  const body = files.map((f) => `  <sitemap><loc>${escapeXml(`${siteUrl}/sitemaps/${f}`)}</loc></sitemap>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
}

export const SITEMAP_HEADERS = { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' };

// A degraded answer is still a 200, so without a shorter TTL a five-second D1 blip would pin a
// truncated index (or a landlord-less static file) in caches for the full hour.
export const SITEMAP_DEGRADED_HEADERS = { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=60' };

export function siteUrlFrom(env: { SITE_URL?: string } | undefined): string {
  return (env?.SITE_URL || 'https://ratemyplace.org').replace(/\/+$/, '');
}
