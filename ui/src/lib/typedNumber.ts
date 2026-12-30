/**
 * Amounts, prices and quantities as a person types them. "500.000" is half a
 * million to a Vietnamese owner and "1,234.50" is how an American writes it:
 * dots, commas and spaces between groups of three set thousands apart. What
 * can be read two ways is never guessed; the field asks. Everything a form
 * checks, adds up or sends goes through `typedNumber`, never the text itself.
 * No Vue, no DOM.
 */
import { GROUPS_OF_THREE as GROUPS } from '../../../utils/groupsOfThree';

export interface TypedIssue {
  key: string;
  params?: Record<string, string | number>;
}
export type TypedNumber = { value: string } | { issue: TypedIssue } | null;

/** A price or a quantity can have decimals in any currency. */
export const PRICE_DECIMALS = 6;

/** What one dot, or one comma, before three digits means. */
export type Marks = Partial<Record<'.' | ',', 'thousands' | 'decimal'>>;
/** How a field is read: with an amount's decimals alone, or as a price. */
export interface Reading {
  decimals: number;
  marks?: Marks;
}
/**
 * A price can have decimals in any currency, so "500.000" is asked about, in
 * đồng too: `marks` is what the person answered, for all prices of a document.
 */
export const priceReading = (marks: Marks = {}): Reading => ({
  decimals: PRICE_DECIMALS,
  marks,
});

const DIGITS = /^\d+$/;

/**
 * The text as a plain number ("1234.5"), why it isn't one, or null for an
 * empty field. `how`: the currency's decimals, PRICE_DECIMALS or a Reading.
 */
export function typedNumber(text: string, how: number | Reading): TypedNumber {
  const { decimals, marks: means = {} }: Reading =
    typeof how === 'number' ? { decimals: how } : how;
  const s = text.trim().replace(/\s/g, ' ');
  if (!s) return null;
  if (DIGITS.test(s)) return { value: s };
  const no = (key: string, params?: TypedIssue['params']) => ({
    issue: { key: `draft.issue.${key}`, ...(params ? { params } : {}) },
  });
  const digits = (v: string) => v.replace(/\D/g, '');

  const marks = s.replace(/\d/g, '');
  const isOne = marks.length === 1 && marks !== ' ';
  const oneMark = means[marks as '.' | ','];
  if (GROUPS.test(s) && !(isOne && oneMark === 'decimal')) {
    // A space, or a mark that comes twice, is never the decimal one. In a
    // currency without decimals no mark is.
    if (!isOne || !decimals || oneMark === 'thousands')
      return { value: digits(s) };
    const whole = digits(s);
    const dot = s.replace(',', '.');
    const small = dot.replace(/\.?0+$/, '');
    return decimals < 3
      ? no('amountGroup', { whole, decimals })
      : no('amountTwoWays', { whole, decimal: `${dot}0`, small });
  }
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const [int, fraction] = [s.slice(0, last), s.slice(last + 1)];
  const isInt = DIGITS.test(int) || GROUPS.test(int);
  if (last < 0 || !isInt || !DIGITS.test(fraction) || int.includes(s[last]))
    return no('amountFormat');
  if (!decimals) return no('amountWhole');
  // "1.2340" says that 1.234 is meant, where that many are possible.
  const isLong = fraction.length > decimals;
  const kept =
    isLong && decimals > 2 ? fraction.replace(/0+$/, '') || '0' : fraction;
  if (kept.length > decimals) return no('amountDecimals', { decimals });
  return { value: `${digits(int)}.${kept}` };
}

/** What is wrong with it; null for a number, or for an empty field. */
export function typedIssue(
  text: string,
  how: number | Reading
): TypedIssue | null {
  const read = typedNumber(text, how);
  return read && 'issue' in read ? read.issue : null;
}

/**
 * A percent, "12.5" or "12,5"; '' when it isn't a number. It never reaches a
 * thousand, so its only mark is the decimal one: "33.335" is read as it is.
 */
export function typedPercent(text: string): string {
  const s = text.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(s) ? s : '';
}

/** The number itself; '' when it is empty or can't be read. */
export function typedValue(text: string, how: number | Reading): string {
  const read = typedNumber(text, how);
  return read && 'value' in read ? read.value : '';
}
