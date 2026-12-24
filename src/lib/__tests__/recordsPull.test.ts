import { describe, it, expect, vi } from 'vitest';
import { pullBuildingRecords } from '../records/pull';
import { getBuildingRecords, getRecordsViews } from '../records/query';
import type { BuildingRowForIdentity } from '../records/identity';
import { NO_QUERY, type AssessmentPayload, type FetchLike, type RecordsDb, type RecordsPreparedStatement } from '../records/types';
import { ASSESSOR_YEARS, FY2026_RESOURCE_ID } from '../records/sources/boston/assessor';
import { ENFORCEMENT_RESOURCE_ID } from '../records/sources/boston/enforcement';
import { PERMITS_RESOURCE_ID } from '../records/sources/boston/permits';
import { RENTSMART_RESOURCE_ID } from '../records/sources/boston/rentsmart';
import { sqliteAvailable, type TestD1Database } from './helpers/sqliteD1';
import { createRecordsTestDb, insertBuilding } from './helpers/recordsDb';
import { fixtureFetch } from './helpers/records/fixtureFetch';
import tarnwick2026 from './helpers/records/assessor-fy2026-tarnwick.json';
import enforcementTarnwick from './helpers/records/enforcement-tarnwick.json';
import rentsmartTarnwick from './helpers/records/rentsmart-tarnwick.json';
import permitsPositive from './helpers/records/permits-positive.json';

const suite = sqliteAvailable ? describe : describe.skip;

/** FY2025's assessor resource, kept literal so a change to ASSESSOR_YEARS surfaces here. */
const FY2025_RESOURCE_ID = '6b7e460e-33f6-4e61-80bc-1bef2e73ac54';

/** Every Boston source: six assessor years, permits, violations, enforcement, 311, RentSmart. */
const BOSTON_SOURCE_COUNT = 11;

const ADMIN_ID = 'admin-1';

/** errors.ts's MAX_ERROR_LENGTH, kept literal so a change to the budget surfaces here. */
const MAX_ERROR_LENGTH = 500;

/**
 * A statement that remembers what it was bound to. pull.ts's SQL is fully parameterized,
 * so which source a batch belongs to is only visible in the bindings, never in the SQL.
 */
class TrackingStatement implements RecordsPreparedStatement {
  values: unknown[] = [];

  constructor(private readonly inner: ReturnType<TestD1Database['prepare']>) {}

  bind(...values: unknown[]): this {
    this.inner.bind(...(values as never[]));
    this.values = values;
    return this;
  }

  first<T = unknown>(): Promise<T | null> {
    return this.inner.first<T>();
  }

  all<T = unknown>(): Promise<{ results: T[] }> {
    return this.inner.all<T>();
  }

  run(): Promise<{ success?: boolean; meta?: { changes?: number } }> {
    return this.inner.run();
  }
}

/** Wraps a test db so `batch` rejects — as a locked or unavailable D1 would — for the sources `failOn` picks out. */
class BatchFailingDb implements RecordsDb {
  constructor(
    private readonly db: TestD1Database,
    private readonly failOn: (boundValues: unknown[]) => boolean,
  ) {}

  prepare(sql: string): TrackingStatement {
    return new TrackingStatement(this.db.prepare(sql));
  }

  async batch(statements: RecordsPreparedStatement[]): Promise<unknown> {
    if (statements.some((s) => s instanceof TrackingStatement && this.failOn(s.values))) {
      throw new Error('D1_ERROR: database is locked');
    }
    return this.db.batch(statements as never);
  }
}

/**
 * record_pulls.triggered_by is a foreign key to users(id), and node:sqlite (like D1)
 * enforces it, so the admin who triggers a pull has to exist.
 */
async function createDbWithAdmin(): Promise<TestD1Database> {
  const db = createRecordsTestDb();
  await db.prepare('INSERT INTO users (id, email, is_admin) VALUES (?, ?, 1)').bind(ADMIN_ID, 'admin@example.com').run();
  return db;
}

