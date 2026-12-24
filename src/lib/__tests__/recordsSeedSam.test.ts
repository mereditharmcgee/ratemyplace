import { describe, expect, it } from 'vitest';
import type { FetchLike } from '../records/types';
import { SAM_FIELDS, SAM_RESOURCE_ID, fetchSamRows, indexSamByParcel, matchSamColumns, zip5 } from '../records/seed/sam';
import type { SamRow } from '../records/seed/types';
import { SAM_HEADER_2026_11_30, SAM_HEADER_UPPERCASE, samCityResponse } from './helpers/samCity';

const row = (o: Partial<SamRow>): SamRow => ({
  SAM_ADDRESS_ID: '1', RELATIONSHIP_TYPE: '1', PARCEL_ID: '2109417000', MAILING_NEIGHBORHOOD: 'Brighton', ZIP_CODE: '02135',
  POINT_X: '-71.15748', POINT_Y: '42.33318', UNIT: null, ...o,
});

describe('indexSamByParcel', () => {
  it('keeps the primary address point with the lowest SAM id per parcel', () => {
    const index = indexSamByParcel([
      row({ SAM_ADDRESS_ID: '352109', RELATIONSHIP_TYPE: '2', UNIT: '1' }),
      row({ SAM_ADDRESS_ID: '58344' }),
      row({ SAM_ADDRESS_ID: '90049', MAILING_NEIGHBORHOOD: 'Allston' }),
    ]);
    expect(index.get('2109417000')).toEqual({ samId: '58344', latitude: 42.33318, longitude: -71.15748, neighborhood: 'Brighton', zip: '02135' });
  });
  it('prefers a primary row over a lower-numbered unit row', () => {
    const index = indexSamByParcel([
      row({ SAM_ADDRESS_ID: '5', RELATIONSHIP_TYPE: '2', UNIT: '1' }),
      row({ SAM_ADDRESS_ID: '893' }),
    ]);
    expect(index.get('2109417000')?.samId).toBe('893');
  });
  it('falls back to a unit row when a parcel has no primary point', () => {
    const index = indexSamByParcel([row({ SAM_ADDRESS_ID: '5', RELATIONSHIP_TYPE: '2', UNIT: '3' })]);
    expect(index.get('2109417000')?.samId).toBe('5');
  });
  it('canonicalizes numeric parcel ids and skips rows without one or without coordinates', () => {
    const index = indexSamByParcel([
      row({ PARCEL_ID: 2109417000 }),
      row({ SAM_ADDRESS_ID: '2', PARCEL_ID: null }),
      row({ SAM_ADDRESS_ID: '3', PARCEL_ID: '0100037000', POINT_X: null }),
    ]);
    expect([...index.keys()]).toEqual(['2109417000']);
  });

  it('sorts an unparseable SAM id last, whichever order the rows arrive in', () => {
    const numbered = row({ SAM_ADDRESS_ID: '7' });
    const lettered = row({ SAM_ADDRESS_ID: 'ABC-1', MAILING_NEIGHBORHOOD: 'Allston' });
    expect(indexSamByParcel([lettered, numbered]).get('2109417000')?.samId).toBe('7');
    expect(indexSamByParcel([numbered, lettered]).get('2109417000')?.samId).toBe('7');
  });

  it('rejects a coordinate outside Boston, leaving the parcel without a point', () => {
    expect(indexSamByParcel([row({ POINT_X: '0', POINT_Y: '0' })]).size).toBe(0);
    expect(indexSamByParcel([row({ POINT_Y: '42.9' })]).size).toBe(0);
    expect(indexSamByParcel([row({ POINT_X: '-70.5' })]).size).toBe(0);
    const index = indexSamByParcel([row({ SAM_ADDRESS_ID: '1', POINT_X: '0', POINT_Y: '0' }), row({ SAM_ADDRESS_ID: '9' })]);
    expect(index.get('2109417000')?.samId).toBe('9');
  });

  it('pads the zip it carries', () => {
    expect(indexSamByParcel([row({ ZIP_CODE: 2135 })]).get('2109417000')?.zip).toBe('02135');
    expect(indexSamByParcel([row({ ZIP_CODE: 'n/a' })]).get('2109417000')?.zip).toBeNull();
  });

  it('names the resource and the fields it downloads', () => {
    expect(SAM_RESOURCE_ID).toBe('6d6cfc99-6f26-4974-bbb3-17b5dbad49a9');
    expect(SAM_FIELDS).toEqual([
      'SAM_ADDRESS_ID', 'RELATIONSHIP_TYPE', 'PARCEL_ID', 'MAILING_NEIGHBORHOOD', 'ZIP_CODE', 'POINT_X', 'POINT_Y', 'UNIT',
    ]);
  });
});

describe('zip5', () => {
  it('zero-pads a zip that lost its leading zero to a numeric column', () => {
    expect(zip5(2135)).toBe('02135');
    expect(zip5('2135')).toBe('02135');
    expect(zip5('02135')).toBe('02135');
  });
  it('drops the +4', () => {
    expect(zip5('02135-1234')).toBe('02135');
    expect(zip5('021351234')).toBe('02135');
  });
  it('returns null for anything that is not a zip', () => {
    expect(zip5(null)).toBeNull();
    expect(zip5('')).toBeNull();
    expect(zip5('n/a')).toBeNull();
    expect(zip5('123')).toBeNull();
    expect(zip5('021356')).toBeNull();
  });
});

