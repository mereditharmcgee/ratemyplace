// The privacy scan (privacy round 1): fetch every public surface of a deployed site and fail if
// any flagged owner name appears. scripts/privacy-scan.ts is the command; this module is the
// logic, with fetch injected so the unit test runs offline. It never prints or returns a name:
// results carry URLs, statuses and counts only.
import { ownerKey } from './records/ownerOfRecord';

export interface PrivacyScanOptions {
  baseUrl: URL;
  /** Flagged owner names, one per entry, as the assessor records them. */
  names: string[];
  /** Extra site paths to fetch besides the fixed surfaces and every sitemap URL. */
  extraPaths?: string[];
  /**
   * Also request URLs built from each name (the owner of record list, landlord search and its
   * JSON). Off by default, because it puts the names into request URLs and so into the host's
   * request logs. With it on, each owner of record URL must answer 404 with X-Robots-Tag: noindex.
   */
  queryNames?: boolean;
  /** Fetch at most this many sitemap and fixed pages (sitemap files and name-built URLs excluded). */
  maxPages?: number;
  concurrency?: number;
  fetchImpl?: typeof fetch;
}

export interface ScanFinding {
  url: string;
  status: number;
  /** How many distinct flagged names the response carried. */
  names: number;
  /** Why the URL failed when it was not a name hit: a fetch error or a refused-name check. */
  problem?: string;
}

export interface PrivacyScanResult {
  fetched: number;
  hits: ScanFinding[];
  errors: ScanFinding[];
}

/** Every surface the site serves without a query, besides the sitemap's own URLs. */
export const FIXED_PATHS = [
  '/',
  '/map',
  '/search?type=buildings',
  '/search?type=landlords',
  '/api/search/results?type=buildings',
  '/api/search/results?type=landlords',
  '/api/buildings/map',
  '/robots.txt',
];

/**
 * Name-built paths, only with `queryNames`. `shown` is the same path with the name replaced by
 * its position in the names file, which is all a report line ever prints.
 */
export function namePaths(name: string, index: number): { path: string; shown: string; mustRefuse: boolean }[] {
  const key = ownerKey(name) ?? name;
  const q = encodeURIComponent(key);
  const tag = `[name ${index + 1}]`;
  return [
    { path: `/owner-of-record?${new URLSearchParams({ name: key })}`, shown: `/owner-of-record?name=${tag}`, mustRefuse: true },
    { path: `/search?q=${q}&type=landlords`, shown: `/search?q=${tag}&type=landlords`, mustRefuse: false },
    { path: `/api/search/results?q=${q}&type=landlords`, shown: `/api/search/results?q=${tag}&type=landlords`, mustRefuse: false },
    { path: `/api/search/autocomplete?q=${q}`, shown: `/api/search/autocomplete?q=${tag}`, mustRefuse: false },
  ];
}

/** Read a plain list: one entry per line, blank lines and `#` comments ignored, repeats dropped. */
export function parseLinesFile(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    out.add(line);
  }
  return [...out];
}

/** The column names a names query may use; scripts/sql/flagged-owner-names.sql uses `owner`. */
const NAME_COLUMNS = ['owner', 'name', 'owner_key'];

function namesFromRow(row: unknown): string[] {
  if (typeof row === 'string') return [row];
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return [];
  const record = row as Record<string, unknown>;
  const column = NAME_COLUMNS.find((c) => typeof record[c] === 'string');
  if (column) return [record[column] as string];
  return Object.values(record).filter((v): v is string => typeof v === 'string');
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The names out of a JSON names file: `wrangler d1 execute --json` output (an array of statement
 * results, each `{ results: [{ owner }], success }`), one such result object, an array of rows,
 * or an array of strings. Errors never quote the file.
 */
function namesFromJson(text: string): string[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('the names file looks like JSON but does not parse');
  }
  const items = Array.isArray(data) ? data : [data];
  const names: string[] = [];
  for (const item of items) {
    if (isObject(item) && 'results' in item) {
      if (item.success === false) throw new Error('the names file records a failed query');
      if (!Array.isArray(item.results)) throw new Error('the names file has results that are not a list');
      for (const row of item.results) names.push(...namesFromRow(row));
    } else if (isObject(item) && 'error' in item) {
      throw new Error('the names file records a failed query');
    } else {
      names.push(...namesFromRow(item));
    }
  }
  return names;
}

/**
 * Read a names file: the JSON `wrangler d1 execute --json` writes for
 * scripts/sql/flagged-owner-names.sql, taken as it is, or a plain list with one name per line,
 * blank lines and `#` comments ignored. Repeats and blanks are dropped.
 */
export function parseNamesFile(text: string): string[] {
  const trimmed = text.replace(/^﻿/, '').trim();
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return parseLinesFile(text);
  const out = new Set<string>();
  for (const name of namesFromJson(trimmed)) {
    const clean = name.trim();
    if (clean !== '') out.add(clean);
  }
  return [...out];
}

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\\u([0-9a-f]{4})/gi, (_m, n) => String.fromCharCode(parseInt(n, 16)));
}

function normalize(text: string): string {
  return text.toUpperCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ');
}

