// The privacy scan, against a mocked site: it follows the sitemaps, fetches every surface,
// finds a flagged name in any spelling the site could use, and reports URLs and counts only.
import { describe, expect, it } from 'vitest';
import {
  FIXED_PATHS,
  countNameHits,
  formatScanReport,
  nameMatchers,
  parseNamesFile,
  runPrivacyScan,
  scanExitCode,
  sitemapLocs,
} from '../privacyScan';

const BASE = new URL('https://preview.example.test');
const FLAGGED = 'QUILLFEATHER MARGO';
const OTHER = 'BRISTLECONE FAMILY TR';

type Route = { status?: number; body: string; headers?: Record<string, string> };

function site(routes: Record<string, Route>, requested: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const path = `${url.pathname}${url.search}`;
    requested.push(path);
    const route = routes[path];
    if (route === undefined) return new Response('not found', { status: 404 });
    if (route.status === -1) throw new TypeError('network down');
    return new Response(route.body, { status: route.status ?? 200, headers: route.headers });
  }) as typeof fetch;
}

const SITEMAPS: Record<string, Route> = {
  '/sitemap.xml': {
    // The production origin in <loc> is moved onto the scanned origin.
    body: '<sitemapindex><sitemap><loc>https://ratemyplace.org/sitemaps/static.xml</loc></sitemap><sitemap><loc>https://ratemyplace.org/sitemaps/buildings-1.xml</loc></sitemap></sitemapindex>',
  },
  '/sitemaps/static.xml': { body: '<urlset><url><loc>https://ratemyplace.org/about</loc></url></urlset>' },
  '/sitemaps/buildings-1.xml': {
    body: '<urlset><url><loc>https://ratemyplace.org/building/a</loc></url><url><loc>https://ratemyplace.org/building/b?x=1&amp;y=2</loc></url></urlset>',
  },
};

function cleanSite(): Record<string, Route> {
  const routes: Record<string, Route> = { ...SITEMAPS, '/about': { body: '<p>About</p>' }, '/building/a': { body: '<dd>Individual owner</dd>' }, '/building/b?x=1&y=2': { body: '{}' } };
  for (const path of FIXED_PATHS) routes[path] = { body: '<p>nothing here</p>' };
  return routes;
}

describe('name matching', () => {
  const matchers = nameMatchers([FLAGGED]);

  it.each([
    ['as recorded', `<dd>${FLAGGED}</dd>`],
    ['in another case and spacing', '<dd>Quillfeather   margo</dd>'],
    ['with punctuation', '<dd>QUILLFEATHER, MARGO.</dd>'],
    ['as a form-encoded link', '<a href="/owner-of-record?name=QUILLFEATHER+MARGO">'],
    ['as a percent-encoded link', '<a href="/x?q=QUILLFEATHER%20MARGO">'],
    ['as HTML entities', '<dd>QUILLFEATHER&#32;MARGO</dd>'],
    ['as a JSON escape', '{"owner":"QUILLFEATHER\\u0020MARGO"}'],
  ])('finds the name %s', (_label, body) => {
    expect(countNameHits(body, matchers)).toBe(1);
  });

  it('does not find a name inside a longer word', () => {
    expect(countNameHits('<p>QUILLFEATHER MARGOLIS</p>', matchers)).toBe(0);
    expect(countNameHits('<p>XQUILLFEATHER MARGO</p>', matchers)).toBe(0);
  });

  it('counts distinct names', () => {
    expect(countNameHits(`${FLAGGED} ${FLAGGED} ${OTHER}`, nameMatchers([FLAGGED, OTHER]))).toBe(2);
  });

  it('reads a names file without blanks, comments or repeats', () => {
    expect(parseNamesFile(`﻿# flagged\n${FLAGGED}\r\n\n  ${OTHER}  \n${FLAGGED}\n`)).toEqual([FLAGGED, OTHER]);
  });

  it('moves sitemap locations onto the scanned origin', () => {
    expect(sitemapLocs(SITEMAPS['/sitemaps/buildings-1.xml'].body, BASE)).toEqual([
      'https://preview.example.test/building/a',
      'https://preview.example.test/building/b?x=1&y=2',
    ]);
  });
});