describe('matchSamColumns', () => {
  it("maps the city's Nov 30, 2026 header (lowercase but for POINT_X and POINT_Y) to the site's names", () => {
    expect(matchSamColumns(SAM_HEADER_2026_11_30)).toEqual({
      SAM_ADDRESS_ID: 'sam_address_id', RELATIONSHIP_TYPE: 'relationship_type', PARCEL_ID: 'parcel_id',
      MAILING_NEIGHBORHOOD: 'mailing_neighborhood', ZIP_CODE: 'zip_code', POINT_X: 'POINT_X', POINT_Y: 'POINT_Y', UNIT: 'unit',
    });
  });
  it('still maps the all-capitals header the city used before', () => {
    const columns = matchSamColumns(SAM_HEADER_UPPERCASE);
    for (const field of SAM_FIELDS) expect(columns[field]).toBe(field);
  });
  it('names every missing column', () => {
    const header = SAM_HEADER_2026_11_30.filter((c) => c !== 'parcel_id' && c !== 'POINT_Y');
    expect(() => matchSamColumns(header)).toThrow('SAM columns changed: missing PARCEL_ID, POINT_Y');
  });
  it('refuses a column that matches twice rather than guess', () => {
    expect(() => matchSamColumns([...SAM_HEADER_2026_11_30, 'ZIP_CODE'])).toThrow('SAM columns changed: ZIP_CODE matches zip_code and ZIP_CODE');
  });
});

describe('fetchSamRows', () => {
  const ROWS = [
    { SAM_ADDRESS_ID: '48562', RELATIONSHIP_TYPE: '1', PARCEL_ID: '1703554000', MAILING_NEIGHBORHOOD: 'Dorchester', ZIP_CODE: '02124', POINT_X: '-71.06714', POINT_Y: '42.27294', UNIT: null },
    { SAM_ADDRESS_ID: '58344', RELATIONSHIP_TYPE: '1', PARCEL_ID: '2109417000', MAILING_NEIGHBORHOOD: 'Brighton', ZIP_CODE: '02135', POINT_X: '-71.15748', POINT_Y: '42.33318', UNIT: null },
  ];
  function city(header: readonly string[]): { fetchImpl: FetchLike; urls: URL[] } {
    const urls: URL[] = [];
    const fetchImpl: FetchLike = async (input) => {
      const url = new URL(String(input));
      urls.push(url);
      expect(url.searchParams.get('resource_id')).toBe(SAM_RESOURCE_ID);
      return samCityResponse(url, ROWS, header);
    };
    return { fetchImpl, urls };
  }

  it("asks for the columns and filters by the city's names and hands back rows under the site's names", async () => {
    const { fetchImpl, urls } = city(SAM_HEADER_2026_11_30);
    const rows = await fetchSamRows(fetchImpl, { filters: { PARCEL_ID: '1703554000' } });
    expect(rows).toEqual([ROWS[0]]);
    expect(urls).toHaveLength(2);
    expect(urls[0].searchParams.get('limit')).toBe('0');
    expect(urls[1].searchParams.get('fields')).toBe('sam_address_id,relationship_type,parcel_id,mailing_neighborhood,zip_code,POINT_X,POINT_Y,unit');
    expect(urls[1].searchParams.get('filters')).toBe('{"parcel_id":"1703554000"}');
  });

  it('works the same against the old all-capitals header', async () => {
    const { fetchImpl } = city(SAM_HEADER_UPPERCASE);
    expect(await fetchSamRows(fetchImpl, { sort: '_id' })).toEqual(ROWS);
  });

  it("pages the download with the caller's sort and the city's columns on every page", async () => {
    const { fetchImpl, urls } = city(SAM_HEADER_2026_11_30);
    const pages: number[] = [];
    const rows = await fetchSamRows(fetchImpl, { sort: '_id', pageSize: 1, onPage: (n) => pages.push(n) });
    expect(rows).toEqual(ROWS);
    expect(pages).toEqual([1, 2]);
    const rowRequests = urls.slice(1);
    expect(rowRequests.map((u) => u.searchParams.get('offset'))).toEqual(['0', '1', '2']);
    for (const url of rowRequests) {
      expect(url.searchParams.get('sort')).toBe('_id');
      expect(url.searchParams.get('fields')).toBe('sam_address_id,relationship_type,parcel_id,mailing_neighborhood,zip_code,POINT_X,POINT_Y,unit');
    }
  });

  it("gives the field listing the caller's timeout", async () => {
    const hung: FetchLike = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      });
    await expect(fetchSamRows(hung, { timeoutMs: 10, sleep: async () => {} })).rejects.toThrow(/listing its fields: timed out after 10ms/);
  });

  it('stops before downloading anything when a column is gone, naming it', async () => {
    const { fetchImpl, urls } = city(SAM_HEADER_2026_11_30.filter((c) => c !== 'mailing_neighborhood'));
    await expect(fetchSamRows(fetchImpl, {})).rejects.toThrow('SAM columns changed: missing MAILING_NEIGHBORHOOD');
    expect(urls).toHaveLength(1);
  });

  it('retries a failed field listing like any other page', async () => {
    let calls = 0;
    const flaky: FetchLike = async (input) => {
      calls += 1;
      if (calls === 1) return new Response('bad gateway', { status: 502 });
      return samCityResponse(new URL(String(input)), ROWS);
    };
    const rows = await fetchSamRows(flaky, { sleep: async () => {} });
    expect(rows).toHaveLength(2);
    expect(calls).toBe(3);
  });
});
