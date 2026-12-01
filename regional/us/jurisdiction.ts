/**
 * Pacioli (#30): US sales tax jurisdictions.
 *
 * A US company's tax template rows each name who their tax is owed to (a
 * state, county, city or district: schemas/regional/us/TaxDetail.json), so
 * one invoice line taxed by a combined template (state + county + city)
 * splits across them, and the sales tax liability report
 * (reports/us/salesTaxLiability.ts) reads it by jurisdiction.
 */
import type { Fyo } from 'fyo';

export const JURISDICTION_TYPES = [
  'State',
  'County',
  'City',
  'District',
] as const;
export type JurisdictionType = typeof JURISDICTION_TYPES[number];

/**
 * Whether this company's tax template rows carry a jurisdiction (the US
 * schema pack). Elsewhere the fields do not exist.
 */
export function hasJurisdictions(fyo: Fyo): boolean {
  return !!fyo.schemaMap.TaxDetail?.fields.some(
    (f) => f.fieldname === 'jurisdiction'
  );
}
