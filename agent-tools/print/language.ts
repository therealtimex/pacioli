/**
 * The languages Pacioli prints in, and how one is chosen: the one asked
 * for, else the company country's (Vietnam vi, Poland pl, otherwise en).
 * The till receipt, the statement PDF and the A4 print (#59) share it.
 */
export const PRINT_LANGUAGES = ['en', 'vi', 'pl'] as const;
export type PrintLanguage = typeof PRINT_LANGUAGES[number];

/** The tax id's own name in the countries that have one Pacioli knows. */
const OWN_TAX_ID: Record<string, string> = {
  'united states': 'EIN',
  us: 'EIN',
  vietnam: 'MST',
  vn: 'MST',
  poland: 'NIP',
  pl: 'NIP',
};
const TAX_ID: Record<PrintLanguage, string> = {
  en: 'Tax ID',
  vi: 'MST',
  pl: 'NIP',
};

/**
 * 91b v3 (Product/UX S3): the tax id is labelled by the company's country,
 * not the print language: a US company's is "EIN" in every language, a
 * Vietnamese company's "MST", a Polish company's "NIP"; any other's is
 * "Tax ID" in the print language. The party's id on the same page takes
 * the same label.
 */
export function taxIdLabel(
  country: string | null | undefined,
  language: PrintLanguage
): string {
  return OWN_TAX_ID[(country ?? '').trim().toLowerCase()] ?? TAX_ID[language];
}

export function printLanguage(
  country: string | null | undefined,
  requested?: PrintLanguage
): PrintLanguage {
  if (requested) return requested;
  const c = (country ?? '').trim().toLowerCase();
  if (c === 'vietnam' || c === 'vn') return 'vi';
  if (c === 'poland' || c === 'pl') return 'pl';
  return 'en';
}