async function loadBuilding(db: TestD1Database, id: string): Promise<BuildingRowForIdentity> {
  const row = await db
    .prepare('SELECT id, address, city, state, zip_code, parcel_id, sam_id FROM buildings WHERE id = ?')
    .bind(id)
    .first<BuildingRowForIdentity>();
  if (!row) throw new Error(`test building ${id} was not inserted`);
  return row;
}

async function recordCounts(db: TestD1Database, buildingId: string): Promise<Record<string, number>> {
  const rows = await db
    .prepare('SELECT kind, count(*) AS n FROM building_records WHERE building_id = ? GROUP BY kind ORDER BY kind')
    .bind(buildingId)
    .all<{ kind: string; n: number }>();
  return Object.fromEntries(rows.results.map((r) => [r.kind, r.n]));
}

async function recordKeys(db: TestD1Database, buildingId: string): Promise<Array<{ kind: string; source_key: string }>> {
  const rows = await db
    .prepare('SELECT kind, source_key FROM building_records WHERE building_id = ? ORDER BY kind, source_key')
    .bind(buildingId)
    .all<{ kind: string; source_key: string }>();
  return rows.results;
}

async function pullRowCount(db: TestD1Database, buildingId: string): Promise<number> {
  const row = await db
    .prepare('SELECT count(*) AS n FROM record_pulls WHERE building_id = ?')
    .bind(buildingId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

suite('pullBuildingRecords', () => {
  it('resolves a parcel, stores every source result, and learns the sam id', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db);
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([
      // The resolver and the FY2026 year query hit the same resource with different SQL.
      { resourceId: FY2026_RESOURCE_ID, sqlIncludes: 'NOT IN', records: tarnwick2026 },
      { resourceId: FY2026_RESOURCE_ID, sqlIncludes: '"PID" IN', records: tarnwick2026 },
      { resourceId: ENFORCEMENT_RESOURCE_ID, records: enforcementTarnwick },
      { resourceId: RENTSMART_RESOURCE_ID, records: rentsmartTarnwick },
    ]);

    const summary = await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    expect(summary.buildingId).toBe(buildingId);
    expect(summary.jurisdiction).toBe('boston');
    expect(summary.parcelId).toBe('2109417000');
    expect(summary.condominium).toBe(false);
    expect(summary.sources).toHaveLength(BOSTON_SOURCE_COUNT);

    const byLabel = (label: string) => summary.sources.find((s) => s.label === label);
    expect(byLabel('Property Assessment FY2026')).toMatchObject({ status: 'ok', rowCount: 1 });
    expect(byLabel('Property Assessment FY2025')).toMatchObject({ status: 'empty', rowCount: 0 });
    expect(byLabel('Public Works Code Enforcement')).toMatchObject({ status: 'ok', rowCount: 29 });
    expect(byLabel('Building and Property Violations')).toMatchObject({ status: 'empty', rowCount: 0 });
    expect(byLabel('RentSmart')).toMatchObject({ status: 'ok', rowCount: 2 });
    expect(byLabel('311 Service Requests')).toMatchObject({ status: 'empty', rowCount: 0 });

    const stored = await db
      .prepare('SELECT parcel_id, sam_id FROM buildings WHERE id = ?')
      .bind(buildingId)
      .first<{ parcel_id: string | null; sam_id: string | null }>();
    expect(stored).toEqual({ parcel_id: '2109417000', sam_id: '58344' });

    const pulls = await db
      .prepare('SELECT source_label, query, status, triggered_by FROM record_pulls WHERE building_id = ?')
      .bind(buildingId)
      .all<{ source_label: string; query: string; status: string; triggered_by: string | null }>();
    expect(pulls.results).toHaveLength(BOSTON_SOURCE_COUNT);
    expect(pulls.results.every((p) => p.triggered_by === ADMIN_ID)).toBe(true);
    const enforcementPull = pulls.results.find((p) => p.source_label === 'Public Works Code Enforcement');
    expect(enforcementPull?.query).toContain('TARNWICK');

    expect(await recordCounts(db, buildingId)).toEqual({ assessment: 1, enforcement_ticket: 29, rentsmart: 2 });
  });

  it('replaces rows on re-pull without one fiscal year clearing another', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);

    const firstFetch = fixtureFetch([
      { resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 },
      { resourceId: FY2025_RESOURCE_ID, sqlIncludes: '"PID" IN', records: tarnwick2026 },
      { resourceId: PERMITS_RESOURCE_ID, records: permitsPositive },
    ]);
    await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl: firstFetch });
    expect(await recordKeys(db, buildingId)).toEqual([
      { kind: 'assessment', source_key: 'FY2025' },
      { kind: 'assessment', source_key: 'FY2026' },
      { kind: 'permit', source_key: 'E123' },
      { kind: 'permit', source_key: 'SF437182' },
    ]);

    // FY2025 now returns nothing, and permits returns one of its two rows.
    const secondFetch = fixtureFetch([
      { resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 },
      { resourceId: PERMITS_RESOURCE_ID, records: [permitsPositive[0]] },
    ]);
    await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl: secondFetch });

    expect(await recordKeys(db, buildingId)).toEqual([
      { kind: 'assessment', source_key: 'FY2026' },
      { kind: 'permit', source_key: 'SF437182' },
    ]);
    expect(await pullRowCount(db, buildingId)).toBe(BOSTON_SOURCE_COUNT * 2);
  });

  it('keeps prior rows when a source fails and still runs the sources after it', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);

    const firstFetch = fixtureFetch([
      { resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 },
      { resourceId: PERMITS_RESOURCE_ID, records: permitsPositive },
    ]);
    await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl: firstFetch });
    expect((await recordCounts(db, buildingId)).permit).toBe(2);

    const secondFetch = fixtureFetch([
      { resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 },
      { resourceId: PERMITS_RESOURCE_ID, errorStatus: 503, errorMessage: 'upstream unavailable' },
    ]);
    const summary = await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl: secondFetch });

    const permits = summary.sources.find((s) => s.label === 'Approved Building Permits');
    expect(permits?.status).toBe('error');
    expect(permits?.error).toMatch(/503/);
    // RentSmart runs after permits, so an error above it must not stop the loop.
    expect(summary.sources.find((s) => s.label === 'RentSmart')).toMatchObject({ status: 'empty', rowCount: 0 });
    expect((await recordCounts(db, buildingId)).permit).toBe(2);

    const errorPull = await db
      .prepare("SELECT row_count, error_message, query FROM record_pulls WHERE building_id = ? AND source_id = ? AND status = 'error'")
      .bind(buildingId, PERMITS_RESOURCE_ID)
      .first<{ row_count: number; error_message: string; query: string }>();
    expect(errorPull?.row_count).toBe(0);
    expect(errorPull?.error_message).toMatch(/503/);
    // SourceError carries the SQL that failed; an error pull row is provenance too.
    expect(errorPull?.query).toContain(PERMITS_RESOURCE_ID);
  });

  it('stores "no query" when a source fails with something other than a SourceError', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    // ckanSql wraps anything the fetch itself throws in a SourceError, so the only route
    // into the non-SourceError branch is a throw after a successful response: CKAN
    // answering with `records` as an object makes ckanSql's `.slice` a plain TypeError.
    const base = fixtureFetch([{ resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 }]);
    const fetchImpl: FetchLike = async (input, init) =>
      input.includes(PERMITS_RESOURCE_ID)
        ? new Response(JSON.stringify({ success: true, result: { records: { notAnArray: true } } }), { status: 200 })
        : base(input, init);

    const summary = await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    const permits = summary.sources.find((s) => s.label === 'Approved Building Permits');
    expect(permits).toMatchObject({ status: 'error', rowCount: 0 });
    expect(permits?.error).toMatch(/not a function/);

    const errorPull = await db
      .prepare("SELECT query FROM record_pulls WHERE building_id = ? AND source_id = ? AND status = 'error'")
      .bind(buildingId, PERMITS_RESOURCE_ID)
      .first<{ query: string }>();
    expect(errorPull?.query).toBe(NO_QUERY);
  });

  it('truncates a long error message to the stored budget, ellipsis included', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    const base = fixtureFetch([]);
    const fetchImpl: FetchLike = async (input, init) => {
      if (input.includes(PERMITS_RESOURCE_ID)) throw new Error('y'.repeat(600));
      return base(input, init);
    };

    const summary = await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    const permits = summary.sources.find((s) => s.label === 'Approved Building Permits');
    expect(permits?.error).toHaveLength(MAX_ERROR_LENGTH);
    expect(permits?.error?.endsWith('…')).toBe(true);

    const errorPull = await db
      .prepare("SELECT error_message FROM record_pulls WHERE building_id = ? AND source_id = ? AND status = 'error'")
      .bind(buildingId, PERMITS_RESOURCE_ID)
      .first<{ error_message: string }>();
    expect(errorPull?.error_message).toHaveLength(MAX_ERROR_LENGTH);
    expect(errorPull?.error_message.endsWith('…')).toBe(true);
  });

  it('writes pull rows with no triggered_by when nobody triggered the pull', async () => {
    // No admin user exists: a scheduled Worker run (sub-project C) has none to point at.
    const db = createRecordsTestDb();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([{ resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 }]);

    const summary = await pullBuildingRecords(db, building, { triggeredBy: null, fetchImpl });

    expect(summary.sources).toHaveLength(BOSTON_SOURCE_COUNT);
    expect(summary.sources.find((s) => s.label === 'Property Assessment FY2026')).toMatchObject({ status: 'ok', rowCount: 1 });
    const unattributed = await db
      .prepare('SELECT count(*) AS n FROM record_pulls WHERE building_id = ? AND triggered_by IS NULL')
      .bind(buildingId)
      .first<{ n: number }>();
    expect(unattributed?.n).toBe(BOSTON_SOURCE_COUNT);
  });

  it('keeps a source’s prior rows when its write fails and still runs the sources after it', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([
      { resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 },
      { resourceId: PERMITS_RESOURCE_ID, records: permitsPositive },
      { resourceId: RENTSMART_RESOURCE_ID, records: rentsmartTarnwick },
    ]);
    await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });
    expect((await recordCounts(db, buildingId)).permit).toBe(2);

    // 'permit' is the kind bound to the permits source's delete and to each of its inserts.
    const failing = new BatchFailingDb(db, (values) => values.includes('permit'));
    const summary = await pullBuildingRecords(failing, building, { triggeredBy: ADMIN_ID, fetchImpl });

    const permits = summary.sources.find((s) => s.label === 'Approved Building Permits');
    expect(permits).toMatchObject({ status: 'error', rowCount: 0 });
    expect(permits?.error).toMatch(/Write failed/);
    // The batch rolled back, so the deletes never landed either.
    expect((await recordCounts(db, buildingId)).permit).toBe(2);
    // RentSmart runs after permits, so a failed write above it must not stop the loop.
    expect(summary.sources.find((s) => s.label === 'RentSmart')).toMatchObject({ status: 'ok', rowCount: 2 });

    const errorPull = await db
      .prepare("SELECT row_count, error_message, query FROM record_pulls WHERE building_id = ? AND source_id = ? AND status = 'error'")
      .bind(buildingId, PERMITS_RESOURCE_ID)
      .first<{ row_count: number; error_message: string; query: string }>();
    expect(errorPull?.row_count).toBe(0);
    expect(errorPull?.error_message).toMatch(/Write failed: D1_ERROR/);
    expect(errorPull?.query).toContain(PERMITS_RESOURCE_ID);
  });

  it('stores one row per source key when a source returns duplicates', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    // permits-positive.json repeats permit E123. building_records' UNIQUE
    // (building_id, kind, source_key) would fail the whole batch if it reached the inserts.
    const fetchImpl = fixtureFetch([{ resourceId: PERMITS_RESOURCE_ID, records: permitsPositive }]);

    const summary = await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    expect(summary.sources.find((s) => s.label === 'Approved Building Permits')).toMatchObject({ status: 'ok', rowCount: 2 });
    expect(await recordKeys(db, buildingId)).toEqual([
      { kind: 'permit', source_key: 'E123' },
      { kind: 'permit', source_key: 'SF437182' },
    ]);
  });

  it('clears an assessment year that has rolled off the assessor year list', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    // A year no source owns any more: nothing narrows a delete to FY2019, so without the
    // rollover cleanup this row would outlive every future pull.
    await db
      .prepare(
        "INSERT INTO record_pulls (id, building_id, jurisdiction, source_id, source_label, query, status, row_count) " +
          "VALUES ('pull-fy2019', ?, 'boston', 'legacy-fy2019', 'Property Assessment FY2019', 'archived', 'ok', 1)",
      )
      .bind(buildingId)
      .run();
    await db
      .prepare(
        "INSERT INTO building_records (id, building_id, pull_id, kind, source_key, payload) " +
          "VALUES ('rec-fy2019', ?, 'pull-fy2019', 'assessment', 'FY2019', '{}')",
      )
      .bind(buildingId)
      .run();

    const fetchImpl = fixtureFetch([{ resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 }]);
    await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    expect(await recordKeys(db, buildingId)).toEqual([{ kind: 'assessment', source_key: 'FY2026' }]);
  });

  it('does not touch the building updated_at when it stores a resolved parcel', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db);
    // updated_at means "an admin edited this building"; a pull is not an admin edit.
    await db.prepare('UPDATE buildings SET updated_at = 1 WHERE id = ?').bind(buildingId).run();
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([{ resourceId: FY2026_RESOURCE_ID, sqlIncludes: 'NOT IN', records: tarnwick2026 }]);

    const summary = await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    expect(summary.parcelId).toBe('2109417000');
    const stored = await db
      .prepare('SELECT parcel_id, updated_at FROM buildings WHERE id = ?')
      .bind(buildingId)
      .first<{ parcel_id: string | null; updated_at: number }>();
    expect(stored).toEqual({ parcel_id: '2109417000', updated_at: 1 });
  });

  it('records a condominium address as a flag, not a parcel', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { id: 'bldg-condo', address: '127 Tarnwick Pl, Boston, MA 02135' });
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([
      { resourceId: FY2026_RESOURCE_ID, sqlIncludes: 'NOT IN', records: [] },
      { resourceId: FY2026_RESOURCE_ID, sqlIncludes: 'count(*)', records: [{ n: 3 }] },
    ]);

    const summary = await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    expect(summary.parcelId).toBeNull();
    expect(summary.condominium).toBe(true);
    expect(summary.sources.find((s) => s.label === 'Property Assessment FY2025')).toMatchObject({ status: 'empty', rowCount: 0 });

    const stored = await db.prepare('SELECT parcel_id FROM buildings WHERE id = ?').bind(buildingId).first<{ parcel_id: string | null }>();
    expect(stored?.parcel_id).toBeNull();

    const records = await db
      .prepare('SELECT kind, source_key, payload FROM building_records WHERE building_id = ?')
      .bind(buildingId)
      .all<{ kind: string; source_key: string; payload: string }>();
    expect(records.results).toHaveLength(1);
    expect(records.results[0]).toMatchObject({ kind: 'assessment', source_key: 'FY2026' });
    const payload = JSON.parse(records.results[0].payload) as AssessmentPayload;
    expect(payload.condominium).toBe(true);
    expect(payload.owner).toBeNull();
  });

  it('fails every source with one message when the address matches several parcels', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db);
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([
      {
        resourceId: FY2026_RESOURCE_ID,
        sqlIncludes: 'NOT IN',
        records: [
          { ...tarnwick2026[0], PID: '2109417000' },
          { ...tarnwick2026[0], PID: '2109418000' },
        ],
      },
    ]);

    const summary = await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    expect(summary.parcelId).toBeNull();
    expect(summary.sources).toHaveLength(BOSTON_SOURCE_COUNT);
    expect(summary.sources.every((s) => s.status === 'error')).toBe(true);
    expect(summary.sources[0].error).toMatch(/2 parcels match/);
    expect(await recordCounts(db, buildingId)).toEqual({});
    expect(await pullRowCount(db, buildingId)).toBe(BOSTON_SOURCE_COUNT);
  });

  it('does nothing for a city with no jurisdiction', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, {
      id: 'bldg-newhaven',
      address: '12 Chapel St, New Haven, CT',
      city: 'New Haven',
      zip_code: '06510',
    });
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([]);

    const summary = await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    expect(summary).toEqual({ buildingId, jurisdiction: 'none', parcelId: null, condominium: false, sources: [] });
    expect(fetchImpl.calls).toHaveLength(0);
    expect(await pullRowCount(db, buildingId)).toBe(0);
  });

  it('stamps the correction id on every pull row', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([{ resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 }]);

    await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, correctionId: 'corr-9', fetchImpl });

    const pulls = await db
      .prepare('SELECT correction_id FROM record_pulls WHERE building_id = ?')
      .bind(buildingId)
      .all<{ correction_id: string | null }>();
    expect(pulls.results).toHaveLength(BOSTON_SOURCE_COUNT);
    expect(pulls.results.every((p) => p.correction_id === 'corr-9')).toBe(true);
  });

  // The correction resolve gate reads one re-pull as the rows that share its latest
  // retrieved_at, so a pull binds the second it started on every row it writes. This test
  // pins that binding and fails if rows go back to the column default. It does not replay
  // the CI split of 2026-10-27: node:sqlite's unixepoch() reads the real clock, which a fake
  // Date does not move, so under the old default every row here shared one real second and
  // the test failed only because that second was not the faked one.
  it('stamps every pull row with the second the pull started, even when its sources run past it', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    const routes = fixtureFetch([
      { resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 },
      { resourceId: PERMITS_RESOURCE_ID, errorStatus: 503, errorMessage: 'source unavailable' },
    ]);
    // A millisecond before a second turns over, and every answer comes a second after the last.
    const startedAt = Date.UTC(2027, 0, 4, 12, 0, 0, 999);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(startedAt);
      const fetchImpl: FetchLike = async (input, init) => {
        vi.setSystemTime(Date.now() + 1000);
        return routes(input, init);
      };
      await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });
    } finally {
      vi.useRealTimers();
    }

    const rows = await db
      .prepare('SELECT status, retrieved_at FROM record_pulls WHERE building_id = ?')
      .bind(buildingId)
      .all<{ status: string; retrieved_at: number }>();
    expect(rows.results).toHaveLength(BOSTON_SOURCE_COUNT);
    // Every kind of row the pull writes: a stored result, an empty one and a failed source.
    expect(new Set(rows.results.map((row) => row.status))).toEqual(new Set(['ok', 'empty', 'error']));
    expect(new Set(rows.results.map((row) => row.retrieved_at))).toEqual(new Set([Math.floor(startedAt / 1000)]));
  });

  // Two pulls of one building can overlap: the queue Worker checks no debounce, so an admin
  // pull or a correction re-pull can start while a queue pull is still waiting on a slow
  // feed. Each pull stamps its rows with the second it started, so the stamps do not say
  // which answer came in last, and the panel has to show the one that did.
  it('shows the answer written last when two pulls of one building overlap', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    let reachPermits!: () => void;
    const slowPullAtPermits = new Promise<void>((resolve) => (reachPermits = resolve));
    let answerPermits!: () => void;
    const permitsAnswered = new Promise<void>((resolve) => (answerPermits = resolve));
    const slowRoutes = fixtureFetch([
      { resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 },
      { resourceId: PERMITS_RESOURCE_ID, records: permitsPositive },
    ]);
    const slowFetch: FetchLike = async (input, init) => {
      if (input.includes(PERMITS_RESOURCE_ID)) {
        reachPermits();
        await permitsAnswered;
      }
      return slowRoutes(input, init);
    };
    const fastFetch = fixtureFetch([
      { resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 },
      { resourceId: PERMITS_RESOURCE_ID, errorStatus: 503, errorMessage: 'source unavailable' },
    ]);
    const startedAt = Date.UTC(2027, 0, 4, 12, 0, 0);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(startedAt);
      // The queue pull starts first and stalls on permits.
      const queuePull = pullBuildingRecords(db, building, { triggeredBy: null, triggerReason: 'queue:refresh', fetchImpl: slowFetch });
      await slowPullAtPermits;
      // Five seconds later an admin pull runs start to finish and permits fails for it.
      vi.setSystemTime(startedAt + 5000);
      await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl: fastFetch });
      // Then the queue pull's permits answer arrives and is written, after the failure.
      answerPermits();
      await queuePull;
    } finally {
      vi.useRealTimers();
    }

    const view = await getBuildingRecords(db, buildingId);
    expect(view!.sources[PERMITS_RESOURCE_ID]).toMatchObject({ status: 'ok', errorMessage: null, retrievedAt: Math.floor(startedAt / 1000) });
    // The panel's "pulled" date is still the newest pull's start.
    expect(view!.pulledAt).toBe(Math.floor(startedAt / 1000) + 5);
    // The owner list reads many buildings in one statement and has to agree with the panel.
    const views = await getRecordsViews(db, [buildingId], []);
    expect(views.get(buildingId)!.sources).toEqual(view!.sources);
  });

  it('writes the trigger reason on every pull row and leaves triggered_by null for a non-admin pull', async () => {
    const db = createRecordsTestDb();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([{ resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 }]);

    await pullBuildingRecords(db, building, { triggeredBy: null, triggerReason: 'queue:fill', fetchImpl });

    const rows = await db
      .prepare('SELECT DISTINCT trigger_reason, triggered_by FROM record_pulls WHERE building_id = ?')
      .bind(buildingId)
      .all<{ trigger_reason: string | null; triggered_by: string | null }>();
    expect(rows.results).toEqual([{ trigger_reason: 'queue:fill', triggered_by: null }]);
  });

  it('defaults trigger_reason to admin when an admin id is given and no reason is', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([{ resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 }]);

    await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    const rows = await db
      .prepare('SELECT DISTINCT trigger_reason FROM record_pulls WHERE building_id = ?')
      .bind(buildingId)
      .all<{ trigger_reason: string | null }>();
    expect(rows.results).toEqual([{ trigger_reason: 'admin' }]);
  });

  // The whole provenance tuple, not one column at a time: every value pull.ts binds into
  // record_pulls has to be right at once, and a column silently dropped from PULL_INSERT_SQL
  // would still pass the per-column assertions above. `id`, `query` and `retrieved_at` are
  // left out — a uuid, a long SQL string, and a clock.
  it('stamps the whole provenance tuple on a correction re-pull', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { parcel_id: '2109417000' });
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([{ resourceId: FY2026_RESOURCE_ID, records: tarnwick2026 }]);
    const currentYear = ASSESSOR_YEARS[0];

    await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });
    await pullBuildingRecords(db, building, {
      triggeredBy: ADMIN_ID,
      triggerReason: 'correction',
      correctionId: 'corr-1',
      fetchImpl,
    });

    const row = await db
      .prepare(
        'SELECT building_id, jurisdiction, source_id, source_label, status, row_count, error_message, ' +
          'triggered_by, correction_id, trigger_reason FROM record_pulls ' +
          'WHERE building_id = ? AND source_id = ? AND correction_id = ?',
      )
      .bind(buildingId, currentYear.resourceId, 'corr-1')
      .first<Record<string, unknown>>();

    expect(row).toEqual({
      building_id: buildingId,
      jurisdiction: 'boston',
      source_id: currentYear.resourceId,
      source_label: `Property Assessment ${currentYear.fiscalYear}`,
      status: 'ok',
      row_count: 1,
      error_message: null,
      triggered_by: ADMIN_ID,
      correction_id: 'corr-1',
      trigger_reason: 'correction',
    });
  });

  it('reports an unparseable address as a resolution error instead of throwing', async () => {
    const db = await createDbWithAdmin();
    const buildingId = await insertBuilding(db, { id: 'bldg-noaddr', address: 'Tarnwick Place' });
    const building = await loadBuilding(db, buildingId);
    const fetchImpl = fixtureFetch([]);

    const summary = await pullBuildingRecords(db, building, { triggeredBy: ADMIN_ID, fetchImpl });

    expect(summary.sources).toHaveLength(BOSTON_SOURCE_COUNT);
    expect(summary.sources.every((s) => s.status === 'error')).toBe(true);
    expect(summary.sources[0].error).toMatch(/parse/i);
    expect(fetchImpl.calls).toHaveLength(0);
    expect(await pullRowCount(db, buildingId)).toBe(BOSTON_SOURCE_COUNT);
    expect(await recordCounts(db, buildingId)).toEqual({});
  });
});
