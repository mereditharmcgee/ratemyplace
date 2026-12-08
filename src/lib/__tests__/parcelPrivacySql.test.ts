// The parcel_privacy loader: CSV in, SQL out, never executed by the script. The SQL is run here
// against a migrated test database to prove it loads, replaces and prunes as documented.
import { describe, expect, it } from 'vitest';
import { PARCEL_PRIVACY_HEADER, parcelPrivacySql, parseParcelPrivacyCsv } from '../records/parcelPrivacySql';
import { schemaDb } from './helpers/migratedDb';
import { sqliteAvailable } from './helpers/sqliteD1';

const HEADER = PARCEL_PRIVACY_HEADER.join(',');
const csv = (...rows: string[]) => [HEADER, ...rows].join('\n') + '\n';

describe('parseParcelPrivacyCsv', () => {
  it('reads the export, BOM and CRLF included', () => {
    const text = '﻿' + [HEADER, '0900000001,1,1,2026-12-08', '0900000002,0,0,2026-12-08'].join('\r\n') + '\r\n';
    expect(parseParcelPrivacyCsv(text)).toEqual({
      snapshot: '2026-12-08',
      rows: [
        { parcelId: '0900000001', ownerHidden: 1, smallBuilding: 1 },
        { parcelId: '0900000002', ownerHidden: 0, smallBuilding: 0 },
      ],
    });
  });

  it.each([
    ['an empty file', '', /empty/],
    ['a header with no rows', csv(), /no rows/],
    ['a different header', 'parcel,owner_hidden,small_building,snapshot\n0900000001,1,1,2026-12-08\n', /line 1: the header/],
    ['an extra column, such as a name', csv('0900000001,1,1,2026-12-08,SOMEONE'), /line 2: expected 4 columns/],
    ['a parcel without its leading zero', csv('900000001,1,1,2026-12-08'), /line 2: parcel_id/],
    ['a flag that is not 0 or 1', csv('0900000001,2,1,2026-12-08'), /line 2: owner_hidden/],
    ['a blank flag', csv('0900000001,1,,2026-12-08'), /line 2: small_building/],
    ['a repeated parcel', csv('0900000001,1,1,2026-12-08', '0900000001,0,1,2026-12-08'), /line 3: parcel_id repeats/],
    ['two snapshot dates', csv('0900000001,1,1,2026-12-08', '0900000002,0,1,2026-12-07'), /line 3: every row must share/],
    ['a quote that could break the SQL', csv("0900000001,1,1,2026-12-08'"), /line 2: snapshot/],
  ])('refuses %s', (_label, text, error) => {
    expect(() => parseParcelPrivacyCsv(text)).toThrow(error);
  });

  it('never echoes a cell back in an error', () => {
    expect(() => parseParcelPrivacyCsv(csv('0900000001,1,1,2026-12-08,QUILLFEATHER MARGO'))).toThrow(/^(?!.*QUILLFEATHER).*$/);
  });
});

describe('parcelPrivacySql', () => {
  const data = parseParcelPrivacyCsv(csv('0900000001,1,1,2026-12-08', '0900000002,0,1,2026-12-08', '0900000003,0,0,2026-12-08'));

  it('batches the upserts and prunes other snapshots last', () => {
    const sql = parcelPrivacySql(data, 2);
    expect(sql.match(/^INSERT INTO parcel_privacy/gm)).toHaveLength(2);
    expect(sql.match(/ON CONFLICT\(parcel_id\) DO UPDATE/g)).toHaveLength(2);
    expect(sql.trimEnd().split('\n').pop()).toBe("DELETE FROM parcel_privacy WHERE snapshot IS NOT '2026-12-08';");
  });

  (sqliteAvailable ? it : it.skip)('loads into a migrated database, replaces changed flags and drops parcels the new export left out', async () => {
    const db = schemaDb();
    db.exec("INSERT INTO parcel_privacy (parcel_id, owner_hidden, small_building, snapshot) VALUES ('0900000001', 0, 0, '2026-11-01'), ('0900000099', 1, 1, '2026-11-01')");
    db.exec(parcelPrivacySql(data, 2));
    const { results } = await db
      .prepare('SELECT parcel_id, owner_hidden, small_building, snapshot FROM parcel_privacy ORDER BY parcel_id')
      .all<{ parcel_id: string; owner_hidden: number; small_building: number; snapshot: string }>();
    expect(results).toEqual([
      { parcel_id: '0900000001', owner_hidden: 1, small_building: 1, snapshot: '2026-12-08' },
      { parcel_id: '0900000002', owner_hidden: 0, small_building: 1, snapshot: '2026-12-08' },
      { parcel_id: '0900000003', owner_hidden: 0, small_building: 0, snapshot: '2026-12-08' },
    ]);
  });
});
