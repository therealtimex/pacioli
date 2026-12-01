/**
 * The languages Pacioli prints in, and how one is chosen: the one asked
 * for, else the company country's (Vietnam vi, Poland pl, otherwise en).
 * The till receipt, the statement PDF and the A4 print (#59) share it.
 */
export const PRINT_LANGUAGES = ['en', 'vi', 'pl'] as const;
export type PrintLanguage = typeof PRINT_LANGUAGES[number];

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
