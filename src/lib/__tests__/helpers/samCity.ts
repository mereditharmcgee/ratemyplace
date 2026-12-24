/**
 * A stand-in for the city's SAM datastore_search endpoint that behaves like data.boston.gov:
 * `limit=0` lists the resource's fields, a request naming a field or filter the header lacks
 * gets CKAN's 409 Validation Error, and otherwise the rows matching the filters come back
 * keyed by the city's column names, carrying only the requested fields.
 */
import { SAM_FIELDS } from '../../records/seed/sam';

type Row = Record<string, string | number | null>;

/**
 * The SAM header as the city published it from Nov 30, 2026: lowercase, except POINT_X and
 * POINT_Y. Columns the site does not read are left out.
 */
export const SAM_HEADER_2026_11_30: readonly string[] = [
  '_id', 'sam_address_id', 'relationship_type', 'parcel_id', 'mailing_neighborhood', 'zip_code', 'unit', 'POINT_X', 'POINT_Y',
];

/** The header before Nov 30, 2026: every column in capitals. */
export const SAM_HEADER_UPPERCASE: readonly string[] = ['_id', ...SAM_FIELDS];

function validationError(param: 'fields' | 'filters', value: string): Response {
  const body = { success: false, error: { [param]: [`invalid value "${value}"`], __type: 'Validation Error' } };
  return new Response(JSON.stringify(body), { status: 409 });
}

/**
 * The city's answer to one SAM request. `rows` use the site's names (SAM_FIELDS); each is
 * re-keyed to the header's column of the same name, matched without regard to case.
 */
export function samCityResponse(url: URL, rows: readonly Row[], header: readonly string[] = SAM_HEADER_2026_11_30): Response {
  const cityName = (ours: string): string | undefined => header.find((c) => c.toLowerCase() === ours.toLowerCase());
  const asCity = (row: Row): Row => {
    const out: Row = {};
    for (const [key, value] of Object.entries(row)) {
      const name = cityName(key);
      if (name) out[name] = value;
    }
    return out;
  };

  const params = url.searchParams;
  if (params.get('limit') === '0') {
    const fields = header.map((id) => ({ id, type: id === '_id' ? 'int' : 'text' }));
    return new Response(JSON.stringify({ success: true, result: { records: [], fields } }), { status: 200 });
  }

  const requested = params.get('fields')?.split(',') ?? [...header];
  for (const field of requested) if (!header.includes(field)) return validationError('fields', field);
  const filters = JSON.parse(params.get('filters') ?? '{}') as Record<string, string | string[]>;
  for (const key of Object.keys(filters)) if (!header.includes(key)) return validationError('filters', key);

  const offset = Number(params.get('offset') ?? '0');
  const limit = Number(params.get('limit') ?? '100');
  const matching = rows.map(asCity).filter((row) => Object.entries(filters).every(([key, want]) => {
    const value = row[key] === null || row[key] === undefined ? '' : String(row[key]);
    return Array.isArray(want) ? want.includes(value) : value === want;
  }));
  const records = matching.slice(offset, offset + limit).map((row) => {
    const out: Row = {};
    for (const field of requested) if (field in row) out[field] = row[field];
    return out;
  });
  return new Response(JSON.stringify({ success: true, result: { records } }), { status: 200 });
}
