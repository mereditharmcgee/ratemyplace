// scripts/parcel-privacy-sql.ts
/**
 * Turn the dashboard's per-parcel privacy CSV into the SQL that fills `parcel_privacy`
 * (migration 0040). It writes a .sql file and NEVER executes it.
 *
 * Usage:
 *   npx tsx scripts/parcel-privacy-sql.ts --in <parcel-privacy.csv> --out <load.sql>
 *
 * The CSV comes from `dashboard/pipeline/export_parcel_privacy.py`. It names the owners of
 * flagged parcels, and the SQL holds their owner keys, so both stay private: the output is
 * refused inside the repo, and an existing output file is never overwritten.
 * Apply the result by hand, after 0040, with `wrangler d1 execute <db> --file <load.sql>`. The
 * script prints counts only.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parcelPrivacySql, parseParcelPrivacyCsv } from '../src/lib/records/parcelPrivacySql';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);

function option(name: string): string {
  const inline = argv.find((a) => a.startsWith(`--${name}=`));
  if (inline) return inline.slice(name.length + 3);
  const index = argv.indexOf(`--${name}`);
  const value = index < 0 ? undefined : argv[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`--${name} <path> is required`);
  return value;
}

function insideRepo(path: string): boolean {
  const rel = relative(REPO, resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function main(): void {
  for (const arg of argv) {
    if (arg.startsWith('--') && !['--in', '--out'].includes(arg.split('=')[0])) throw new Error(`Unknown flag ${arg.split('=')[0]}`);
  }
  const input = option('in');
  const output = option('out');
  if (insideRepo(output)) throw new Error('--out is inside the repo; write the SQL somewhere private');
  const data = parseParcelPrivacyCsv(readFileSync(input, 'utf8'));
  // 'wx' refuses an existing file rather than replacing a load someone may still need.
  writeFileSync(output, parcelPrivacySql(data), { encoding: 'utf8', flag: 'wx' });
  const hidden = data.rows.filter((r) => r.ownerHidden === 1).length;
  const small = data.rows.filter((r) => r.smallBuilding === 1).length;
  const keyed = data.rows.filter((r) => r.ownerKey !== null).length;
  console.log(`Wrote ${data.rows.length} parcels (owner_hidden ${hidden}, owner keys ${keyed}, small_building ${small}, snapshot ${data.snapshot}). Not applied.`);
}

try {
  main();
} catch (error) {
  console.error(`parcel-privacy-sql: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
