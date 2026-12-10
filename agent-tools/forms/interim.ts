/**
 * Pacioli (#110, core2 r135): the periods an interim statement is for.
 * Circular 99/2025, Art. 15(2): "Báo cáo tài chính giữa niên độ gồm Báo
 * cáo tài chính quý (bao gồm cả quý IV) và Báo cáo tài chính bán niên":
 * the four quarters of the fiscal year, counted from its first day, and
 * its first six months.
 */
import { Fyo } from 'fyo';
import { DateTime } from 'luxon';
import type { FormDefinition, Label } from 'regional/forms/types';
import { fiscalYearOf, previousFiscalYear } from './fiscalYear';

export interface InterimPeriod {
  /** Q1–Q4, or H1 (the first half); Q5 in a year over 12 months (r137). */
  key: 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'H1';
  kind: 'quarter' | 'half';
  fromDate: string;
  toDate: string;
  fiscalYearStart: string;
  /** core2 r137: the year's own end (a first year may run 15 months). */
  fiscalYearEnd: string;
  /**
   * core2 r137: this fiscal year, or the one before, is not 12 months, so
   * its quarters or last year's columns need the accountant (Q-110-11).
   */
  longYear: boolean;
  /** "Quý II" / "Q2"; "6 tháng đầu năm" / "First half". */
  name: Label;
  /** The form's word for it: "quý" / "quarter"; "kỳ" / "period". */
  unit: Label;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

const plus = (date: string, months: number, days = 0) =>
  DateTime.fromISO(date, { zone: 'utc' })
    .plus({ months })
    .plus({ days })
    .toISODate()!;

/** The interim periods of the fiscal year that `date` is in, in order. */
export async function interimPeriodsOf(
  fyo: Fyo,
  date: string
): Promise<InterimPeriod[]> {
  // core2 r137: the year as stated, whatever its length; its quarters run
  // to its end (a fifth in a 15-month first year, the last cut at the end).
  const fy = await fiscalYearOf(fyo, date);
  const before = await previousFiscalYear(fyo, fy);
  const start = fy.start;
  const year = {
    fiscalYearStart: start,
    fiscalYearEnd: fy.end,
    longYear: fy.months !== 12 || before.months !== 12,
  };
  const quarters: InterimPeriod[] = [];
  for (let k = 0; plus(start, 3 * k) <= fy.end && k < ROMAN.length; k++) {
    const to = plus(start, 3 * (k + 1), -1);
    quarters.push({
      key: `Q${k + 1}` as InterimPeriod['key'],
      kind: 'quarter',
      fromDate: plus(start, 3 * k),
      toDate: to < fy.end ? to : fy.end,
      ...year,
      name: { local: `Quý ${ROMAN[k]}`, en: `Q${k + 1}` },
      unit: { local: 'quý', en: 'quarter' },
    });
  }
  return [
    ...quarters,
    {
      key: 'H1',
      kind: 'half',
      fromDate: start,
      toDate: plus(start, 6, -1),
      ...year,
      name: { local: '6 tháng đầu năm', en: 'First half' },
      unit: { local: 'kỳ', en: 'period' },
    },
  ];
}

/** The interim period fromDate..toDate is, or null. */
export async function interimPeriodOf(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<InterimPeriod | null> {
  return (
    (await interimPeriodsOf(fyo, toDate)).find(
      (p) => p.fromDate === fromDate && p.toDate === toDate
    ) ?? null
  );
}

/** A label with the period's words in it ({period}, {unit}). */
export function periodLabel(label: Label, p: InterimPeriod | null): Label {
  if (!p) return label;
  const fill = (text: string, lang: 'local' | 'en') =>
    text
      .split('{period}')
      .join(p.name[lang])
      .split('{unit}')
      .join(p.unit[lang]);
  return { local: fill(label.local, 'local'), en: fill(label.en, 'en') };
}

/**
 * core2 r136 (B09a-DN): a line's fill words with the company's facts in
 * them: {fiscalYearStart}, {fiscalYearEnd} (dd/mm/yyyy in Vietnamese, as
 * printed; ISO in English) and {currency}.
 */
export function companyFill(
  label: Label,
  p: InterimPeriod | null,
  currency: string
): Label {
  if (!p) return label;
  const start = DateTime.fromISO(p.fiscalYearStart, { zone: 'utc' });
  // core2 r137: the year's own end, not start + 12 months.
  const end = DateTime.fromISO(p.fiscalYearEnd, { zone: 'utc' });
  const fill = (text: string, fmt: string) =>
    text
      .split('{fiscalYearStart}')
      .join(start.toFormat(fmt))
      .split('{fiscalYearEnd}')
      .join(end.toFormat(fmt))
      .split('{currency}')
      .join(currency);
  return {
    local: fill(label.local, 'dd/MM/yyyy'),
    en: fill(label.en, 'yyyy-MM-dd'),
  };
}

/** The readings said for this period (the first half's only on it). */
export function readingsFor(
  def: Pick<FormDefinition, 'interim'>,
  p: InterimPeriod
) {
  return (def.interim?.readings ?? []).filter(
    (r) => !r.on || r.on === p.kind || (r.on === 'longYear' && p.longYear)
  );
}

/** The refusal for any other period, in words; the periods it is for. */
export async function notAnInterimPeriod(
  fyo: Fyo,
  def: Pick<FormDefinition, 'id'>,
  fromDate: string,
  toDate: string
) {
  const periods = await interimPeriodsOf(fyo, toDate);
  return {
    message: `${
      def.id
    } is an interim statement, for one quarter of the fiscal year (the fourth too) or its first half (Circular 99/2025, Art. 15(2)); ${fromDate}..${toDate} is neither. This fiscal year's: ${periods
      .map((p) => `${p.name.en} ${p.fromDate}..${p.toDate}`)
      .join(', ')}. Nothing was read.`,
    periods: periods.map((p) => ({
      key: p.key,
      fromDate: p.fromDate,
      toDate: p.toDate,
    })),
  };
}
