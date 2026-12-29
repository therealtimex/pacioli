/**
 * issue 109 (task vn11): the year's payroll tax return, 05/QTT-TNCN with its
 * annex 05-1/BK-QTT-TNCN, as `POST /api/view/pit-finalisation` gives it
 * (agent-tools get_pit_finalisation): a read-only preview for a calendar
 * year from 2026. The page and the pasted payroll are the quarter's
 * (lib/pitReturn.ts). What was filed for each quarter is compared here, as
 * the owner types it: it is never sent or stored.
 */
import { toUnits, unitsToString } from './money';
import { csvCell } from './vatReturn';
import { monthsShort, periodMonths, wholeDong } from './pitReturn';
import type {
  PitIndicator,
  PitReturn,
  PitSalary,
  TaxLedgerRow,
} from './pitReturn';
import type { TaxDeadline } from './taxDue';

/** The annex's columns the payroll fills, by the form's numbers. */
export const ANNEX_COLUMNS = ['12', '15', '16', '18', '20', '21'] as const;
export type AnnexColumn = typeof ANNEX_COLUMNS[number];
/** Each column's total, by its own number on the form. */
export const ANNEX_TOTALS: Record<AnnexColumn, string> = {
  12: '26',
  15: '29',
  16: '30',
  18: '32',
  20: '34',
  21: '35',
};
/** As printed (Circular 89/2026, p. 315). */
export const ANNEX_LABELS: Record<AnnexColumn, string> = {
  12: 'Tổng thu nhập chịu thuế phát sinh trong kỳ',
  15: 'Số lượng NPT tính giảm trừ',
  16: 'Tổng số tiền giảm trừ gia cảnh',
  18: 'Bảo hiểm được trừ',
  20: 'Thu nhập tính thuế',
  21: 'Tổng số thuế TNCN đã khấu trừ',
};

/** [13] and [14] are 0 from payroll and not shown; named under the table. */
export type AnnexRow = Record<AnnexColumn | '13' | '14', string | number> & {
  '06': number;
  code: string;
  months: string[];
};

export interface PitYear {
  preview: string;
  form: string;
  year: number;
  periodLabel: string;
  fromDate: string;
  toDate: string;
  deadline: TaxDeadline | null;
  currency: string;
  /** Issue 446: whose months' salaries these are, and when they were paid. */
  salaries?: PitSalary[];
  indicators: PitIndicator[];
  notFilled: { ids: string[]; why: string }[];
  annex: {
    form: string;
    /** Who it lists: the residents; non-residents go on 05-2. */
    covers: string;
    rows: AnnexRow[];
    totals: Record<string, string | number>;
    notFilled: { ids: string[]; why: string }[];
  };
  quarters: { quarter: string; form: string; fromRuns: string }[];
  quartersTotal: string;
  ledger: Omit<PitReturn['ledger'], 'declared42' | 'otherQuarter'> & {
    declared33: string;
    otherYear: TaxLedgerRow[];
  };
  issues: PitReturn['issues'];
  /** Where the figures come from, in the server's words. */
  note?: string;
}

/**
 * The months with no payroll given (S2-2): of a year or a quarter that isn't
 * over, only those that have ended. A company can start in May: said, not
 * refused. Product/UX 15 S3-3: the quarter says it too.
 */
export function monthsMissing(
  period: number | string,
  used: string[],
  today: string
): string[] {
  return periodMonths(String(period)).filter(
    (m) => m < today.slice(0, 7) && !used.includes(m)
  );
}

const units = (v: string) => toUnits(v) ?? 0n;

/** A quarter as filed against the payroll: nothing typed, not an amount, or
 *  the amount and its difference (filed less payroll). */
export type FiledQuarter =
  | { state: 'empty' | 'wrong' }
  | { state: 'given'; filed: string; difference: string; ties: boolean };
