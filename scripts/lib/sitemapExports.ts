// The production rows scripts/sitemap-lastmod-sql.ts (and scripts/flagged-owner-names.ts) need,
// read from the files the coordinator saves with `wrangler d1 execute --remote --json --command`
// running scripts/sql/sitemap-lastmod/<table>.sql (never `--file`: see src/lib/wranglerJson.ts),
// loaded into an in-memory SQLite database so the site's own functions run against them
// unchanged. building_owners, parcel_privacy and landlords name people: the files stay private
// and nothing here prints a value from them.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { wranglerJsonRows } from '../../src/lib/wranglerJson';
import type { RecordsDb } from '../../src/lib/records/types';

/** Each export: its columns, in the order the SELECT in scripts/sql/sitemap-lastmod/ names them. */
export const EXPORT_COLUMNS = {
  buildings: ['id', 'slug', 'parcel_id', 'landlord_id'],
  building_owners: ['building_id', 'fiscal_year', 'parcel_id', 'owner', 'owner_key', 'is_entity', 'residential'],
  parcel_privacy: ['parcel_id', 'owner_hidden', 'small_building', 'owner_key', 'snapshot'],
  reviews: ['building_id', 'status'],
  landlords: ['id', 'slug', 'name'],
  building_records: ['building_id', 'kind'],
} as const;
export type ExportTable = keyof typeof EXPORT_COLUMNS;
export const EXPORT_TABLES = Object.keys(EXPORT_COLUMNS) as ExportTable[];

/**
 * Each export's key: its rows are unique on it and ordered by it, so a result saved in
 * LIMIT/OFFSET parts can neither skip nor repeat a row.
 */
export const EXPORT_ORDER: Record<ExportTable, string> = {
  buildings: 'id',
  building_owners: 'building_id',
  parcel_privacy: 'parcel_id',
  reviews: 'building_id',
  landlords: 'id',
  building_records: 'building_id',
};

/** The filters: approved reviews, and assessment records (the records panel's owner line). */
const EXPORT_WHERE: Partial<Record<ExportTable, string>> = {
  reviews: "status = 'approved'",
  building_records: "kind = 'assessment'",
};

/** The read-only SELECT for one export (what scripts/sql/sitemap-lastmod/<table>.sql holds). */
export function exportSelect(table: ExportTable): string {
  const where = EXPORT_WHERE[table] ? ` WHERE ${EXPORT_WHERE[table]}` : '';
  const distinct = EXPORT_WHERE[table] ? 'DISTINCT ' : '';
  return `SELECT ${distinct}${EXPORT_COLUMNS[table].join(', ')} FROM ${table}${where} ORDER BY ${EXPORT_ORDER[table]};`;
}

export type ExportRows = Partial<Record<ExportTable, Array<Record<string, unknown>>>>;

/**
 * Rows from saved `--json` texts, checked for every column the table needs. `wrangler --json`
 * can render a SQL NULL as the string "null" (scripts/lib/wranglerD1.ts `foldNullStrings`), and
 * a "null" owner key or parcel would be read as a real one, so the string folds back to null.
 */
export function exportRowsFromTexts(texts: Partial<Record<ExportTable, string[]>>): ExportRows {
  const out: ExportRows = {};
  for (const table of Object.keys(texts) as ExportTable[]) {
    if (!texts[table] || texts[table].length === 0) throw new Error(`no export file for ${table}`);
    const rows: Array<Record<string, unknown>> = [];
    for (const text of texts[table]) {
      for (const row of wranglerJsonRows(text, `the ${table} export`)) {
        if (row === null || typeof row !== 'object' || Array.isArray(row)) throw new Error(`the ${table} export holds a row that is not an object`);
        const record = row as Record<string, unknown>;
        for (const column of EXPORT_COLUMNS[table]) {
          if (!(column in record)) throw new Error(`the ${table} export has no ${column} column`);
        }
        rows.push(Object.fromEntries(Object.entries(record).map(([k, v]) => [k, v === 'null' ? null : v])));
      }
    }
    out[table] = rows;
  }
  return out;
}

