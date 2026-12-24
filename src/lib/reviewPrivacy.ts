// How reviews on a small building are displayed (privacy round 1, piece 3). In a building with
// a handful of units, a move-in season, "Current tenant" or a voucher answer can point to one
// household, so those cards show less. Rent and size are ranges on every building, small or not
// (reviewDisplay.ts), so they are not part of this rule. Display only: nothing stored changes and
// scoring never reads any of this.
//
// "Small" is one decision, `isSmallBuilding`: the building's parcel has small_building = 1 in
// parcel_privacy (migration 0040, the data dashboard's own unit rule), or there is no
// parcel_privacy row for it, or the building has no parcel at all. Only a parcel the export
// marks small_building = 0 displays reviews as before. Every read failure counts as small.
import { logError } from './logger';
import { toCanonicalParcel } from './records/identity';
import type { RecordsDb } from './records/types';

/** The facts the decision reads: the building's parcel and its parcel_privacy flag, if any. */
export interface SmallBuildingFacts {
  parcelId: string | null | undefined;
  /** `parcel_privacy.small_building` for that parcel; null or undefined when there is no row. */
  smallBuildingFlag: number | null | undefined;
}

/** The one decision. Anything other than an explicit 0 on a known parcel is small. */
export function isSmallBuilding(facts: SmallBuildingFacts): boolean {
  if (!facts.parcelId) return true;
  return facts.smallBuildingFlag !== 0;
}

const ID_PLACEHOLDERS = (count: number) => Array.from({ length: count }, () => '?').join(', ');

/** D1 binds at most 100 parameters per statement. */
const ID_BATCH = 90;

/**
 * `isSmallBuilding` for each building id. The parcel is read off `buildings` and put in the
 * canonical 10-digit form (`toCanonicalParcel`), the form parcel_privacy is keyed on, so a
 * parcel stored without its leading zero still finds its row; a parcel that is not a Boston
 * parcel id has no row and is small. An id the read never returned, or every id when a read
 * fails (parcel_privacy missing before 0040, a D1 error), is small.
 */
export async function smallBuildingFlags(db: RecordsDb, buildingIds: readonly string[]): Promise<Map<string, boolean>> {
  const ids = [...new Set(buildingIds)];
  const out = new Map<string, boolean>(ids.map((id) => [id, true]));
  if (ids.length === 0) return out;
  try {
    const parcelOf = new Map<string, string>();
    for (let start = 0; start < ids.length; start += ID_BATCH) {
      const batch = ids.slice(start, start + ID_BATCH);
      const { results } = await db
        .prepare(`SELECT id, parcel_id FROM buildings WHERE id IN (${ID_PLACEHOLDERS(batch.length)})`)
        .bind(...batch)
        .all<{ id: string; parcel_id: string | null }>();
      for (const row of results ?? []) {
        const parcel = toCanonicalParcel(row.parcel_id);
        if (parcel) parcelOf.set(row.id, parcel);
      }
    }
    const parcels = [...new Set(parcelOf.values())];
    const flagOf = new Map<string, number>();
    for (let start = 0; start < parcels.length; start += ID_BATCH) {
      const batch = parcels.slice(start, start + ID_BATCH);
      const { results } = await db
        .prepare(`SELECT parcel_id, small_building FROM parcel_privacy WHERE parcel_id IN (${ID_PLACEHOLDERS(batch.length)})`)
        .bind(...batch)
        .all<{ parcel_id: string; small_building: number }>();
      for (const row of results ?? []) flagOf.set(row.parcel_id, Number(row.small_building));
    }
    for (const id of ids) {
      const parcel = parcelOf.get(id) ?? null;
      out.set(id, isSmallBuilding({ parcelId: parcel, smallBuildingFlag: parcel ? flagOf.get(parcel) : null }));
    }
  } catch (error) {
    logError('small_building_read_failed', { error: error instanceof Error ? error.message : String(error) });
    for (const id of ids) out.set(id, true);
  }
  return out;
}

/** `isSmallBuilding` for one building. */
export async function loadSmallBuilding(db: RecordsDb, buildingId: string): Promise<boolean> {
  return (await smallBuildingFlags(db, [buildingId])).get(buildingId) ?? true;
}
