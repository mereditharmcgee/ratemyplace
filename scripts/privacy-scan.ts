// scripts/privacy-scan.ts
/**
 * Fetch every public surface of a deployed site and fail if any flagged owner name appears.
 *
 * Usage:
 *   npx tsx scripts/privacy-scan.ts --base-url <url> --names-file <path> [--paths-file <path>]
 *                                   [--query-names] [--max-pages <n>] [--concurrency <n>]
 *
 *   --names-file   the flagged names: one per line (blank lines and # comments ignored), as
 *                  scripts/flagged-owner-names.ts writes them, or the JSON a
 *                  `wrangler d1 execute --remote --json --command` SELECT writes, as it is.
 *                  (`--remote --file` returns only a summary row; that file is refused.) Keep
 *                  it outside the repo; it is read locally and never printed.
 *   --paths-file   extra site paths to fetch, one per line (e.g. /building/<slug> for buildings
 *                  on flagged parcels), on top of the fixed surfaces and every sitemap URL.
 *   --query-names  also request the owner of record list, landlord search and its JSON for each
 *                  name, and require each owner of record URL to answer 404 with
 *                  X-Robots-Tag: noindex. This puts the names into request URLs, and so into
 *                  the host's request logs; it is off unless asked for.
 *
 * Prints counts and URLs only (a name-built URL is printed as [name N]). Exit 1 on any hit, 2
 * when nothing hit but some fetch failed (the scan could not prove the site clean), 0 when clean.
 */
import { readFileSync } from 'node:fs';
import { formatScanReport, parseLinesFile, parseNamesFile, runPrivacyScan, scanExitCode } from '../src/lib/privacyScan';

const KNOWN = new Set(['--base-url', '--names-file', '--paths-file', '--query-names', '--max-pages', '--concurrency']);
const argv = process.argv.slice(2);

function option(name: string): string | null {
  const inline = argv.find((a) => a.startsWith(`--${name}=`));
  if (inline) return inline.slice(name.length + 3);
  const index = argv.indexOf(`--${name}`);
  if (index < 0) return null;
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`--${name} needs a value`);
  return value;
}

function count(name: string): number | undefined {
  const value = option(name);
  if (value === null) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a positive whole number`);
  return n;
}

async function main(): Promise<number> {
  for (const arg of argv) {
    if (arg.startsWith('--') && !KNOWN.has(arg.split('=')[0])) throw new Error(`Unknown flag ${arg.split('=')[0]}`);
  }
  const base = option('base-url');
  const namesFile = option('names-file');
  if (!base || !namesFile) throw new Error('--base-url and --names-file are required');
  const baseUrl = new URL(base);
  if (baseUrl.protocol !== 'https:' && baseUrl.protocol !== 'http:') throw new Error('--base-url must be http or https');
  const names = parseNamesFile(readFileSync(namesFile, 'utf8'));
  const pathsFile = option('paths-file');
  const extraPaths = pathsFile ? parseLinesFile(readFileSync(pathsFile, 'utf8')) : [];

  const result = await runPrivacyScan({
    baseUrl,
    names,
    extraPaths,
    queryNames: argv.includes('--query-names'),
    maxPages: count('max-pages'),
    concurrency: count('concurrency'),
  });
  for (const line of formatScanReport(result, names.length)) console.log(line);
  return scanExitCode(result);
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    // The message names a flag or a file problem, never a name from the file.
    console.error(`privacy-scan: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  },
);
