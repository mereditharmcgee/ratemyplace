// Reading a file saved from `wrangler d1 execute --json` (privacy round 1): the privacy scan's
// names file and the sitemap lastmod script's exports. Run a SELECT with `--remote --command`:
// `--remote --file` goes through D1's import API, which returns only a summary row ("Total
// queries executed", ...) and never the query's rows, so that summary is refused here.
// Wrangler can print a banner or warning lines before the JSON payload (scripts/lib/wranglerD1.ts),
// so the payload starts at the first line that begins with `[` or `{`. Errors never quote the
// file: these files name people.

/** Where the JSON payload starts, or -1 when no line begins with `[` or `{`. */
export function wranglerJsonStart(text: string): number {
  const match = /^[ \t﻿]*[[{]/m.exec(text);
  return match ? match.index : -1;
}

/** The key of the one summary row `d1 execute --remote --file` returns (wrangler 4). */
export const IMPORT_SUMMARY_KEY = 'Total queries executed';

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Every row in a saved `--json` result: an array of statement results, each
 * `{ results: [...], success }`, or one such object, or a bare array of rows. A failed query
 * (`success: false`, or an `error` entry) or broken JSON throws.
 */
export function wranglerJsonRows(text: string, what = 'the file'): unknown[] {
  if (wranglerJsonStart(text) < 0) throw new Error(`${what} holds no JSON`);
  // The payload is the first candidate line from which the rest of the file parses, so a
  // warning line that itself starts with `[` is skipped too.
  let data: unknown;
  let parsed = false;
  for (const match of text.matchAll(/^[ \t﻿]*[[{]/gm)) {
    try {
      data = JSON.parse(text.slice(match.index).replace(/^﻿/, ''));
      parsed = true;
      break;
    } catch {
      // Not the payload; try the next candidate line.
    }
  }
  if (!parsed) throw new Error(`${what} looks like JSON but does not parse`);
  const items = Array.isArray(data) ? data : [data];
  const rows: unknown[] = [];
  for (const item of items) {
    if (isObject(item) && 'results' in item) {
      if (item.success === false) throw new Error(`${what} records a failed query`);
      if (!Array.isArray(item.results)) throw new Error(`${what} has results that are not a list`);
      if (item.results.some((row) => isObject(row) && IMPORT_SUMMARY_KEY in row)) {
        throw new Error(`${what} is the summary wrangler prints for --remote --file, not the query's rows; run the SELECT with --command`);
      }
      rows.push(...item.results);
    } else if (isObject(item) && 'error' in item) {
      throw new Error(`${what} records a failed query`);
    } else {
      rows.push(item);
    }
  }
  return rows;
}
