// scripts/sitemap-lastmod-sql.ts
/**
 * Privacy round 1, piece 7: write the `sitemap_lastmod_overrides` rows (migration 0045) for every
 * page the round changed, so crawlers come back to them. It writes a .sql file and NEVER runs it.
 *
 * 1. Save the production rows it reads, each with a read-only SELECT, to a PRIVATE folder outside
 *    the repo (building_owners, parcel_privacy and landlords name people). In Git Bash:
 *      for t in buildings building_owners parcel_privacy reviews landlords building_records; do
 *        npx wrangler d1 execute ratemyplace-db --remote --json --command "$(sed '/^--/d' scripts/sql/sitemap-lastmod/$t.sql)" > "<private dir>/$t.json"
 *      done
 *    Use --command, never --file: `--remote --file` goes through D1's import API and returns
 *    only a summary row (src/lib/wranglerJson.ts refuses it). A result too large for one call
 *    is saved in parts, <table>.1.json, <table>.2.json, ...: every SELECT ends ORDER BY its
 *    key, so parts taken with LIMIT/OFFSET neither skip nor repeat a row. For example:
 *      q="$(sed '/^--/d;s/;[[:space:]]*$//' scripts/sql/sitemap-lastmod/building_owners.sql)"
 *      npx wrangler d1 execute ratemyplace-db --remote --json --command "$q LIMIT 20000 OFFSET 0" > "<private dir>/building_owners.1.json"
 *      npx wrangler d1 execute ratemyplace-db --remote --json --command "$q LIMIT 20000 OFFSET 20000" > "<private dir>/building_owners.2.json"
 *    and so on until a part comes back with no rows (delete that empty part or keep it; either
 *    works). Never keep both <table>.json and parts of the same table.
 * 2. npx tsx scripts/sitemap-lastmod-sql.ts --exports <private dir> --changed-at <YYYY-MM-DD>
 *      --out <path outside the repo>.sql [--slug <building slug>]...
 * 3. Apply migration 0045, then the written file, by hand with
 *    `wrangler d1 execute ratemyplace-db --remote --file <file>`.
 *
 * Changed pages (src/lib/sitemapChanges.ts, the site's own functions on a local copy of the
 * rows): buildings whose owner of record name is hidden, buildings on flagged parcels,
 * buildings with a records panel but no owner row, small buildings with an approved review,
 * the buildings named with --slug, and the landlord pages the sitemap lists. Prints
 * counts per reason only. Refuses an unknown slug, an output inside the repo, or an existing
 * output file.
 */
import { writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changeCounts, changedAtSeconds, lastmodOverridesSql, selectChangedPages } from '../src/lib/sitemapChanges';
import { localDbFromExports, readExportDir } from './lib/sitemapExports';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const KNOWN = new Set(['--exports', '--changed-at', '--out', '--slug']);

function option(name: string): string {
  const index = argv.indexOf(`--${name}`);
  const value = index < 0 ? undefined : argv[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`--${name} <value> is required`);
  return value;
}

function slugs(): string[] {
  const out: string[] = [];
  argv.forEach((arg, i) => {
    if (arg !== '--slug') return;
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error('--slug needs a building slug');
    out.push(value);
  });
  return out;
}

function insideRepo(path: string): boolean {
  const rel = relative(REPO, resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

async function main(): Promise<void> {
  for (const arg of argv) {
    if (arg.startsWith('--') && !KNOWN.has(arg)) throw new Error(`Unknown flag ${arg}`);
  }
  const output = option('out');
  if (insideRepo(output)) throw new Error('--out is inside the repo; write the SQL somewhere private');
  const changedAt = changedAtSeconds(option('changed-at'));
  const db = localDbFromExports(readExportDir(option('exports')), REPO);
  const pages = await selectChangedPages(db, { explicitSlugs: slugs() });
  if (pages.unknownSlugs > 0) throw new Error(`${pages.unknownSlugs} --slug value(s) match no building; nothing written`);
  // 'wx' refuses an existing file rather than replacing one someone may still need.
  writeFileSync(output, lastmodOverridesSql(pages, changedAt), { encoding: 'utf8', flag: 'wx' });
  const counts = changeCounts(pages);
  console.log(Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' | '));
  console.log('Written. Not applied.');
}

main().catch((error) => {
  console.error(`sitemap-lastmod-sql: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
