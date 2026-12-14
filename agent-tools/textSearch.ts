/**
 * Task ls1 (#148): a list's `search`, as the Approvals, Quotes and Orders
 * lists take it.
 *
 * - Capitals and accents don't matter: both sides are folded (NFD, the
 *   combining marks dropped, đ/Đ to d, lower case), so "nguyen" finds
 *   "Nguyễn" and "dong" finds "Đông". SQLite's LIKE folds ASCII letters
 *   only, which is why the lists match here, on the rows they already read.
 * - Several words: each must be in one of the fields (in any order), so
 *   "an nguyen" finds "Nguyễn Văn An".
 * - An empty or blank search matches everything.
 */

/** The text as a search compares it: no accents, lower case. */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

/** A search's words, folded; none for an empty or blank search. */
export function searchWords(search: string | null | undefined): string[] {
  return foldText(search ?? '')
    .split(/\s+/)
    .filter((w) => w !== '');
}

/**
 * True when every word is inside one of the fields (folded). No words:
 * true. A field that is null or undefined is skipped.
 */
export function matchesSearch(
  words: readonly string[],
  fields: readonly (string | null | undefined)[]
): boolean {
  if (!words.length) return true;
  const folded = fields
    .filter((f): f is string => typeof f === 'string' && f !== '')
    .map(foldText);
  return words.every((w) => folded.some((f) => f.includes(w)));
}
