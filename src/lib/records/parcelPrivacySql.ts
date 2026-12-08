// Turn the dashboard's per-parcel privacy export (dashboard/pipeline/export_parcel_privacy.py)
// into the SQL that fills `parcel_privacy` (migration 0040). Pure: the script in
// scripts/parcel-privacy-sql.ts reads the CSV and writes the .sql file; nothing here touches a
// database, and nothing applies the output.
//
// The CSV carries the assessor owner for flagged parcels (owner_hidden = 1) only. The loader
// turns it into the site's own owner key (`ownerKey`, the normalization building_owners uses)
// and stores the key, never the raw name. A name on an unflagged row is refused, so no name is
// ever loaded for a parcel whose owner is shown. The CSV and the generated SQL both name flagged
// owners and stay private, outside the repo.
import { ownerKey } from './ownerOfRecord';

export const PARCEL_PRIVACY_HEADER = ['parcel_id', 'owner_hidden', 'small_building', 'snapshot', 'owner'] as const;
/** Rows per INSERT. Each row is under 200 bytes, far under D1's 100 KB statement limit. */
export const PARCEL_PRIVACY_BATCH = 500;

export interface ParcelPrivacyRow {
  parcelId: string;
  ownerHidden: 0 | 1;
  smallBuilding: 0 | 1;
  /** The site's owner key of a flagged parcel's owner; null on every unflagged parcel. */
  ownerKey: string | null;
}

export interface ParcelPrivacyExport {
  snapshot: string;
  rows: ParcelPrivacyRow[];
}

const PARCEL = /^\d{10}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

function flag(value: string, column: string, line: number): 0 | 1 {
  if (value === '0' || value === '1') return Number(value) as 0 | 1;
  throw new Error(`line ${line}: ${column} must be 0 or 1`);
}

/**
 * One CSV line as pandas writes it (QUOTE_MINIMAL): a field with a comma or a quote is quoted
 * and its quotes doubled. Null when the quoting is broken. A field never spans lines here: the
 * export collapses whitespace in names.
 */
function splitCsvLine(line: string): string[] | null {
  const cells: string[] = [];
  let i = 0;
  for (;;) {
    if (line[i] === '"') {
      let cell = '';
      i++;
      for (;;) {
        if (i >= line.length) return null;
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        cell += line[i++];
      }
      cells.push(cell);
      if (i === line.length) return cells;
      if (line[i] !== ',') return null;
      i++;
    } else {
      const next = line.indexOf(',', i);
      const cell = next < 0 ? line.slice(i) : line.slice(i, next);
      if (cell.includes('"')) return null;
      cells.push(cell);
      if (next < 0) return cells;
      i = next + 1;
    }
  }
}

/**
 * Parse and validate the export. Every row must have a canonical 10-digit parcel id, 0/1 flags,
 * the one snapshot date the whole file shares, and an owner only when owner_hidden is 1; a
 * duplicate parcel is an error. Errors name a line number and a column, never a value, so
 * nothing from the file is echoed back.
 */
export function parseParcelPrivacyCsv(text: string): ParcelPrivacyExport {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (lines.length === 0) throw new Error('the file is empty');
  if (lines[0] !== PARCEL_PRIVACY_HEADER.join(',')) throw new Error(`line 1: the header must be ${PARCEL_PRIVACY_HEADER.join(',')}`);

  const rows: ParcelPrivacyRow[] = [];
  const seen = new Set<string>();
  let snapshot: string | null = null;
  for (let i = 1; i < lines.length; i++) {
    const line = i + 1;
    const cells = splitCsvLine(lines[i]);
    if (cells === null) throw new Error(`line ${line}: broken quoting`);
    if (cells.length !== PARCEL_PRIVACY_HEADER.length) throw new Error(`line ${line}: expected ${PARCEL_PRIVACY_HEADER.length} columns`);
    const [parcelId, ownerHiddenCell, smallBuilding, date, owner] = cells;
    if (!PARCEL.test(parcelId)) throw new Error(`line ${line}: parcel_id must be 10 digits`);
    if (seen.has(parcelId)) throw new Error(`line ${line}: parcel_id repeats an earlier line`);
    seen.add(parcelId);
    if (!DATE.test(date)) throw new Error(`line ${line}: snapshot must be YYYY-MM-DD`);
    if (snapshot === null) snapshot = date;
    else if (date !== snapshot) throw new Error(`line ${line}: every row must share one snapshot date`);
    const ownerHidden = flag(ownerHiddenCell, 'owner_hidden', line);
    if (CONTROL.test(owner)) throw new Error(`line ${line}: owner holds a control character`);
    if (ownerHidden === 0 && owner.trim() !== '') throw new Error(`line ${line}: owner must be blank unless owner_hidden is 1`);
    rows.push({
      parcelId,
      ownerHidden,
      smallBuilding: flag(smallBuilding, 'small_building', line),
      ownerKey: ownerHidden === 1 ? ownerKey(owner) : null,
    });
  }
  if (rows.length === 0 || snapshot === null) throw new Error('the file has a header and no rows');
  return { snapshot, rows };
}

/** An SQL string literal: quotes doubled. The parser has refused control characters. */
function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * The SQL that makes `parcel_privacy` match the export: batched upserts, then one DELETE of rows
 * from any other snapshot (a parcel the new export no longer covers goes back to "unknown", the
 * private direction). The DELETE is last, so a run that stops partway leaves the old rows in
 * place rather than an emptied table. Parcel ids and the date were validated as digits; an
 * owner key is quoted as a string literal, and is NULL on every unflagged parcel.
 */
export function parcelPrivacySql(data: ParcelPrivacyExport, batch = PARCEL_PRIVACY_BATCH): string {
  if (!DATE.test(data.snapshot)) throw new Error('snapshot must be YYYY-MM-DD');
  const named = data.rows.filter((r) => r.ownerKey !== null).length;
  const out = [
    `-- parcel_privacy load: ${data.rows.length} parcels, ${named} flagged owner keys, snapshot ${data.snapshot}.`,
    '-- Generated by scripts/parcel-privacy-sql.ts. Needs migrations/0040_parcel_privacy.sql first.',
    '-- PRIVATE: holds the owner keys of flagged owners. Keep it outside the repo.',
    '-- Apply by hand with wrangler d1 execute --file; this file was not run by the script.',
  ];
  for (let start = 0; start < data.rows.length; start += batch) {
    const values = data.rows
      .slice(start, start + batch)
      .map((r) => {
        const key = r.ownerHidden === 1 && r.ownerKey !== null ? sqlString(r.ownerKey) : 'NULL';
        return `('${r.parcelId}', ${r.ownerHidden}, ${r.smallBuilding}, ${key}, '${data.snapshot}')`;
      })
      .join(',\n  ');
    out.push(
      `INSERT INTO parcel_privacy (parcel_id, owner_hidden, small_building, owner_key, snapshot) VALUES\n  ${values}\n` +
        'ON CONFLICT(parcel_id) DO UPDATE SET owner_hidden = excluded.owner_hidden, small_building = excluded.small_building, ' +
        'owner_key = excluded.owner_key, snapshot = excluded.snapshot, updated_at = unixepoch();',
    );
  }
  out.push(`DELETE FROM parcel_privacy WHERE snapshot IS NOT '${data.snapshot}';`);
  return `${out.join('\n')}\n`;
}
