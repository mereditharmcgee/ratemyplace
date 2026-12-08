// The owner-occupant rule on the main site: when an owner of record's name may not be shown.
//
// The rule is not decided here. The data dashboard pipeline already computes it per parcel
// (`dashboard/pipeline/privacy_flags.py`: an individual or family trust that owns and lives in a
// building of 6 or fewer units, or one with no reliable count, is published as "Individual
// owner"). `export_parcel_privacy.py` writes that flag per parcel, `scripts/parcel-privacy-sql.ts`
// turns the file into SQL, and it lands in `parcel_privacy` (migration 0040). This module only
// reads it.
//
// The rule is about a name, not a building. The flagged keys are every `parcel_privacy.owner_key`
// on a row with owner_hidden = 1 (the loader computes it from the assessor owner the export
// carries for flagged parcels only, so a flagged parcel the site holds no building for still
// counts) plus every `building_owners.owner_key` on a flagged parcel. An owner is hidden when
// their key is a flagged key, or equals one once single-letter tokens are dropped from both
// (`looseOwnerKey`: "DOE JANE M" and "DOE JANE" are one person to this rule; hiding too much
// is the accepted direction). Then the name is hidden everywhere: the records panel, the owner
// of record list, landlord search, titles.
// A parcel with owner rows but no `parcel_privacy` row (not in the export, or the table not
// loaded yet) falls back to the site's own classifier: the name is hidden unless
// `isEntityOwner` reads it as a business. A read that fails counts every parcel as unknown, so
// a failure can only hide a person's name, never show one.
//
// `ownerNameHidden` is the decision, the one function every surface calls. The SQL below is
// the same rule spelled for the grouped queries, which need it inside a HAVING; each of those
// callers re-checks every row it keeps with `ownerNameHidden`, so the function has the last word.
import { logError } from '../logger';
import { toCanonicalParcel } from './identity';
import { isEntityOwner, ownerKey } from './ownerOfRecord';
import type { RecordsDb } from './types';

/** What the records panel prints in place of a hidden owner's name. The dashboard's label, word for word. */
export const INDIVIDUAL_OWNER_LABEL = 'Individual owner';

export interface OwnerPrivacyFacts {
  /** Parcels under this owner whose `parcel_privacy` row has owner_hidden = 1. */
  hiddenParcels: number;
  /** Parcels under this owner (or the building's own parcel) with no `parcel_privacy` row to say. */
  unknownParcels: number;
  /** The owner's key, or its loose form, is a flagged key (`OWNER_FLAGGED_SQL`). */
  flaggedKey?: boolean;
}

/** The facts to assume when they cannot be read: nothing known, so the fallback decides. */
export const UNREADABLE_OWNER_FACTS: Readonly<OwnerPrivacyFacts> = Object.freeze({ hiddenParcels: 0, unknownParcels: 1 });

/**
 * THE decision: whether an owner of record's name must not appear on the main site.
 * A blank name has nothing to hide. Any flagged parcel hides it. Otherwise a parcel the
 * export says nothing about hides it unless the name reads as a business.
 */
export function ownerNameHidden(owner: string | null | undefined, facts: OwnerPrivacyFacts): boolean {
  const key = ownerKey(owner);
  if (key === null) return false;
  if (facts.flaggedKey || facts.hiddenParcels > 0) return true;
  return facts.unknownParcels > 0 && !isEntityOwner(key);
}

/** The per-key counts, as SQL over `building_owners bo LEFT JOIN parcel_privacy p`. */
export const HIDDEN_PARCELS_SQL = 'COUNT(CASE WHEN p.owner_hidden = 1 THEN 1 END)';
export const UNKNOWN_PARCELS_SQL = 'COUNT(CASE WHEN p.parcel_id IS NULL THEN 1 END)';
/** `LEFT JOIN` clause the counts above need, for a `building_owners` aliased `bo`. */
export const PARCEL_PRIVACY_JOIN_SQL = 'LEFT JOIN parcel_privacy p ON p.parcel_id = bo.parcel_id';

/**
 * `ownerNameHidden`'s SQL spelling for a GROUP BY owner_key over `bo` joined to `p`: true when
 * the group's name is NOT hidden. It reads the stored `is_entity` where the function calls
 * `isEntityOwner`, so a row written under an older classifier can disagree; every caller
 * filters its rows through `ownerNameHidden` afterwards, which decides.
 */
export const OWNER_SHOWN_HAVING_SQL =
  `${HIDDEN_PARCELS_SQL} = 0 AND NOT (${UNKNOWN_PARCELS_SQL} > 0 AND MAX(bo.is_entity) = 0)`;

/** One owner key's facts across every building recorded under it. Binds: key. */
export const OWNER_PRIVACY_FACTS_SQL =
  `SELECT ${HIDDEN_PARCELS_SQL} AS hidden_parcels, ${UNKNOWN_PARCELS_SQL} AS unknown_parcels ` +
  `FROM building_owners bo ${PARCEL_PRIVACY_JOIN_SQL} WHERE bo.owner_key = ?`;

const SINGLE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * An owner key with its single-letter tokens dropped: "DOE JANE M" and "DOE M JANE" are both
 * "DOE JANE". Written as the same replace passes `looseOwnerKeySql` spells in SQL (two per
 * letter, so a run of up to three of the same letter goes), so code and SQL agree exactly.
 * Empty when the key is nothing but single letters; an empty loose key never matches.
 */
export function looseOwnerKey(key: string): string {
  let s = ` ${key} `;
  for (const letter of SINGLE_LETTERS) {
    for (let pass = 0; pass < 2; pass++) s = s.split(` ${letter} `).join(' ');
  }
  return s.replace(/^ +| +$/g, '');
}

