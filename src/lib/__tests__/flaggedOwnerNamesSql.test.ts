// scripts/sql/flagged-owner-names.sql: the read-only query the coordinator runs against production
// to get the names the privacy scan looks for. It must return every name the site hides by the
// owner-occupant flag and nothing else. Fictional owners only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { looseOwnerKeySql } from '../records/ownerPrivacy';
import { parseNamesFile } from '../privacyScan';
import { publicSiteDb, seedBuilding, seedParcelPrivacy } from './helpers/publicSite';
import { sqliteAvailable } from './helpers/sqliteD1';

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
    // Not flagged: a near spelling, an unflagged owner, and an owner with no privacy row.
    await seedBuilding(db, { id: 'b-3', address: '7 Fennimore Ct', parcel: '0900000003', owner: 'QUILLFEATHER MARGOT' });
    await seedParcelPrivacy(db, '0900000003', { ownerHidden: 0, smallBuilding: 1 });
    await seedBuilding(db, { id: 'b-4', address: '9 Fennimore Ct', parcel: '0900000004', owner: 'BRISTLECONE FAMILY TR' });

    const rows = (await db.prepare(BODY).all<{ owner: string }>()).results;
    const owners = rows.map((r) => r.owner);
    expect(owners).toEqual(expect.arrayContaining(['QUILLFEATHER MARGO', 'HOLLOWMERE TOBIAS']));
    expect(owners.some((o) => /MARGO J/i.test(o))).toBe(true);
    expect(owners.join('|')).not.toMatch(/MARGOT|BRISTLECONE/);
    expect(Object.keys(rows[0])).toEqual(['owner']);

    // The scan reads the wrangler --json shape of this output as it is.
    const wrangler = JSON.stringify([{ results: rows, success: true, meta: {} }]);
    expect(parseNamesFile(wrangler).sort()).toEqual([...new Set(owners.map((o) => o.trim()))].sort());
  });
});
