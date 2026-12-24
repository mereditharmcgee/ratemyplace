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
// their key is a flagged key, or equals one once hyphens, generational suffixes and
// single-letter tokens are dropped from both (`looseOwnerKey`: "DOE JANE M", "DOE-JANE" and
// "DOE JANE JR" are "DOE JANE"), or shares a flagged key's surname and first initial
// (`initialOwnerKey`: "DOE JANE" and "DOE JOHN" are both "DOE J"). The two loose matches apply
// only to owners `isEntityOwner` reads as persons, so a business ("DOE REALTY TRUST") is never
// hidden by a person's flag; an exact key on a flagged parcel hides anyone, since the export
// decided that parcel. Hiding too much is the accepted direction. Then the name is hidden everywhere: the records panel, the owner
// of record list, landlord search, titles.
// A parcel with owner rows but no `parcel_privacy` row (not in the export, or the table not
// loaded yet) falls back to the site's own classifier: the name is hidden unless
// `isEntityOwner` reads it as a business. A read that fails counts every parcel as unknown, so
// a failure can only hide a person's name, never show one.
//
// `ownerNameHidden` is the decision, the one function every surface calls. The SQL below is
// the same rule spelled for the list and search queries, which need it before their LIMIT and
// their total; each of those callers re-checks every row it keeps with `ownerNameHidden`, so
// the function has the last word. Every statement here must also run on D1, whose expression
// depth limit is a tenth of node:sqlite's: see `ownerFlaggedSql`.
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
  /** The owner's key, its loose form or its initial key matches a flagged key (`OWNER_FLAGGED_SQL`). */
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

/** Generational suffixes dropped before keys are compared ("DOE JOHN JR" is "DOE JOHN"). */
export const NAME_SUFFIXES = ['JR', 'SR', 'II', 'III', 'IV'] as const;

/**
 * The replace passes, in order, that turn ` ${key} ` into the form keys are compared in:
 * hyphens become spaces ("SMITH-JONES" is "SMITH JONES"), the spaces that leaves are
 * collapsed, and generational suffixes go. Code and SQL apply exactly these, so they agree.
 */
const COMPARE_STEPS: ReadonlyArray<readonly [string, string]> = [
  ['-', ' '],
  ['  ', ' '],
  ['  ', ' '],
  ['  ', ' '],
  ...NAME_SUFFIXES.map((suffix) => [` ${suffix} `, ' '] as const),
];

/** The single-letter passes: two per letter, so a run of up to three of the same letter goes. */
const LETTER_STEPS: ReadonlyArray<readonly [string, string]> = [...SINGLE_LETTERS].flatMap((letter) => [
  [` ${letter} `, ' '] as const,
  [` ${letter} `, ' '] as const,
]);

function applySteps(s: string, steps: ReadonlyArray<readonly [string, string]>): string {
  for (const [from, to] of steps) s = s.split(from).join(to);
  return s;
}

function applyStepsSql(s: string, steps: ReadonlyArray<readonly [string, string]>): string {
  for (const [from, to] of steps) s = `replace(${s}, '${from}', '${to}')`;
  return s;
}

/** `' ' || expr || ' '` through the compare passes: the padded compare form, as SQL. */
function compareFormSql(expr: string): string {
  return applyStepsSql(`' ' || ${expr} || ' '`, COMPARE_STEPS);
}

/**
 * An owner key in its compare form with its single-letter tokens dropped: "DOE JANE M",
 * "DOE M JANE" and "DOE-JANE JR" are all "DOE JANE". Empty when the key is nothing but single
 * letters (and suffixes); an empty loose key never matches.
 */
export function looseOwnerKey(key: string): string {
  return applySteps(applySteps(` ${key} `, COMPARE_STEPS), LETTER_STEPS).replace(/^ +| +$/g, '');
}

/** `looseOwnerKey` as an SQL expression over `expr`. Migration 0040 indexes it on both tables. */
export function looseOwnerKeySql(expr: string): string {
  return `trim(${applyStepsSql(compareFormSql(expr), LETTER_STEPS)}, ' ')`;
}

/**
 * The surname and the first letter of the first given name, from the compare form: assessor
 * names are surname first, so "DOE JANE", "DOE J" and "DOE JOHN M" are all "DOE J". Empty
 * unless the key starts with a word of two or more characters that begins with a letter and
 * the next word begins with a letter; an empty initial key never matches.
 */
export function initialOwnerKey(key: string): string {
  const n = applySteps(` ${key} `, COMPARE_STEPS).replace(/^ +| +$/g, '');
  const space = n.indexOf(' ');
  if (space < 2 || !/^[A-Z]/.test(n) || !/^[A-Z]$/.test(n.charAt(space + 1))) return '';
  return n.slice(0, space + 1) + n.charAt(space + 1);
}

/** `initialOwnerKey` as an SQL expression over `expr`. Migration 0040 indexes it on both tables. */
export function initialOwnerKeySql(expr: string): string {
  const n = `trim(${compareFormSql(expr)}, ' ')`;
  const space = `instr(${n}, ' ')`;
  const next = `substr(${n}, ${space} + 1, 1)`;
  return (
    `(CASE WHEN ${space} > 2 AND ${n} GLOB '[A-Z]*' AND ${next} GLOB '[A-Z]' ` +
    `THEN substr(${n}, 1, ${space}) || ${next} ELSE '' END)`
  );
}

