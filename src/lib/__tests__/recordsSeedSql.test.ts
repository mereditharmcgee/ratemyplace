import { describe, expect, it } from 'vitest';
import { FY2026_RESOURCE_ID } from '../records/sources/boston/assessor';
import { SEED_TRIGGER_REASON, lit, seedStatements } from '../records/seed/sql';
import { getBuildingRecords } from '../records/query';
import type { ExistingBuilding, SeedBuilding } from '../records/seed/types';
import { createRecordsTestDb, insertBuilding } from './helpers/recordsDb';

const parcel: SeedBuilding = {
  parcelId: '2109417000', address: "52-68 O'Tarnwick Place", streetKey: 'TARNWICK PL', numLo: 52, numHi: 68, neighborhood: 'Brighton', zip: '02135',
  unitCount: 12, yearBuilt: 1948, buildingType: 'apartment', latitude: 42.33318, longitude: -71.15748, samId: '58344',
  assessment: {
    fiscalYear: 'FY2026', parcelId: '2109417000', owner: "O'BRIEN LLC", mailAddressee: null, mailStreet: '1 Main St', mailCity: 'Boston', mailState: 'MA', mailZip: '02135',
    landUse: 'A', landUseDescription: 'APT 7-30 UNITS', yearBuilt: 1948, yearRemodel: null, grossArea: 12000, livingArea: 10000,
    residentialUnits: 12, commercialUnits: 0, totalValue: 3500000, landValue: 1000000, buildingValue: 2500000, condominium: false,
  },
};

async function apply(db: ReturnType<typeof createRecordsTestDb>, statements: string[]): Promise<void> {
  for (const sql of statements) await db.prepare(sql).run();
}

describe('lit', () => {
  it('doubles single quotes and renders null', () => {
    expect(lit("O'Brien")).toBe("'O''Brien'");
    expect(lit(null)).toBe('NULL');
    expect(lit(12)).toBe('12');
    expect(() => lit(Number.NaN)).toThrow();
  });
  it('refuses a control character, which a statement file has no way to escape', () => {
    expect(() => lit('two\nlines')).toThrow(/control character/i);
    expect(() => lit(`a${String.fromCharCode(0)}b`)).toThrow(/control character/i);
    expect(() => lit(`a${String.fromCharCode(9)}b`)).toThrow(/control character/i);
    expect(lit('tab-free ASCII ~')).toBe("'tab-free ASCII ~'");
  });
  it('refuses a value that is neither a string nor a number', () => {
    expect(() => lit(true as unknown as string)).toThrow(/boolean/);
    expect(() => lit({ a: 1 } as unknown as string)).toThrow(/object/);
  });
});

