/**
 * Issue 471: "500.000" is half a million to a Vietnamese owner and 500 to a
 * program. The one rule for what a person types (the pages) and what an agent
 * sends as text (the tools): digits in groups of three after dots, commas or
 * spaces. No imports: the pages use it too.
 */
export const GROUPS_OF_THREE = /^[1-9]\d{0,2}(?:([., ])\d{3})(?:\1\d{3})*$/;

export interface GroupsOfThree {
  /** The groups as thousands: "500000". */
  whole: string;
  /**
   * The mark as the decimal one: "500" for "500.000". Null when it can't be: a
   * space, or a mark that comes twice.
   */
  decimal: string | null;
}

/** Null when the text has no such groups, as "500000", "12.5" or "0.500". */
export function groupsOfThree(text: string): GroupsOfThree | null {
  const s = text.trim().replace(/\s/g, ' ');
  if (!GROUPS_OF_THREE.test(s)) return null;
  const marks = s.replace(/\d/g, '');
  return {
    whole: s.replace(/\D/g, ''),
    decimal:
      marks.length === 1 && marks !== ' '
        ? s.replace(',', '.').replace(/\.?0+$/, '')
        : null,
  };
}

/** `decimal` so that it has no group of three itself: "1.234" is "1.2340". */
export const withoutGroups = (decimal: string): string =>
  GROUPS_OF_THREE.test(decimal) ? `${decimal}0` : decimal;