describe('runPrivacyScan', () => {
  it('fetches every sitemap, every listed page and every fixed surface, and passes a clean site', async () => {
    const requested: string[] = [];
    const result = await runPrivacyScan({ baseUrl: BASE, names: [FLAGGED], fetchImpl: site(cleanSite(), requested), concurrency: 2 });
    expect(result).toEqual({ fetched: 3 + 3 + FIXED_PATHS.length, hits: [], errors: [] });
    expect(new Set(requested)).toEqual(new Set([...Object.keys(SITEMAPS), '/about', '/building/a', '/building/b?x=1&y=2', ...FIXED_PATHS]));
    expect(scanExitCode(result)).toBe(0);
  });

  it('reports a hit by URL and count and exits 1, without printing the name', async () => {
    const routes = cleanSite();
    routes['/building/a'] = { body: `<dd>${FLAGGED}</dd>` };
    routes['/sitemaps/static.xml'] = { body: SITEMAPS['/sitemaps/static.xml'].body.replace('</urlset>', `<!-- ${OTHER} --></urlset>`) };
    const result = await runPrivacyScan({ baseUrl: BASE, names: [FLAGGED, OTHER], fetchImpl: site(routes) });
    expect(result.hits).toEqual([
      { url: 'https://preview.example.test/sitemaps/static.xml', status: 200, names: 1 },
      { url: 'https://preview.example.test/building/a', status: 200, names: 1 },
    ]);
    const report = formatScanReport(result, 2).join('\n');
    expect(report).toContain('HIT https://preview.example.test/building/a status 200 names 1');
    expect(report).not.toMatch(/QUILLFEATHER|BRISTLECONE/i);
    expect(scanExitCode(result)).toBe(1);
  });

  it('exits 2 when a fetch fails or a page errors and nothing hit', async () => {
    const routes = cleanSite();
    routes['/building/a'] = { status: -1, body: '' };
    routes['/map'] = { status: 503, body: 'down' };
    const result = await runPrivacyScan({ baseUrl: BASE, names: [FLAGGED], fetchImpl: site(routes) });
    expect(result.hits).toEqual([]);
    expect(result.errors.map((e) => e.url)).toEqual(expect.arrayContaining(['https://preview.example.test/building/a', 'https://preview.example.test/map']));
    expect(scanExitCode(result)).toBe(2);
  });

  it('asks for name-built URLs only when told to, requires a noindexed 404, and redacts them in the report', async () => {
    const requested: string[] = [];
    await runPrivacyScan({ baseUrl: BASE, names: [FLAGGED], fetchImpl: site(cleanSite(), requested) });
    expect(requested.some((p) => /QUILLFEATHER/i.test(p))).toBe(false);

    const routes = cleanSite();
    const listPath = '/owner-of-record?name=QUILLFEATHER+MARGO';
    routes[listPath] = { status: 200, body: '<h1>Owner</h1>' };
    const leaky = await runPrivacyScan({ baseUrl: BASE, names: [FLAGGED], queryNames: true, maxPages: 1, fetchImpl: site(routes) });
    expect(leaky.hits).toEqual([
      {
        url: 'https://preview.example.test/owner-of-record?name=[name 1]',
        status: 200,
        names: 0,
        problem: 'owner of record list was not refused with 404 and X-Robots-Tag: noindex',
      },
    ]);
    expect(formatScanReport(leaky, 1).join('\n')).not.toMatch(/QUILLFEATHER/i);

    routes[listPath] = { status: 404, body: '<h1>Not found</h1>', headers: { 'X-Robots-Tag': 'noindex' } };
    const refused = await runPrivacyScan({ baseUrl: BASE, names: [FLAGGED], queryNames: true, fetchImpl: site(routes) });
    expect(refused.hits).toEqual([]);
  });

  it('refuses an empty names list', async () => {
    await expect(runPrivacyScan({ baseUrl: BASE, names: [], fetchImpl: site(cleanSite()) })).rejects.toThrow(/no names/);
  });
});
