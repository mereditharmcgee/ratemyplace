// D1's own SQLite engine for tests: workerd, through Miniflare, the engine `wrangler dev` and
// the e2e run use locally. node:sqlite (`sqliteD1.ts`) allows an expression tree 1000 deep and
// 500 terms in a compound SELECT; D1 allows 100 and 5, and it refuses some functions
// (sqlite_version) outright. A statement that is fine on node:sqlite can fail on every
// production request, which is how the owner of record list and landlord search's owner names
// went dark in December 2026 (`Expression tree is too large (maximum depth 100)`). Tests that
// must prove a statement runs on D1 use this instead of, or as well as, node:sqlite.
//
// Miniflare ships with wrangler, which @astrojs/cloudflare depends on, at the version the
// lockfile pins. The database lives in memory and goes away with `dispose`.
import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';
import { Miniflare } from 'miniflare';
import type { RecordsDb, RecordsPreparedStatement } from '../../records/types';
import { schemaDb } from './migratedDb';
import type { TestD1Database } from './sqliteD1';

export interface RealD1 {
  /** The D1 binding, as a Worker would see it. */
  db: D1Database;
  dispose(): Promise<void>;
}

/**
 * A fresh D1 database carrying every migration's schema. The schema is read off a node:sqlite
 * database built from `migrations/` (`schemaDb`), one CREATE per object, so the two engines
 * hold the same tables, indexes, triggers and views.
 */
export async function startRealD1(): Promise<RealD1> {
  const mf = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response(null, { status: 204 }); } };',
    d1Databases: { DB: 'real-d1-test' },
  });
  try {
    const db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const objects = await schemaDb()
      .prepare(
        "SELECT type, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' " +
          "ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, rowid",
      )
      .all<{ type: string; sql: string }>();
    await db.batch(objects.results.map((o) => db.prepare(o.sql)));
    return { db, dispose: () => mf.dispose() };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

/**
 * How many parameters `sql` takes: each `?` and each `?NNN` (by its highest number) outside
 * string literals, quoted identifiers and comments. D1 refuses a statement bound with the
 * wrong count, so the depth check below has to bind exactly this many.
 */
export function parameterCount(sql: string): number {
  let anonymous = 0;
  let highest = 0;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (c === "'" || c === '"' || c === '`') {
      const end = sql.indexOf(c, i + 1);
      i = end < 0 ? sql.length : end;
    } else if (c === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      i = end < 0 ? sql.length : end;
    } else if (c === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      i = end < 0 ? sql.length : end + 1;
    } else if (c === '?') {
      const digits = /^\d+/.exec(sql.slice(i + 1));
      if (digits) {
        highest = Math.max(highest, Number(digits[0]));
        i += digits[0].length;
      } else {
        anonymous += 1;
      }
    }
  }
  return Math.max(anonymous, highest);
}

/**
 * Compiles `sql` on D1 without running it (EXPLAIN), every parameter bound to NULL. Null when
 * D1 accepts the statement, else D1's error message: expression depth, compound terms,
 * unknown columns, refused functions all surface here.
 */
export async function d1CompileError(db: D1Database, sql: string): Promise<string | null> {
  try {
    const binds = Array.from({ length: parameterCount(sql) }, () => null);
    await db.prepare(`EXPLAIN ${sql}`).bind(...binds).all();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export interface SqlFailure {
  sql: string;
  message: string;
}

export interface RecordingDb {
  /** Pass this wherever a reader takes a database. */
  db: RecordsDb & TestD1Database;
  /** Every statement text prepared through `db`. */
  prepared: Set<string>;
  /** Every statement that failed, including ones the reader caught and turned into a fallback. */
  failures: SqlFailure[];
}

/**
 * Wraps a D1 binding so every statement it runs is recorded, and every failure too. The
 * owner readers catch their errors and fall back (a failed flag read hides the name; a failed
 * list read answers 404), so a broken statement shows up in a test only as a quieter page.
 * Recording the failure makes it loud.
 */
export function recordingDb(d1: D1Database): RecordingDb {
  const prepared = new Set<string>();
  const failures: SqlFailure[] = [];
  const inner = new WeakMap<object, D1PreparedStatement>();

  function wrap(sql: string, statement: D1PreparedStatement): RecordsPreparedStatement {
    const guarded = async <T>(run: () => Promise<T>): Promise<T> => {
      try {
        return await run();
      } catch (error) {
        failures.push({ sql, message: error instanceof Error ? error.message : String(error) });
        throw error;
      }
    };
    const wrapped = {
      bind: (...values: unknown[]) => wrap(sql, statement.bind(...values)),
      first: <T>(column?: string) => guarded(() => (column === undefined ? statement.first<T>() : statement.first<T>(column))),
      all: <T>() => guarded(() => statement.all<T>()),
      run: () => guarded(() => statement.run()),
    } as unknown as RecordsPreparedStatement;
    inner.set(wrapped as object, statement);
    return wrapped;
  }

  const db = {
    prepare(sql: string) {
      prepared.add(sql);
      return wrap(sql, d1.prepare(sql));
    },
    async batch(statements: RecordsPreparedStatement[]) {
      try {
        return await d1.batch(statements.map((s) => inner.get(s as object) ?? (s as unknown as D1PreparedStatement)));
      } catch (error) {
        failures.push({ sql: '(batch)', message: error instanceof Error ? error.message : String(error) });
        throw error;
      }
    },
    exec(sql: string) {
      return d1.exec(sql);
    },
  };
  return { db: db as unknown as RecordsDb & TestD1Database, prepared, failures };
}
