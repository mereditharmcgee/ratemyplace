/**
 * What an admin can redact from the public version of a review (privacy round 1, piece 5).
 *
 * Two kinds of field:
 * - free text (title, review text, comments): part of it (a span) or all of it can be removed,
 *   and the public card shows REDACTION_MARKER where it was;
 * - answers (rent, unit type, pets, ...): only the whole answer can be removed, and the card
 *   then shows nothing for it.
 *
 * The scores, issue flags, recommend answer and lighting answer are not redactable: they feed
 * the building's aggregates, and scoring is out of scope for this round.
 *
 * Client leaf: the admin reviews island imports it, so it has no runtime imports.
 */

export const REDACTION_TEXT_FIELDS = ['review_title', 'review_text', 'comments'] as const;

export const REDACTION_ANSWER_FIELDS = [
  'rent_amount',
  'unit_type',
  'bathrooms',
  'square_footage',
  'tenancy_dates',
  'accepts_housing_vouchers',
  'pet_types',
  'amenities',
  'utilities_included',
  'laundry',
  'parking_type',
  'pest_types_experienced',
  'landlord_name',
  'property_manager_name',
] as const;

/** The CHECK list on `review_redactions.field` (migration 0043) is the same list. */
export const REDACTION_FIELDS = [...REDACTION_TEXT_FIELDS, ...REDACTION_ANSWER_FIELDS] as const;

export type RedactionTextField = (typeof REDACTION_TEXT_FIELDS)[number];
export type RedactionField = (typeof REDACTION_FIELDS)[number];
export type RedactionKind = 'span' | 'field';

/** Admin-only labels for the redaction controls. */
export const REDACTION_FIELD_LABELS: Record<RedactionField, string> = {
  review_title: 'Title',
  review_text: 'Review text',
  comments: 'Comments',
  rent_amount: 'Rent',
  unit_type: 'Unit type and bedrooms',
  bathrooms: 'Bathrooms',
  square_footage: 'Square footage',
  tenancy_dates: 'Move-in and move-out dates',
  accepts_housing_vouchers: 'Section 8 answer',
  pet_types: 'Pets',
  amenities: 'Amenities',
  utilities_included: 'Utilities included',
  laundry: 'Laundry',
  parking_type: 'Parking',
  pest_types_experienced: 'Pest types',
  landlord_name: 'Landlord name the reviewer typed (never public)',
  property_manager_name: 'Property manager name the reviewer typed (never public)',
};

/**
 * The `reviews` columns each field covers. A redacted answer has all of its columns removed
 * from the public copy of the review, except `tenancy_dates`, whose columns stay in memory for
 * the score's recency weight and are hidden from display instead (`isFieldRedacted`).
 */
export const REDACTION_FIELD_COLUMNS: Record<RedactionField, readonly string[]> = {
  review_title: ['review_title'],
  review_text: ['review_text'],
  comments: ['comments'],
  rent_amount: ['rent_amount'],
  unit_type: ['unit_type', 'bedrooms'],
  bathrooms: ['bathrooms'],
  square_footage: ['square_footage'],
  tenancy_dates: ['move_in_season', 'move_in_year', 'move_in_given', 'move_out_year_new', 'move_out_season', 'is_current_tenant'],
  accepts_housing_vouchers: ['accepts_housing_vouchers'],
  pet_types: ['pet_types'],
  amenities: ['amenities'],
  utilities_included: ['utilities_included'],
  laundry: ['laundry_type', 'laundry_cost_per_load'],
  parking_type: ['parking_type'],
  pest_types_experienced: ['pest_types_experienced'],
  landlord_name: ['landlord_name'],
  property_manager_name: ['property_manager_name'],
};

export function isRedactionField(value: unknown): value is RedactionField {
  return typeof value === 'string' && (REDACTION_FIELDS as readonly string[]).includes(value);
}

export function isRedactionTextField(value: unknown): value is RedactionTextField {
  return typeof value === 'string' && (REDACTION_TEXT_FIELDS as readonly string[]).includes(value);
}

function present(value: unknown): boolean {
  return value !== null && value !== undefined && value !== '';
}

/**
 * A field's whole value as text, the form `review_redactions.original_text` keeps and
 * `field_hash` hashes. A text field is its string; a one-column answer is its value as text;
 * a several-column answer is a JSON object of its columns. Null when the review has nothing in
 * the field, so there is nothing to redact.
 */
export function fieldValueText(review: Record<string, unknown>, field: RedactionField): string | null {
  const columns = REDACTION_FIELD_COLUMNS[field];
  if (columns.length === 1) {
    const value = review[columns[0]];
    return present(value) ? String(value) : null;
  }
  if (!columns.some((column) => present(review[column]))) return null;
  const shown: Record<string, unknown> = {};
  for (const column of columns) shown[column] = review[column] ?? null;
  return JSON.stringify(shown);
}