export function filedAgainst(
  typed: string | undefined,
  fromRuns: string
): FiledQuarter {
  if (!typed?.trim()) return { state: 'empty' };
  // As written on a return: "18.000.000 đ", "18,000,000 VND".
  const filed = wholeDong(typed.replace(/\s*(?:đ|₫|vnđ|vnd|đồng)\s*$/iu, ''));
  if (filed === null) return { state: 'wrong' };
  const d = units(filed) - units(fromRuns);
  return {
    state: 'given',
    filed,
    difference: unitsToString(d),
    ties: d === 0n,
  };
}

export interface QuarterRow {
  quarter: string;
  /** Its own return is on this page: filed on the form from 2026-Q3. */
  ownForm: boolean;
  fromRuns: string;
  filed: FiledQuarter;
}
export function quarterRows(
  ret: PitYear,
  typed: Record<string, string>
): QuarterRow[] {
  return ret.quarters.map((q) => ({
    quarter: q.quarter,
    ownForm: q.form === '05/KK-TNCN',
    fromRuns: q.fromRuns,
    filed: filedAgainst(typed[q.quarter], q.fromRuns),
  }));
}
/** The four together, once each has an amount; else null. */
export function filedTotal(
  rows: QuarterRow[]
): { filed: string; difference: string } | null {
  let filed = 0n;
  let difference = 0n;
  for (const r of rows) {
    if (r.filed.state !== 'given') return null;
    filed += units(r.filed.filed);
    difference += units(r.filed.difference);
  }
  return { filed: unitsToString(filed), difference: unitsToString(difference) };
}
export const quartersDiffer = (rows: QuarterRow[]) =>
  rows
    .filter((r) => r.filed.state === 'given' && !r.filed.ties)
    .map((r) => r.quarter);

/**
 * Non-residents: in the form's figures, not in annex 05-1, which has every
 * resident (get_pit_finalisation `annex.covers`). [35] is their tax.
 */
export function nonResidents(ret: PitYear): { count: number; tax: string } {
  const value = (id: string) =>
    ret.indicators.find((i) => i.id === id)?.value ?? 0;
  return {
    count: Number(value('15')) - ret.annex.rows.length,
    tax: String(value('35')),
  };
}

/** The year as a CSV: plain values, everyone in the annex. */
export function pitYearCsv(
  ret: PitYear,
  o: { missing: string[]; typed: Record<string, string> }
): string {
  const rows: (string | number)[][] = [
    ['form', ret.form],
    ['period', ret.year],
    ['periodLabel', ret.periodLabel],
    ['currency', ret.currency],
    ['preview', ret.preview],
    ['monthsWithNoPayroll', monthsShort(o.missing)],
    [],
    ['indicator', 'label', 'value', 'unit', 'basis'],
    ...ret.indicators.map((i) => [
      `[${i.id}]`,
      i.label,
      i.value,
      i.unit,
      i.basis ?? '',
    ]),
    [],
    ['quarter', 'fromPayroll', 'filed', 'difference'],
    ...quarterRows(ret, o.typed).map((q) => [
      q.quarter,
      q.fromRuns,
      ...(q.filed.state === 'given'
        ? [q.filed.filed, q.filed.difference]
        : ['', '']),
    ]),
    [],
    ['annex', ret.annex.form],
    ['[06]', 'code', 'months', ...ANNEX_COLUMNS.map((c) => `[${c}]`)],
    ['', '', '', ...ANNEX_COLUMNS.map((c) => ANNEX_LABELS[c])],
    ...ret.annex.rows.map((r) => [
      r['06'],
      r.code,
      monthsShort(r.months),
      ...ANNEX_COLUMNS.map((c) => r[c]),
    ]),
    [
      'total',
      '',
      '',
      ...ANNEX_COLUMNS.map((c) => ret.annex.totals[ANNEX_TOTALS[c]]),
    ],
  ];
  return `${rows
    .map((row) => row.map((c) => csvCell(String(c))).join(','))
    .join('\r\n')}\r\n`;
}
/** "05QTTTNCN-2026.csv". */
export const pitYearFileName = (ret: PitYear) =>
  `${ret.form.replace(/\W+/g, '')}-${ret.year}.csv`;