/** `<table>.json`, or parts `<table>.1.json`, `<table>.2.json`, ... (a result split with LIMIT/OFFSET). */
export function readExportDir(dir: string, tables: readonly ExportTable[] = EXPORT_TABLES): ExportRows {
  const files = readdirSync(dir);
  const texts: Partial<Record<ExportTable, string[]>> = {};
  for (const table of tables) {
    const pattern = new RegExp(`^${table}(\\.\\d+)?\\.json$`);
    texts[table] = files
      .filter((f) => pattern.test(f))
      .sort()
      .map((f) => readFileSync(join(dir, f), 'utf8'));
  }
  return exportRowsFromTexts(texts);
}

type SqlValue = string | number | null;

interface SQLiteStatement {
  get(...values: SqlValue[]): unknown;
  all(...values: SqlValue[]): unknown[];
  run(...values: SqlValue[]): { changes?: number | bigint };
}

interface SQLiteDatabase {
  prepare(sql: string): SQLiteStatement;
  exec(sql: string): void;
}

/** The slice of D1 the site's read functions use, over node:sqlite. */
class LocalStatement {
  private values: SqlValue[] = [];
  constructor(
    private readonly database: SQLiteDatabase,
    private readonly sql: string,
  ) {}
  bind(...values: SqlValue[]): this {
    this.values = values;
    return this;
  }
  async first<T>(): Promise<T | null> {
    return ((this.database.prepare(this.sql).get(...this.values) as T | undefined) ?? null);
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.database.prepare(this.sql).all(...this.values) as T[] };
  }
  async run(): Promise<{ success: boolean; meta: { changes: number } }> {
    const info = this.database.prepare(this.sql).run(...this.values);
    return { success: true, meta: { changes: Number(info.changes ?? 0) } };
  }
}

class LocalDb {
  constructor(private readonly database: SQLiteDatabase) {}
  prepare(sql: string): LocalStatement {
    return new LocalStatement(this.database, sql);
  }
  async batch(statements: LocalStatement[]): Promise<unknown> {
    const out = [];
    for (const statement of statements) out.push(await statement.run());
    return out;
  }
}

function value(v: unknown): SqlValue {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return String(v);
}

/**
 * An in-memory database holding the exports: the columns the site's readers touch on
 * `buildings`, `reviews` and `landlords`, and `building_owners` and `parcel_privacy` built by
 * their own migrations (0034, 0040), so the indexes the flag queries seek exist here too.
 */
export function localDbFromExports(rows: ExportRows, repoRoot: string): RecordsDb {
  const require = createRequire(import.meta.url);
  const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (path: string) => SQLiteDatabase };
  const database = new DatabaseSync(':memory:');
  // A copy for reading, loaded table by table (and sometimes without buildings at all, for
  // scripts/flagged-owner-names.ts), so building_owners' REFERENCES buildings is not enforced.
  database.exec('PRAGMA foreign_keys = OFF');
  database.exec(`
    CREATE TABLE buildings (id TEXT PRIMARY KEY, slug TEXT, parcel_id TEXT, landlord_id TEXT);
    CREATE TABLE reviews (building_id TEXT NOT NULL, status TEXT NOT NULL);
    CREATE INDEX idx_reviews_building_status ON reviews(building_id, status);
    CREATE TABLE landlords (id TEXT PRIMARY KEY, slug TEXT, name TEXT);
    CREATE INDEX idx_buildings_landlord ON buildings(landlord_id);
    CREATE TABLE building_records (building_id TEXT NOT NULL, kind TEXT NOT NULL);
    CREATE INDEX idx_building_records_building_kind ON building_records(building_id, kind);
  `);
  for (const file of ['0034_building_owners.sql', '0040_parcel_privacy.sql']) {
    database.exec(readFileSync(join(repoRoot, 'migrations', file), 'utf8'));
  }
  database.exec('BEGIN');
  for (const table of EXPORT_TABLES) {
    const columns = EXPORT_COLUMNS[table];
    const insert = database.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`);
    for (const row of rows[table] ?? []) insert.run(...columns.map((c) => value(row[c])));
  }
  database.exec('COMMIT');
  return new LocalDb(database) as unknown as RecordsDb;
}
