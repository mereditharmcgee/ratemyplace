// Which sitemap pages privacy round 1 changed, so their lastmod can move (piece 7). The answer
// becomes rows of `sitemap_lastmod_overrides` (migration 0045), one batch date for all of them;
// `buildings.updated_at` is never bumped for this (it means an admin edited the row).
//
// Every test here is the site's own: a building's owner of record name is hidden when
// `ownerNameHidden` says so for `ownerPrivacyFacts` (which carries the name-level spillover and
// the spelling variants); a building on a flagged parcel, and one with a records panel but no
// owner row to test, are bumped too (over-bumping only costs a crawl); a building's review display changed when it has an approved review
// and `smallBuildingFlags` calls it small, and a landlord page changed (its profile fields went)
// when it is one the sitemap lists. scripts/sitemap-lastmod-sql.ts runs this against a local
// copy of the production rows and writes the SQL; nothing here writes to a database.
import { isBusinessName } from './businessWords';
import { ownerNameHidden, ownerPrivacyFacts } from './records/ownerPrivacy';
import { toCanonicalParcel } from './records/identity';
import { ownerKey } from './records/ownerOfRecord';
import type { RecordsDb } from './records/types';
import { smallBuildingFlags } from './reviewPrivacy';
import { LANDLORD_SITEMAP_FROM } from './sitemap';

/** Why a page changed. Stored in `sitemap_lastmod_overrides.reason`, joined by commas. */
export const CHANGE_REASONS = {
  /** A building whose owner of record name the panel now hides. */
  ownerNameHidden: 'owner_name_hidden',
  /** A building on a parcel the export flags (owner_hidden = 1), owner row or not. */
  flaggedParcel: 'flagged_parcel',
  /**
   * A building with a records panel (an assessment record) but no owner row: its name cannot be
   * tested here, and a person's name there is hidden unless the parcel is cleared, so it is bumped.
   */
  recordsWithoutOwnerRow: 'records_without_owner_row',
  /** A small building with an approved review: its review cards now show less. */
  smallBuildingReviews: 'small_building_reviews',
  /** A building named on the command line (its reviews were pulled). */
  explicit: 'explicit',
  /** A landlord page the sitemap lists: its profile fields were dropped. */
  landlordProfile: 'landlord_profile',
} as const;
export type ChangeReason = (typeof CHANGE_REASONS)[keyof typeof CHANGE_REASONS];

export interface ChangedPages {
  /** Building id to its reasons, in CHANGE_REASONS order. */
  buildings: Map<string, ChangeReason[]>;
  /** Landlord id to its reasons. */
  landlords: Map<string, ChangeReason[]>;
  /** Explicit slugs that match no building (the caller should refuse to write). */
  unknownSlugs: number;
}

const D1_BIND_BATCH = 90;

function add(map: Map<string, ChangeReason[]>, id: string, reason: ChangeReason): void {
  const reasons = map.get(id) ?? [];
  if (!reasons.includes(reason)) reasons.push(reason);
  map.set(id, reasons);
}

/** The building ids whose owner of record name is hidden, by the site's own decision. */
export async function buildingsWithHiddenOwner(db: RecordsDb): Promise<string[]> {
  const { results } = await db
    .prepare(
      'SELECT bo.building_id, bo.owner, COALESCE(bo.parcel_id, b.parcel_id) AS parcel_id ' +
        'FROM building_owners bo LEFT JOIN buildings b ON b.id = bo.building_id ORDER BY bo.building_id',
    )
    .all<{ building_id: string; owner: string; parcel_id: string | null }>();
  // Facts depend only on the key and the parcel, and one owner holds many buildings.
  const decided = new Map<string, boolean>();
  const out: string[] = [];
  for (const row of results) {
    const key = ownerKey(row.owner);
    if (key === null) continue;
    const memo = `${key}\u0000${toCanonicalParcel(row.parcel_id) ?? ''}`;
    let hidden = decided.get(memo);
    if (hidden === undefined) {
      hidden = ownerNameHidden(row.owner, await ownerPrivacyFacts(db, row.owner, row.parcel_id));
      decided.set(memo, hidden);
    }
    if (hidden) out.push(row.building_id);
  }
  return out;
}

/** The building ids whose parcel (in the canonical form `parcel_privacy` keys on) is flagged. */
export async function buildingsOnFlaggedParcels(db: RecordsDb): Promise<string[]> {
  const { results: flagged } = await db
    .prepare('SELECT parcel_id FROM parcel_privacy WHERE owner_hidden = 1')
    .all<{ parcel_id: string }>();
  const parcels = new Set(flagged.map((r) => r.parcel_id));
  if (parcels.size === 0) return [];
  const { results } = await db
    .prepare('SELECT id, parcel_id FROM buildings WHERE parcel_id IS NOT NULL ORDER BY id')
    .all<{ id: string; parcel_id: string }>();
  return results.filter((r) => parcels.has(toCanonicalParcel(r.parcel_id) ?? '')).map((r) => r.id);
}

