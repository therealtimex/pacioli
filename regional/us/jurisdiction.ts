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

/**
 * A jurisdiction as stored (tools-dev's #30 review): composed (NFC),
 * trimmed, runs of spaces collapsed; empty is null.
 */
export function cleanJurisdiction(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).normalize('NFC').trim().replace(/\s+/g, ' ');
  return s || null;
}

/**
 * The key two spellings of one jurisdiction share ("California",
 * "california ", "CALIFORNIA"): the fold party and budget names use
 * (agent-tools/selfApproval.ts principalKey: NFKC, format characters
 * dropped, spaces collapsed, lower case), repeated here because the core
 * does not import agent-tools; testUsSalesTax pins that the two agree.
 * Empty is ''.
 */
export function jurisdictionKey(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Each jurisdiction already on a template row, by its key, with the
 * spelling it was first stored with (the oldest template first, then row
 * order). The tool stores a new row's jurisdiction in that spelling, and
 * the report shows it.
 */
export async function jurisdictionSpellings(
  fyo: Fyo
): Promise<Map<string, string>> {
  const spellings = new Map<string, string>();
  if (!hasJurisdictions(fyo)) return spellings;
  const created = new Map(
    (
      (await fyo.db.getAllRaw('Tax', { fields: ['name', 'created'] })) as {
        name: string;
        created: string;
      }[]
    ).map((t) => [t.name, String(t.created ?? '')])
  );
  const rows = (
    (await fyo.db.getAllRaw('TaxDetail', {
      fields: ['parent', 'idx', 'jurisdiction'],
    })) as { parent: string; idx: number; jurisdiction?: string | null }[]
  )
    .filter((r) => cleanJurisdiction(r.jurisdiction))
    .sort((a, b) => {
      const ca = created.get(a.parent) ?? '';
      const cb = created.get(b.parent) ?? '';
      if (ca !== cb) return ca < cb ? -1 : 1;
      if (a.parent !== b.parent) return a.parent < b.parent ? -1 : 1;
      return a.idx - b.idx;
    });
  for (const r of rows) {
    const key = jurisdictionKey(r.jurisdiction);
    if (!spellings.has(key)) {
      spellings.set(key, cleanJurisdiction(r.jurisdiction) as string);
    }
  }
  return spellings;
}
