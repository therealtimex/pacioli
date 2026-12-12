/**
 * The languages Pacioli prints and writes remarks in, and how one is
 * chosen: the one asked for, else the company country's (Vietnam vi,
 * Poland pl, otherwise en). Moved from agent-tools/print/language.ts (task
 * lr1) so models/ can write a remark in the company's language too.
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
