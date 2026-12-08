// The one list of words that mark a landlord or property manager name as a business (privacy
// round 1, piece 2). A landlord or property manager page whose name carries none of them may be
// a private person named by a reviewer, so it is served with noindex (meta and X-Robots-Tag)
// and left out of every sitemap. The page itself still renders; only indexing changes.
//
// Matching is whole-word, case-insensitive and punctuation-tolerant: "Inc." and "inc" match INC,
// "L.L.C." and "L L C" at the end of a name match LLC, "Smith & Co." matches CO, and "Coastal"
// does not match CO. Initials are not entity words: "L. P. Smith", "C O Jones" and "Co Lee" are
// persons (see `nameWords` and `NOT_AS_FIRST_WORD`).
// To change which names are treated as businesses, edit the lists in this file and nothing else.

/** The words the owner's brief requires. */
export const REQUIRED_BUSINESS_WORDS = [
  'LLC',
  'INC',
  'CORP',
  'CO',
  'LP',
  'LLP',
  'TRUST',
  'MANAGEMENT',
  'REALTY',
  'PROPERTIES',
  'PROPERTY',
  'GROUP',
  'PARTNERS',
  'APARTMENTS',
  'ASSOCIATES',
  'HOLDINGS',
  'COMPANY',
] as const;

/** Clear additions: legal suffixes and trade words no one's personal name is made of. */
export const ADDED_BUSINESS_WORDS = [
  'LTD',
  'LIMITED',
  'PC',
  'PLLC',
  'LLLP',
  'INCORPORATED',
  'CORPORATION',
  'COMPANIES',
  'BUILDERS',
  'HOUSING',
  'DEVELOPMENT',
  'DEVELOPERS',
  'RENTALS',
  'ESTATES',
  'ENTERPRISES',
  'INVESTMENTS',
  'VENTURES',
  'PARTNERSHIP',
  'RESIDENTIAL',
  'COMMUNITIES',
] as const;

export const BUSINESS_WORDS: ReadonlySet<string> = new Set<string>([...REQUIRED_BUSINESS_WORDS, ...ADDED_BUSINESS_WORDS]);

/**
 * Entity abbreviations a name may spell out in single letters ("L.L.C.", "L L C"). Only these,
 * and only as the name's last tokens, are joined back into one word: any other run of single
 * letters is a person's initials ("L. P. Smith", "C O Jones", "P C Nguyen").
 */
export const SPELLED_ENTITY_ABBREVIATIONS: ReadonlySet<string> = new Set(['LLC', 'LLP', 'LP', 'LLLP', 'PC', 'PLLC']);

/**
 * Business words that are also a first name or a pair of initials ("Co Lee", "LP Smith",
 * "PC Nguyen"), so they count only when they are not the name's first word ("Smith & Co",
 * "Smith Co.", "Smith LP").
 */
export const NOT_AS_FIRST_WORD: ReadonlySet<string> = new Set(['CO', 'LP', 'PC']);

/**
 * The name's words, upper-cased and split on anything that is not a letter or digit (so
 * "Inc." is INC). Apostrophes are dropped inside a word. A run of single letters at the very
 * end of the name is joined into one word only when it spells an entity abbreviation
 * (`SPELLED_ENTITY_ABBREVIATIONS`), so "Smith L.L.C." ends in LLC and "L. P. Smith" stays
 * initials.
 */
export function nameWords(name: string): string[] {
  const tokens = name
    .toUpperCase()
    .replace(/['’]/g, '')
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  let start = tokens.length;
  while (start > 0 && tokens[start - 1].length === 1) start--;
  const tail = tokens.slice(start).join('');
  if (tokens.length - start > 1 && SPELLED_ENTITY_ABBREVIATIONS.has(tail)) return [...tokens.slice(0, start), tail];
  return tokens;
}

/** True when the name carries at least one business word. A blank name is not a business. */
export function isBusinessName(name: string | null | undefined): boolean {
  if (!name) return false;
  return nameWords(name).some((w, index) => BUSINESS_WORDS.has(w) && !(index === 0 && NOT_AS_FIRST_WORD.has(w)));
}
