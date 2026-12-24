// scripts/flagged-owner-names.ts
/**
 * The privacy scan's names file, from the private exports, without running the long
 * scripts/sql/flagged-owner-names.sql on production. It loads the saved `building_owners` and
 * `parcel_privacy` rows into a local database (scripts/lib/sitemapExports.ts), runs that SQL
 * there, and writes one name per line. It never touches a remote database.
 *
 * Usage (after saving the exports as scripts/sitemap-lastmod-sql.ts describes):
 *   npx tsx scripts/flagged-owner-names.ts --exports <private dir> --out <private names file>
 *   npx tsx scripts/privacy-scan.ts --base-url <url> --names-file <private names file>
 *
 * The output NAMES PEOPLE: it is refused inside the repo, an existing file is never
 * overwritten, and only the count is printed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localDbFromExports, readExportDir } from './lib/sitemapExports';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);

function option(name: string): string {
  const index = argv.indexOf(`--${name}`);
  const value = index < 0 ? undefined : argv[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`--${name} <path> is required`);
  return value;
}

function insideRepo(path: string): boolean {
  const rel = relative(REPO, resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** The SQL file's body: its SELECT without the comment lines. */
function flaggedOwnerNamesSelect(): string {
  return readFileSync(join(REPO, 'scripts', 'sql', 'flagged-owner-names.sql'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('--'))
    .join('\n');
}

async function main(): Promise<void> {
  for (const arg of argv) {
    if (arg.startsWith('--') && !['--exports', '--out'].includes(arg)) throw new Error(`Unknown flag ${arg}`);
  }
  const output = option('out');
  if (insideRepo(output)) throw new Error('--out is inside the repo; write the names somewhere private');
  const db = localDbFromExports(readExportDir(option('exports'), ['building_owners', 'parcel_privacy']), REPO);
  const { results } = await db.prepare(flaggedOwnerNamesSelect()).all<{ owner: string }>();
  const names = [...new Set(results.map((r) => r.owner.trim()).filter(Boolean))];
  writeFileSync(output, `${names.join('\n')}\n`, { encoding: 'utf8', flag: 'wx' });
  console.log(`Wrote ${names.length} flagged owner names (not printed).`);
}

main().catch((error) => {
  console.error(`flagged-owner-names: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
