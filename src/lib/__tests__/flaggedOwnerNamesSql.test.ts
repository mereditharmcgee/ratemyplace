// scripts/sql/flagged-owner-names.sql: the read-only query the coordinator runs against production
// to get the names the privacy scan looks for. It must return every name the site hides by the
// owner-occupant flag and nothing else. Fictional owners only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { initialOwnerKeySql, looseOwnerKeySql } from '../records/ownerPrivacy';
import { parseNamesFile } from '../privacyScan';
import { publicSiteDb, seedBuilding, seedParcelPrivacy } from './helpers/publicSite';
import { sqliteAvailable } from './helpers/sqliteD1';
import { exportRowsFromTexts, exportSelect, localDbFromExports } from '../../../scripts/lib/sitemapExports';

const suite = sqliteAvailable ? describe : describe.skip;
const SQL = readFileSync(join(process.cwd(), 'scripts', 'sql', 'flagged-owner-names.sql'), 'utf8');
const BODY = SQL.split('\n')
  .filter((line) => !line.startsWith('--'))
  .join('\n');

describe('flagged-owner-names.sql', () => {
  it('is one read-only SELECT', () => {
    expect(BODY.trim()).toMatch(/^WITH /);
    expect(BODY.trim().replace(/;$/, '')).not.toContain(';');
    expect(BODY).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE INTO|ATTACH|PRAGMA|VACUUM)\b/i);
    expect(SQL).toMatch(/READ-ONLY/);
  });

  it('uses the loose key exactly as the site does', () => {
    expect(BODY).toContain(looseOwnerKeySql('owner_key'));
    expect(BODY).toContain(looseOwnerKeySql('bo.owner_key'));
    expect(BODY).toContain(initialOwnerKeySql('owner_key'));
    expect(BODY).toContain(initialOwnerKeySql('bo.owner_key'));
  });
});

suite('flagged-owner-names.sql against a database', () => {
  it('returns the flagged names, and only those', async () => {
    const db = await publicSiteDb();
    // Flagged parcel with no building on the site: only parcel_privacy knows the owner.
    await seedParcelPrivacy(db, '0900000010', { ownerHidden: 1, smallBuilding: 1, ownerKey: 'QUILLFEATHER MARGO' });
    // The same owner, spelled with a middle initial, on a building whose parcel is cleared.
    await seedBuilding(db, { id: 'b-1', address: '3 Fennimore Ct', parcel: '0900000001', owner: 'Quillfeather, Margo J.' });
    await seedParcelPrivacy(db, '0900000001', { ownerHidden: 0, smallBuilding: 1 });
    // A building on a flagged parcel whose export row carried no owner.
    await seedBuilding(db, { id: 'b-2', address: '5 Fennimore Ct', parcel: '0900000002', owner: 'HOLLOWMERE TOBIAS' });
    await seedParcelPrivacy(db, '0900000002', { ownerHidden: 1, smallBuilding: 1 });
    // Same surname and first initial as a flagged key: hidden on the site, so listed.
    await seedBuilding(db, { id: 'b-5', address: '11 Fennimore Ct', parcel: '0900000005', owner: 'QUILLFEATHER MARGOT' });
    await seedParcelPrivacy(db, '0900000005', { ownerHidden: 0, smallBuilding: 1 });
    // A hyphen and a suffix: hidden on the site, so listed.
    await seedBuilding(db, { id: 'b-6', address: '13 Fennimore Ct', parcel: '0900000006', owner: 'HOLLOWMERE-ASH TOBIAS JR' });
    await seedParcelPrivacy(db, '0900000006', { ownerHidden: 0, smallBuilding: 1 });
    await seedParcelPrivacy(db, '0900000011', { ownerHidden: 1, smallBuilding: 1, ownerKey: 'HOLLOWMERE ASH TOBIAS' });
    // Not flagged: another surname, the same surname with another initial, an unflagged
    // owner, and an owner with no privacy row.
    await seedBuilding(db, { id: 'b-3', address: '7 Fennimore Ct', parcel: '0900000003', owner: 'QUILLFEATHERS MARGO' });
    await seedParcelPrivacy(db, '0900000003', { ownerHidden: 0, smallBuilding: 1 });
    await seedBuilding(db, { id: 'b-7', address: '15 Fennimore Ct', parcel: '0900000007', owner: 'QUILLFEATHER TOBIAS' });
    await seedParcelPrivacy(db, '0900000007', { ownerHidden: 0, smallBuilding: 1 });
    await seedBuilding(db, { id: 'b-4', address: '9 Fennimore Ct', parcel: '0900000004', owner: 'BRISTLECONE FAMILY TR' });

    const rows = (await db.prepare(BODY).all<{ owner: string }>()).results;
    const owners = rows.map((r) => r.owner);
    expect(owners).toEqual(expect.arrayContaining(['QUILLFEATHER MARGO', 'HOLLOWMERE TOBIAS', 'QUILLFEATHER MARGOT', 'HOLLOWMERE-ASH TOBIAS JR']));
    expect(owners.some((o) => /MARGO J/i.test(o))).toBe(true);
    expect(owners.join('|')).not.toMatch(/QUILLFEATHERS|QUILLFEATHER TOBIAS|BRISTLECONE/);
    expect(Object.keys(rows[0])).toEqual(['owner']);

    // The scan reads the wrangler --json shape of this output as it is.
    const wrangler = JSON.stringify([{ results: rows, success: true, meta: {} }]);
    expect(parseNamesFile(wrangler).sort()).toEqual([...new Set(owners.map((o) => o.trim()))].sort());

    // scripts/flagged-owner-names.ts: the same SQL on a local copy of the two exports gives the
    // same names, so the long query never has to run on production.
    const texts: Record<string, string[]> = {};
    for (const table of ['building_owners', 'parcel_privacy'] as const) {
      const exported = (await db.prepare(exportSelect(table)).all()).results;
      texts[table] = [JSON.stringify([{ results: exported, success: true }])];
    }
    const local = localDbFromExports(exportRowsFromTexts(texts), process.cwd());
    const localOwners = (await local.prepare(BODY).all<{ owner: string }>()).results.map((r) => r.owner);
    expect(localOwners).toEqual(owners);
  });
});