/** A column reference or a bound parameter: what `ownerFlaggedSql` takes for the key and its loose and initial forms. */
const SHALLOW_SQL_OPERAND = /^(\?\d*|[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?)$/;

/**
 * True when `keyExpr` is a flagged key, or, for an owner `entityExpr` says is not an entity
 * (0), when `looseExpr` (its loose form) is the loose form of one or `initialExpr` (its surname
 * and first initial) is the initial key of one. Each branch reads an index from migration 0040
 * or 0034: the partial owner_key, loose and initial indexes on parcel_privacy,
 * idx_building_owners_key, and the loose and initial indexes on building_owners.
 *
 * D1 refuses an expression tree deeper than 100, and SQLite adds the depth of an EXISTS
 * subquery's WHERE to the depth of the expression around the EXISTS. `looseOwnerKeySql` alone
 * is about 64 deep, so it must never sit in a subquery's WHERE inside an expression that is
 * itself deep. Two rules keep this under the limit:
 * - Each loose and initial branch puts its indexed comparison in a FROM-clause subquery inside
 *   the EXISTS. SQLite does not count a FROM subquery into the EXISTS's depth, and it flattens
 *   the subquery away, so the plan is the same index seek.
 * - `keyExpr`, `looseExpr` and `initialExpr` are a column or a bound parameter, never the
 *   loose or initial SQL itself: a caller that has only the key computes the forms first, in a
 *   CTE column (`OWNER_LIST_ROWS_SQL`, `ownerSearchSql`) or in code (`ownerFlaggedBinds`).
 *   This throws otherwise. `d1StatementLimits.test.ts` compiles every statement on D1's own
 *   engine.
 */
export function ownerFlaggedSql(keyExpr: string, looseExpr: string, initialExpr: string, entityExpr: string): string {
  for (const operand of [keyExpr, looseExpr, initialExpr]) {
    if (!SHALLOW_SQL_OPERAND.test(operand)) {
      throw new Error(`ownerFlaggedSql takes a column or a parameter for the key and its loose and initial forms, not ${operand.slice(0, 40)}`);
    }
  }
  return (
    `(EXISTS (SELECT 1 FROM parcel_privacy pk WHERE pk.owner_hidden = 1 AND pk.owner_key = ${keyExpr}) ` +
    `OR EXISTS (SELECT 1 FROM building_owners fk JOIN parcel_privacy pkf ON pkf.parcel_id = fk.parcel_id ` +
    `WHERE fk.owner_key = ${keyExpr} AND pkf.owner_hidden = 1) ` +
    `OR (${entityExpr} = 0 AND ${looseExpr} <> '' AND (` +
    `EXISTS (SELECT 1 FROM (SELECT 1 FROM parcel_privacy pl WHERE pl.owner_hidden = 1 AND ${looseOwnerKeySql('pl.owner_key')} = ${looseExpr})) ` +
    `OR EXISTS (SELECT 1 FROM (SELECT 1 FROM building_owners fl JOIN parcel_privacy plf ON plf.parcel_id = fl.parcel_id ` +
    `WHERE ${looseOwnerKeySql('fl.owner_key')} = ${looseExpr} AND plf.owner_hidden = 1)))) ` +
    `OR (${entityExpr} = 0 AND ${initialExpr} <> '' AND (` +
    `EXISTS (SELECT 1 FROM (SELECT 1 FROM parcel_privacy pi WHERE pi.owner_hidden = 1 AND ${initialOwnerKeySql('pi.owner_key')} = ${initialExpr})) ` +
    `OR EXISTS (SELECT 1 FROM (SELECT 1 FROM building_owners fi JOIN parcel_privacy pif ON pif.parcel_id = fi.parcel_id ` +
    `WHERE ${initialOwnerKeySql('fi.owner_key')} = ${initialExpr} AND pif.owner_hidden = 1)))))`
  );
}

/**
 * Whether one key is flagged. Binds: key, `looseOwnerKey(key)`, `initialOwnerKey(key)`, and 1
 * when `isEntityOwner(key)` else 0 (`ownerFlaggedBinds`).
 */
export const OWNER_FLAGGED_SQL = `WITH q(k, l, i, e) AS (SELECT ?, ?, ?, ?) SELECT ${ownerFlaggedSql('q.k', 'q.l', 'q.i', 'q.e')} AS flagged_key FROM q`;

/** The binds `OWNER_FLAGGED_SQL` takes for one key, with the classifier as it stands now. */
export function ownerFlaggedBinds(key: string): [string, string, string, number] {
  return [key, looseOwnerKey(key), initialOwnerKey(key), isEntityOwner(key) ? 1 : 0];
}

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
    const row = await db.prepare(OWNER_FLAGGED_SQL).bind(...ownerFlaggedBinds(key)).first<{ flagged_key: number }>();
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