/** `looseOwnerKey` as an SQL expression over `expr`. Migration 0040 indexes it on both tables. */
export function looseOwnerKeySql(expr: string): string {
  let s = `' ' || ${expr} || ' '`;
  for (const letter of SINGLE_LETTERS) {
    for (let pass = 0; pass < 2; pass++) s = `replace(${s}, ' ${letter} ', ' ')`;
  }
  return `trim(${s}, ' ')`;
}

/**
 * True when `keyExpr` is a flagged key, or `looseExpr` (its loose form) is the loose form of
 * one. Each branch reads an index from migration 0040 or 0034: the partial owner_key and loose
 * indexes on parcel_privacy, idx_building_owners_key, and the loose index on building_owners.
 */
export function ownerFlaggedSql(keyExpr: string, looseExpr: string): string {
  return (
    `(EXISTS (SELECT 1 FROM parcel_privacy pk WHERE pk.owner_hidden = 1 AND pk.owner_key = ${keyExpr}) ` +
    `OR EXISTS (SELECT 1 FROM building_owners fk JOIN parcel_privacy pkf ON pkf.parcel_id = fk.parcel_id ` +
    `WHERE fk.owner_key = ${keyExpr} AND pkf.owner_hidden = 1) ` +
    `OR (${looseExpr} <> '' AND (` +
    `EXISTS (SELECT 1 FROM parcel_privacy pl WHERE pl.owner_hidden = 1 AND ${looseOwnerKeySql('pl.owner_key')} = ${looseExpr}) ` +
    `OR EXISTS (SELECT 1 FROM building_owners fl JOIN parcel_privacy plf ON plf.parcel_id = fl.parcel_id ` +
    `WHERE ${looseOwnerKeySql('fl.owner_key')} = ${looseExpr} AND plf.owner_hidden = 1))))`
  );
}

/** Whether one key is flagged. Binds: key, `looseOwnerKey(key)`. */
export const OWNER_FLAGGED_SQL = `WITH q(k, l) AS (SELECT ?, ?) SELECT ${ownerFlaggedSql('q.k', 'q.l')} AS flagged_key FROM q`;

/** `ownerFlaggedSql` for the key of a `building_owners bo` row or group. */
export const BO_OWNER_FLAGGED_SQL = ownerFlaggedSql('bo.owner_key', looseOwnerKeySql('bo.owner_key'));

/** One parcel's row. Binds: canonical parcel id. */
export const PARCEL_PRIVACY_ROW_SQL = 'SELECT owner_hidden, small_building FROM parcel_privacy WHERE parcel_id = ?';

/** Rows the counts SQL returns, as numbers. */
export function factsFromRow(
  row: { hidden_parcels?: unknown; unknown_parcels?: unknown; flagged_key?: unknown } | null | undefined,
): OwnerPrivacyFacts {
  return {
    hiddenParcels: Number(row?.hidden_parcels ?? 0) || 0,
    unknownParcels: Number(row?.unknown_parcels ?? 0) || 0,
    flaggedKey: Number(row?.flagged_key ?? 0) === 1,
  };
}

/**
 * Whether one key is flagged, read on its own. A failed read returns null; callers count it as
 * an unknown parcel, so the fallback decides.
 */
export async function readOwnerFlagged(db: RecordsDb, key: string): Promise<boolean | null> {
  try {
    const row = await db.prepare(OWNER_FLAGGED_SQL).bind(key, looseOwnerKey(key)).first<{ flagged_key: number }>();
    return Number(row?.flagged_key ?? 0) === 1;
  } catch (error) {
    logFactsFailure('owner_privacy_flagged_read_failed', error);
    return null;
  }
}

function logFactsFailure(event: string, error: unknown): void {
  // Before migration 0034 there is no owners table: expected, and the fallback covers it.
  if (error instanceof Error && /no such table:\s*building_owners/i.test(error.message)) return;
  logError(event, { error: error instanceof Error ? error.message : String(error) });
}

/**
 * The facts for one building's owner of record: every parcel recorded under the owner's key,
 * plus the building's own parcel (which may have no owner row yet). Each half is read on its
 * own, and a half that cannot be read counts as one unknown parcel. Never throws.
 */
export async function ownerPrivacyFacts(
  db: RecordsDb,
  owner: string | null | undefined,
  parcelId: string | null | undefined,
): Promise<OwnerPrivacyFacts> {
  const key = ownerKey(owner);
  if (key === null) return { hiddenParcels: 0, unknownParcels: 0 };
  let hiddenParcels = 0;
  let unknownParcels = 0;
  const flagged = await readOwnerFlagged(db, key);
  if (flagged === null) unknownParcels += 1;
  try {
    const facts = factsFromRow(await db.prepare(OWNER_PRIVACY_FACTS_SQL).bind(key).first<Record<string, unknown>>());
    hiddenParcels += facts.hiddenParcels;
    unknownParcels += facts.unknownParcels;
  } catch (error) {
    logFactsFailure('owner_privacy_key_read_failed', error);
    unknownParcels += 1;
  }
  const parcel = toCanonicalParcel(parcelId ?? null);
  if (parcel === null) {
    unknownParcels += 1;
  } else {
    try {
      const row = await db.prepare(PARCEL_PRIVACY_ROW_SQL).bind(parcel).first<{ owner_hidden: number }>();
      if (!row) unknownParcels += 1;
      else if (Number(row.owner_hidden) === 1) hiddenParcels += 1;
    } catch (error) {
      logFactsFailure('owner_privacy_parcel_read_failed', error);
      unknownParcels += 1;
    }
  }
  return { hiddenParcels, unknownParcels, flaggedKey: flagged === true };
}
