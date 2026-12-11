/**
 * The languages Pacioli prints in, and how one is chosen: the one asked
 * for, else the company country's (Vietnam vi, Poland pl, otherwise en).
 * The till receipt, the statement PDF and the A4 print (#59) share it.
 */
export const PRINT_LANGUAGES = ['en', 'vi', 'pl'] as const;
export type PrintLanguage = typeof PRINT_LANGUAGES[number];

/**
 * The tax id's own name in the countries Pacioli knows one for, the
 * language it is used in, and its English word when printed in another.
 */
const OWN_TAX_ID: Record<
  string,
  { name: string; language: PrintLanguage; en: string }
> = {
  'united states': { name: 'EIN', language: 'en', en: 'Tax ID' },
  us: { name: 'EIN', language: 'en', en: 'Tax ID' },
  vietnam: { name: 'MST', language: 'vi', en: 'Tax code' },
  vn: { name: 'MST', language: 'vi', en: 'Tax code' },
  poland: { name: 'NIP', language: 'pl', en: 'Tax ID' },
  pl: { name: 'NIP', language: 'pl', en: 'Tax ID' },
  // #120 SG5: Singapore's is the UEN, used in English.
  singapore: { name: 'UEN', language: 'en', en: 'Tax ID' },
  sg: { name: 'UEN', language: 'en', en: 'Tax ID' },
};
/** The print language's word, for a country with no name of its own. */
const TAX_ID: Record<PrintLanguage, string> = {
  en: 'Tax ID',
  vi: 'MST',
  pl: 'NIP',
};
/** The print language's word before a local name in brackets. */
const TAX_ID_WORD: Record<Exclude<PrintLanguage, 'en'>, string> = {
  vi: 'Mã số thuế',
  pl: 'Numer podatkowy',
};

/**
 * 91b v3/v4 (the lead's rule, from Product/UX): the tax id is labelled by
 * the company's country. In that country's own language, its local name
 * alone ("EIN" in en for a US company, "MST" in vi for a Vietnamese one,
 * "NIP" in pl for a Polish one); in any other language, the print
 * language's word with the local name in brackets ("Tax code (MST)",
 * "Mã số thuế (EIN)"). Any other country: the print language's word, as
 * before. The party's id on the same page takes the same label.
 */
export function taxIdLabel(
  country: string | null | undefined,
  language: PrintLanguage
): string {
  const own = OWN_TAX_ID[(country ?? '').trim().toLowerCase()];
  if (!own) return TAX_ID[language];
  if (own.language === language) return own.name;
  const word = language === 'en' ? own.en : TAX_ID_WORD[language];
  return `${word} (${own.name})`;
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