/** The building ids with an assessment record (so a records panel) and no `building_owners` row. */
export async function buildingsWithRecordsButNoOwnerRow(db: RecordsDb): Promise<string[]> {
  const { results } = await db
    .prepare(
      "SELECT DISTINCT r.building_id FROM building_records r WHERE r.kind = 'assessment' " +
        'AND NOT EXISTS (SELECT 1 FROM building_owners bo WHERE bo.building_id = r.building_id) ORDER BY r.building_id',
    )
    .all<{ building_id: string }>();
  return results.map((r) => r.building_id);
}

/** The building ids with an approved review that `smallBuildingFlags` calls small. */
export async function smallReviewedBuildings(db: RecordsDb): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT DISTINCT building_id FROM reviews WHERE status = 'approved' ORDER BY building_id")
    .all<{ building_id: string }>();
  const flags = await smallBuildingFlags(db, results.map((r) => r.building_id));
  return [...flags].filter(([, small]) => small).map(([id]) => id);
}

/** Every page round 1 changed: hidden owner names, small reviewed buildings, explicit slugs, listed landlords. */
export async function selectChangedPages(db: RecordsDb, options: { explicitSlugs?: readonly string[] } = {}): Promise<ChangedPages> {
  const buildings = new Map<string, ChangeReason[]>();
  const landlords = new Map<string, ChangeReason[]>();
  for (const id of await buildingsWithHiddenOwner(db)) add(buildings, id, CHANGE_REASONS.ownerNameHidden);
  for (const id of await buildingsOnFlaggedParcels(db)) add(buildings, id, CHANGE_REASONS.flaggedParcel);
  for (const id of await buildingsWithRecordsButNoOwnerRow(db)) add(buildings, id, CHANGE_REASONS.recordsWithoutOwnerRow);
  for (const id of await smallReviewedBuildings(db)) add(buildings, id, CHANGE_REASONS.smallBuildingReviews);

  const slugs = [...new Set((options.explicitSlugs ?? []).map((s) => s.trim()).filter(Boolean))];
  const found = new Set<string>();
  for (let start = 0; start < slugs.length; start += D1_BIND_BATCH) {
    const batch = slugs.slice(start, start + D1_BIND_BATCH);
    const { results } = await db
      .prepare(`SELECT id, slug FROM buildings WHERE slug IN (${batch.map(() => '?').join(', ')})`)
      .bind(...batch)
      .all<{ id: string; slug: string }>();
    for (const row of results) {
      found.add(row.slug);
      add(buildings, row.id, CHANGE_REASONS.explicit);
    }
  }

  const { results: landlordRows } = await db
    .prepare(`SELECT l.id, l.name ${LANDLORD_SITEMAP_FROM} ORDER BY l.id`)
    .all<{ id: string; name: string | null }>();
  for (const row of landlordRows) {
    if (isBusinessName(row.name)) add(landlords, row.id, CHANGE_REASONS.landlordProfile);
  }
  return { buildings, landlords, unknownSlugs: slugs.length - found.size };
}

/** How many pages carry each reason, and in all. Counts only: never a name, slug or id. */
export function changeCounts(pages: ChangedPages): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const reason of Object.values(CHANGE_REASONS)) counts[reason] = 0;
  for (const reasons of [...pages.buildings.values(), ...pages.landlords.values()]) {
    for (const reason of reasons) counts[reason] += 1;
  }
  counts.buildings = pages.buildings.size;
  counts.landlords = pages.landlords.size;
  return counts;
}

/** YYYY-MM-DD, read as midnight UTC (the sitemap prints the UTC date), as unix seconds. */
export function changedAtSeconds(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('--changed-at must be YYYY-MM-DD');
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date) throw new Error('--changed-at is not a real date');
  return ms / 1000;
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

const ROWS_PER_INSERT = 200;

/**
 * The SQL that records the changed pages: `INSERT OR REPLACE` into `sitemap_lastmod_overrides`,
 * every row with the one `changedAt` (unix seconds). It holds ids and reason codes only.
 */
export function lastmodOverridesSql(pages: ChangedPages, changedAt: number): string {
  if (!Number.isInteger(changedAt) || changedAt <= 0) throw new Error('changedAt must be positive unix seconds');
  const rows: string[] = [];
  for (const [kind, map] of [['building', pages.buildings], ['landlord', pages.landlords]] as const) {
    for (const [id, reasons] of [...map].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      rows.push(`(${sqlString(kind)}, ${sqlString(id)}, ${changedAt}, ${sqlString(reasons.join(','))})`);
    }
  }
  const lines = [
    '-- sitemap_lastmod_overrides rows for privacy round 1 (piece 7), from scripts/sitemap-lastmod-sql.ts.',
    `-- ${pages.buildings.size} building pages and ${pages.landlords.size} landlord pages, all at ${new Date(changedAt * 1000).toISOString().slice(0, 10)}.`,
    '-- Apply after migration 0045 with `wrangler d1 execute ratemyplace-db --remote --file <this file>`.',
  ];
  for (let start = 0; start < rows.length; start += ROWS_PER_INSERT) {
    lines.push(
      `INSERT OR REPLACE INTO sitemap_lastmod_overrides (path_kind, entity_id, changed_at, reason) VALUES\n  ${rows.slice(start, start + ROWS_PER_INSERT).join(',\n  ')};`,
    );
  }
  return `${lines.join('\n')}\n`;
}