/** The body as a reader sees it, and again with URL encoding undone, both normalized like ownerKey. */
export function haystacks(body: string): string[] {
  const decoded = decodeEntities(body);
  const unescaped = decoded.replace(/\+/g, ' ').replace(/%([0-9a-f]{2})/gi, (_m, n) => String.fromCharCode(parseInt(n, 16)));
  return [normalize(decoded), normalize(unescaped)];
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** One matcher per name: the ownerKey form, bounded so a name is not found inside a longer word. */
export function nameMatchers(names: string[]): RegExp[] {
  return names
    .map((n) => ownerKey(n))
    .filter((k): k is string => !!k)
    .map((k) => new RegExp(`(^|[^A-Z0-9])${escapeRegExp(k)}($|[^A-Z0-9])`));
}

/** How many of the names the body carries, in any spelling the matchers cover. */
export function countNameHits(body: string, matchers: RegExp[]): number {
  const texts = haystacks(body);
  return matchers.filter((m) => texts.some((t) => m.test(t))).length;
}

/** Every `<loc>` in a sitemap file, moved onto the scanned origin so a preview URL scans itself. */
export function sitemapLocs(xml: string, base: URL): string[] {
  const out: string[] = [];
  for (const match of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    try {
      const loc = new URL(decodeEntities(match[1]));
      out.push(new URL(`${loc.pathname}${loc.search}`, base).toString());
    } catch {
      // A malformed <loc> is not a page to scan.
    }
  }
  return out;
}

export async function runPrivacyScan(options: PrivacyScanOptions): Promise<PrivacyScanResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const matchers = nameMatchers(options.names);
  if (matchers.length === 0) throw new Error('the names file holds no names');
  const base = new URL('/', options.baseUrl);
  const result: PrivacyScanResult = { fetched: 0, hits: [], errors: [] };
  // A name-built URL is reported by its redacted form; every other URL as itself.
  const shownAs = new Map<string, string>();
  const shown = (url: string) => shownAs.get(url) ?? url;

  async function get(url: string): Promise<{ status: number; headers: Headers; body: string } | null> {
    try {
      const response = await fetchImpl(url, { redirect: 'follow', headers: { 'User-Agent': 'ratemyplace-privacy-scan' } });
      result.fetched++;
      return { status: response.status, headers: response.headers, body: await response.text() };
    } catch (error) {
      result.errors.push({ url: shown(url), status: 0, names: 0, problem: error instanceof Error ? error.name : 'fetch failed' });
      return null;
    }
  }

  function check(url: string, page: { status: number; body: string }): void {
    const names = countNameHits(page.body, matchers);
    if (names > 0) result.hits.push({ url: shown(url), status: page.status, names });
  }

  // Sitemaps first: each file is itself a surface, and together they list the pages.
  const pages = new Set<string>();
  const sitemapQueue = [new URL('/sitemap.xml', base).toString()];
  const seenSitemaps = new Set<string>();
  while (sitemapQueue.length > 0) {
    const url = sitemapQueue.shift()!;
    if (seenSitemaps.has(url)) continue;
    seenSitemaps.add(url);
    const file = await get(url);
    if (!file) continue;
    if (file.status !== 200) result.errors.push({ url, status: file.status, names: 0, problem: 'sitemap not served' });
    check(url, file);
    for (const loc of sitemapLocs(file.body, base)) {
      if (new URL(loc).pathname.endsWith('.xml')) sitemapQueue.push(loc);
      else pages.add(loc);
    }
  }
  for (const path of [...FIXED_PATHS, ...(options.extraPaths ?? [])]) pages.add(new URL(path, base).toString());

  const limited = [...pages].slice(0, options.maxPages ?? Number.POSITIVE_INFINITY);
  const refused = new Set<string>();
  const named: string[] = [];
  if (options.queryNames) {
    for (const [index, name] of options.names.entries()) {
      for (const { path, shown: redacted, mustRefuse } of namePaths(name, index)) {
        const url = new URL(path, base).toString();
        shownAs.set(url, new URL(redacted, base).origin + redacted);
        named.push(url);
        if (mustRefuse) refused.add(url);
      }
    }
  }

  // The name-built URLs are never cut by maxPages: they are the direct checks.
  const queue = [...named, ...limited];
  const workers = Array.from({ length: Math.max(1, options.concurrency ?? 4) }, async () => {
    for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
      const page = await get(url);
      if (!page) continue;
      check(url, page);
      if (refused.has(url) && (page.status !== 404 || page.headers.get('X-Robots-Tag') !== 'noindex')) {
        result.hits.push({ url: shown(url), status: page.status, names: 0, problem: 'owner of record list was not refused with 404 and X-Robots-Tag: noindex' });
      } else if (!refused.has(url) && page.status >= 500) {
        result.errors.push({ url: shown(url), status: page.status, names: 0, problem: 'server error' });
      }
    }
  });
  await Promise.all(workers);
  return result;
}

/** The lines the script prints: counts and URLs, never a name. */
export function formatScanReport(result: PrivacyScanResult, nameCount: number): string[] {
  const lines = [`Scanned ${result.fetched} responses for ${nameCount} flagged names.`];
  for (const hit of result.hits) lines.push(`HIT ${hit.url} status ${hit.status} names ${hit.names}${hit.problem ? ` (${hit.problem})` : ''}`);
  for (const error of result.errors) lines.push(`ERROR ${error.url} status ${error.status}${error.problem ? ` (${error.problem})` : ''}`);
  lines.push(`${result.hits.length} hits, ${result.errors.length} errors.`);
  return lines;
}

/** 1 for any hit, 2 for errors with no hit (the scan could not prove the site clean), else 0. */
export function scanExitCode(result: PrivacyScanResult): number {
  if (result.hits.length > 0) return 1;
  if (result.errors.length > 0) return 2;
  return 0;
}
