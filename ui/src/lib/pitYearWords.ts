/**
 * issue 109 (task vn11): the words of the year's payroll tax return, for the
 * screen (PitYearSheet) and the paper (PitYearPaper).
 */
import { ledgerChecks, monthsShort } from './pitReturn';
import type { PitCheck } from './pitReturn';
import { quartersDiffer } from './pitYear';
import type { PitYear, QuarterRow } from './pitYear';

type Words = (key: string, vars?: Record<string, string | number>) => string;

/** A line the quarter's form has too, by its number there. */
const AS_QUARTER: Record<string, string> = {
  22: '20',
  23: '21',
  24: '22',
  30: '29',
  31: '30',
  32: '31',
  33: '42',
  34: '43',
  35: '44',
};
/** A printed label in the session's language; '' in Vietnamese. */
export function pitYearLine(id: string, lang: string, t: Words): string {
  if (lang === 'vi') return '';
  const key =
    id === '21' ? 'pitYear.line.21' : `pitReturn.line.${AS_QUARTER[id] ?? id}`;
  const w = t(key);
  return w === key ? '' : w;
}
/** Why a line isn't filled (the server's text, if it names a new one). */
export function pitYearWhy(
  n: { ids: string[]; why: string },
  t: Words,
  of: 'form' | 'annex' = 'form'
): string {
  const key = `pitYear.${of === 'annex' ? 'annexNotFilled' : 'notFilled'}.${
    n.ids[0] ?? ''
  }`;
  const w = t(key);
  return w === key ? n.why : w;
}
/** What to look at: the year isn't whole, a quarter differs, the ledger. */
/** Months with no payroll, first under "To look at" (S2-2; the quarter's
 *  own words, Product/UX 15 S3-3). */
export function missingCheck(
  missing: string[],
  t: Words,
  key: 'pitYear.check.missing' | 'pitReturn.check.missing'
): PitCheck[] {
  return missing.length
    ? [
        {
          code: 'MONTHS_MISSING',
          text: t(key, { months: monthsShort(missing) }),
          to: 'pit-return-runs',
          go: t('pitYear.goPayroll'),
        },
      ]
    : [];
}

export function pitYearChecks(
  ret: PitYear,
  o: { missing: string[]; rows: QuarterRow[] },
  t: Words
): PitCheck[] {
  const differ = quartersDiffer(o.rows);
  return [
    ...missingCheck(o.missing, t, 'pitYear.check.missing'),
    ...(differ.length
      ? [
          {
            code: 'QUARTER_DIFFERS',
            text: t('pitYear.check.quarters', { quarters: differ.join(', ') }),
            to: 'pit-quarters',
            go: t('pitYear.goQuarters'),
          },
        ]
      : []),
    ...ledgerChecks(ret.issues, t),
  ];
}