describe('seedStatements', () => {
  it('creates a seeded building, its assessor pull, and its assessment record', async () => {
    const db = createRecordsTestDb();
    const statements = seedStatements({ created: [{ parcel, slug: '52-68-otarnwick-place-boston' }], matched: [] });
    expect(statements).toHaveLength(3);
    await apply(db, statements);
    const b = await db.prepare("SELECT id, address, slug, city, neighborhood, zip_code, source, parcel_id, sam_id, street_key, st_num_lo, st_num_hi, unit_count, year_built, building_type, latitude FROM buildings WHERE parcel_id = '2109417000'").first<Record<string, unknown>>();
    expect(b).toMatchObject({ id: 'seed-2109417000', address: "52-68 O'Tarnwick Place", slug: '52-68-otarnwick-place-boston', city: 'Boston', neighborhood: 'Brighton', zip_code: '02135', source: 'seed', sam_id: '58344', street_key: 'TARNWICK PL', st_num_lo: 52, st_num_hi: 68, unit_count: 12, year_built: 1948, building_type: 'apartment', latitude: 42.33318 });
    const pull = await db.prepare("SELECT id, source_id, source_label, status, row_count, triggered_by, trigger_reason FROM record_pulls WHERE building_id = 'seed-2109417000'").first<Record<string, unknown>>();
    expect(pull).toMatchObject({ id: 'seed-FY2026-2109417000', source_id: FY2026_RESOURCE_ID, source_label: 'Property Assessment FY2026', status: 'ok', row_count: 1, triggered_by: null, trigger_reason: SEED_TRIGGER_REASON });
    const record = await db.prepare("SELECT kind, source_key, payload FROM building_records WHERE building_id = 'seed-2109417000'").first<{ kind: string; source_key: string; payload: string }>();
    expect(record?.kind).toBe('assessment');
    expect(record?.source_key).toBe('FY2026');
    expect(JSON.parse(record!.payload).owner).toBe("O'BRIEN LLC");
  });

  it('is idempotent and updates assessor fields without touching address or slug on re-run', async () => {
    const db = createRecordsTestDb();
    await apply(db, seedStatements({ created: [{ parcel, slug: 'first-slug' }], matched: [] }));
    const again = { ...parcel, address: 'renamed', unitCount: 13, assessment: { ...parcel.assessment, totalValue: 1 } };
    await apply(db, seedStatements({ created: [{ parcel: again, slug: 'second-slug' }], matched: [] }));
    const b = await db.prepare("SELECT address, slug, unit_count FROM buildings WHERE id = 'seed-2109417000'").first<Record<string, unknown>>();
    expect(b).toEqual({ address: "52-68 O'Tarnwick Place", slug: 'first-slug', unit_count: 13 });
    const pulls = await db.prepare("SELECT COUNT(*) AS n FROM record_pulls WHERE building_id = 'seed-2109417000'").first<{ n: number }>();
    expect(pulls?.n).toBe(1);
    const record = await db.prepare("SELECT payload FROM building_records WHERE building_id = 'seed-2109417000'").first<{ payload: string }>();
    expect(JSON.parse(record!.payload).totalValue).toBe(1);
  });

  it('updates a matched existing building in place and gives it provenance', async () => {
    const db = createRecordsTestDb();
    const id = await insertBuilding(db, { id: 'b1', address: '52 Tarnwick Pl' });
    // The helper writes no coordinate, so the COALESCE in the UPDATE takes the parcel's.
    const building: ExistingBuilding = { id, address: '52 Tarnwick Pl', slug: 'b1', parcel_id: null, latitude: 1, longitude: 2, zip_code: '02135' };
    const statements = seedStatements({ created: [], matched: [{ building, parcel }] });
    await apply(db, statements);
    const b = await db.prepare("SELECT address, parcel_id, sam_id, street_key, st_num_lo, st_num_hi, latitude, longitude, source FROM buildings WHERE id = 'b1'").first<Record<string, unknown>>();
    expect(b).toEqual({ address: '52 Tarnwick Pl', parcel_id: '2109417000', sam_id: '58344', street_key: 'TARNWICK PL', st_num_lo: 52, st_num_hi: 52, latitude: 42.33318, longitude: -71.15748, source: 'user' });
    const pull = await db.prepare("SELECT id FROM record_pulls WHERE building_id = 'b1'").first<{ id: string }>();
    expect(pull?.id).toBe('seed-FY2026-b1');
  });

  it('leaves a matched row alone when it has since been given a different parcel id', async () => {
    const db = createRecordsTestDb();
    // The plan was computed against a row with no parcel; someone set one before it applied.
    const id = await insertBuilding(db, { id: 'b1', address: '52 Tarnwick Pl', parcel_id: '9999999999' });
    const building: ExistingBuilding = { id, address: '52 Tarnwick Pl', slug: 'b1', parcel_id: null, latitude: null, longitude: null, zip_code: '02135' };
    await apply(db, seedStatements({ created: [], matched: [{ building, parcel }] }));
    const b = await db.prepare("SELECT parcel_id, street_key, sam_id, unit_count FROM buildings WHERE id = 'b1'").first<Record<string, unknown>>();
    expect(b).toEqual({ parcel_id: '9999999999', street_key: null, sam_id: null, unit_count: null });
  });

  it('re-seeds a matched building without duplicating its pull, refreshing the as-of date', async () => {
    const db = createRecordsTestDb();
    const id = await insertBuilding(db, { id: 'b1', address: '52 Tarnwick Pl', slug: 'fifty-two-tarnwick' });
    const building: ExistingBuilding = { id, address: '52 Tarnwick Pl', slug: 'fifty-two-tarnwick', parcel_id: null, latitude: null, longitude: null, zip_code: '02135' };
    await apply(db, seedStatements({ created: [], matched: [{ building, parcel }] }));
    await db.prepare("UPDATE record_pulls SET retrieved_at = 100 WHERE building_id = 'b1'").run();

    const again = { ...parcel, unitCount: 13, assessment: { ...parcel.assessment, totalValue: 42 } };
    await apply(db, seedStatements({ created: [], matched: [{ building, parcel: again }] }));

    const b = await db.prepare("SELECT address, slug, source, unit_count FROM buildings WHERE id = 'b1'").first<Record<string, unknown>>();
    expect(b).toEqual({ address: '52 Tarnwick Pl', slug: 'fifty-two-tarnwick', source: 'user', unit_count: 13 });
    const pulls = await db.prepare("SELECT COUNT(*) AS n, MIN(retrieved_at) AS at FROM record_pulls WHERE building_id = 'b1'").first<{ n: number; at: number }>();
    expect(pulls?.n).toBe(1);
    // Not just "moved past 100": the re-stamp has to be now, so a pull row that only
    // nudged forward would still fail this.
    expect(pulls!.at).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) - 60);
    const records = await db.prepare("SELECT COUNT(*) AS n FROM building_records WHERE building_id = 'b1'").first<{ n: number }>();
    expect(records?.n).toBe(1);
    const record = await db.prepare("SELECT payload FROM building_records WHERE building_id = 'b1'").first<{ payload: string }>();
    expect(JSON.parse(record!.payload).totalValue).toBe(42);
  });

  // The panel shows each source's last-written pull row. A re-seed updates its pull row in
  // place instead of inserting one, and it has to count as written when it ran, so a live
  // pull of the same assessor year from before it does not stay on top.
  it('makes a re-seed the latest answer for its assessor year, after a live pull of that year', async () => {
    const db = createRecordsTestDb();
    const id = await insertBuilding(db, { id: 'b1', address: '52 Tarnwick Pl', slug: 'fifty-two-tarnwick' });
    const building: ExistingBuilding = { id, address: '52 Tarnwick Pl', slug: 'fifty-two-tarnwick', parcel_id: null, latitude: null, longitude: null, zip_code: '02135' };
    await apply(db, seedStatements({ created: [], matched: [{ building, parcel }] }));
    await db.prepare("UPDATE record_pulls SET retrieved_at = 100 WHERE building_id = 'b1'").run();
    // A live pull of the same year after the seed, which failed for that year.
    await db
      .prepare(
        'INSERT INTO record_pulls (id, building_id, jurisdiction, source_id, source_label, query, status, row_count, error_message, triggered_by, correction_id, trigger_reason, retrieved_at) ' +
          "VALUES ('live-pull', 'b1', 'boston', ?, 'Property Assessment FY2026', 'live query', 'error', 0, 'HTTP 503', NULL, NULL, 'queue:refresh', 200)",
      )
      .bind(FY2026_RESOURCE_ID)
      .run();

    await apply(db, seedStatements({ created: [], matched: [{ building, parcel }] }));

    const view = await getBuildingRecords(db, 'b1');
    expect(view!.sources[FY2026_RESOURCE_ID]).toMatchObject({ status: 'ok', errorMessage: null });
    expect(view!.sources[FY2026_RESOURCE_ID].retrievedAt).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) - 60);
  });

  it('keeps what the building already knows about itself and refreshes what the assessor owns', async () => {
    const db = createRecordsTestDb();
    const id = await insertBuilding(db, { id: 'b1', address: '52 Tarnwick Pl', zip_code: '02134' });
    await db
      .prepare("UPDATE buildings SET latitude = 1.5, longitude = -2.5, sam_id = 'user-sam', neighborhood = 'Allston', year_built = 1900, unit_count = 2, building_type = 'two_family' WHERE id = 'b1'")
      .run();
    const building: ExistingBuilding = { id, address: '52 Tarnwick Pl', slug: 'b1', parcel_id: null, latitude: 1.5, longitude: -2.5, zip_code: '02134' };
    await apply(db, seedStatements({ created: [], matched: [{ building, parcel }] }));
    const b = await db.prepare("SELECT latitude, longitude, sam_id, neighborhood, zip_code, year_built, unit_count, building_type, street_key FROM buildings WHERE id = 'b1'").first<Record<string, unknown>>();
    expect(b).toEqual({
      latitude: 1.5, longitude: -2.5, sam_id: 'user-sam', neighborhood: 'Allston', zip_code: '02134',
      year_built: 1948, unit_count: 12, building_type: 'apartment', street_key: 'TARNWICK PL',
    });
  });

  it('keeps a seeded row s own coordinate and neighborhood on re-seed, and refreshes the rest', async () => {
    const db = createRecordsTestDb();
    await apply(db, seedStatements({ created: [{ parcel, slug: 'first-slug' }], matched: [] }));
    const moved = {
      ...parcel, latitude: 0.5, longitude: 0.5, samId: 'other-sam', neighborhood: 'Roxbury', zip: '02119',
      yearBuilt: 1930, unitCount: 14, buildingType: 'three_family',
    };
    await apply(db, seedStatements({ created: [{ parcel: moved, slug: 'second-slug' }], matched: [] }));
    const b = await db.prepare("SELECT latitude, longitude, sam_id, neighborhood, zip_code, year_built, unit_count, building_type, street_key FROM buildings WHERE id = 'seed-2109417000'").first<Record<string, unknown>>();
    expect(b).toEqual({
      latitude: 42.33318, longitude: -71.15748, sam_id: '58344', neighborhood: 'Brighton', zip_code: '02135',
      year_built: 1930, unit_count: 14, building_type: 'three_family', street_key: 'TARNWICK PL',
    });
  });
});
