/**
 * Issue 471: an agent passes on "500.000" as its Human wrote it, and the tools
 * read 500. Such a text isn't guessed, in any currency: the call is refused
 * before anything is recorded, with both values and how to send the one that is
 * meant. The fields are the tools' own (spec.ts, `amounts`); a percent isn't
 * one of them, and a quantity sent as a JSON number stays as it is.
 */
import type { Fyo } from 'fyo';
import { getCurrencyMinorUnit } from 'utils/currency';
import { groupsOfThree, withoutGroups } from 'utils/groupsOfThree';
import type { FieldIssue } from './errors';
import { companyCurrency } from './helpers';
import type { Spec, TypedAmount } from './spec';

/**
 * Which of the two it is, by where the text comes from. An agent that sends our
 * own price back, or a dollar price of 3.459, must not make it a thousand times
 * as high, and one with an owner's 500.000 đồng not a thousand times too small.
 */
const WITH_DOT =
  'If you copied it from a field of a Pacioli answer, the dot is the decimal one. From a person or a paper, go by how they write numbers: in đồng 500.000 is half a million, in dollars 3.459 a gallon has decimals.';
const WITH_COMMA = {
  money:
    'Go by how the person or the paper writes numbers. In đồng 12,500 is nearly always twelve thousand five hundred, because amounts in đồng hardly ever have decimals; in dollars it is that too. In euros it can be 12.5.',
  number:
    'Go by how the person or the paper writes numbers: 12,500 kg on a Vietnamese paper can be 12.5 or 12500. Check it against the price and the total.',
};
/** As an owner writes it: "500.000đ", "500.000 VND". */
const DONG = /\s*(₫|đ|đồng|vnd|vnđ)$/i;

/** A long sheet or invoice: more fields than this are only counted. */
const MOST = 20;

/**
 * What is wrong with such a text, or null when it can be read one way. How to
 * tell which value it is stands once in an answer: `told` has what was said.
 */
export function groupsMessage(
  text: string,
  of: TypedAmount['of'] = 'money',
  told = new Set<string>()
): string | null {
  const plain = text.trim().replace(DONG, '');
  const sign = plain.startsWith('-') ? '-' : '';
  const read = groupsOfThree(plain.slice(sign.length));
  if (!read) return null;
  const said = JSON.stringify(text);
  const whole = `${sign}${read.whole}`;
  const isDot = plain.includes('.');
  // With the đồng's own sign, a dot sets thousands apart.
  if (read.decimal === null || (isDot && plain !== text.trim()))
    return `${said} has marks between its thousands: send "${whole}"`;
  const small = `${sign}${read.decimal}`;
  const asSent = `${sign}${withoutGroups(read.decimal)}`;
  const how = isDot ? WITH_DOT : WITH_COMMA[of];
  if (told.has(how))
    return `${said} can mean ${whole} or ${small}: send "${whole}", or "${asSent}"`;
  told.add(how);
  const orNumber = of === 'number' ? ` (or the JSON number ${small})` : '';
  return `${said} can mean ${whole} or ${small}, and isn't guessed. Send "${whole}", or "${asSent}"${orNumber} if ${small} is meant. ${how} If you can't tell, ask the Human`;
}

/**
 * Where it is how such a number is written: an exchange rate in books in
 * dollars or euros (1.085), and an amount in books with three decimals or more
 * (dinars, 12.345).
 */
const isUsual = (x: TypedAmount, decimals: number) =>
  /^-?\d+\.\d+$/.test(x.text.trim()) &&
  ((x.bookRate && decimals > 0) || (x.of === 'money' && decimals > 2));

/** The issues of a call's texts. */
export function typedAmountIssues(
  fyo: Fyo,
  input: Spec<unknown>,
  raw: unknown
): FieldIssue[] {
  const all: TypedAmount[] = [];
  input.amounts?.(raw, '', all);
  const found = all.filter((x) => groupsMessage(x.text));
  if (!found.length) return [];
  const decimals = getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2;
  const asked = found.filter((x) => !isUsual(x, decimals));
  const told = new Set<string>();
  const cell = ': has a dot, a comma or a space before three digits';
  const issues: FieldIssue[] = asked.slice(0, MOST).map((x) => {
    let message: string;
    if (!x.isPrivate) message = groupsMessage(x.text, x.of, told)!;
    else if (told.has(cell)) message = `${x.isPrivate}: the same`;
    else
      message = `${x.isPrivate}${cell}, and isn't guessed. Write plain digits, such as 500000, or 12.50 with decimals`;
    if (x.isPrivate) told.add(cell);
    return { field: x.path, message, rule: x.of };
  });
  if (asked.length > MOST)
    issues.push({
      field: asked[MOST].path,
      message: `and ${asked.length - MOST} more like these`,
    });
  return issues;
}
