/**
 * issue 103 round 4 (task 103p): US payroll taxes for a quarter, as the
 * views give them (agent-tools usPayrollTaxes.ts, core r98's readers):
 *
 * - `GET /api/view/form-941?year&quarter&stated` → `{ form941 }`;
 * - `GET /api/view/deposit-schedule?year&quarter&stated` → `{ depositSchedule }`;
 * - `GET /api/view/payroll-liabilities?from&to` → `{ payrollLiabilities }`.
 *
 * Every answer is a read-only preview: Pacioli never files or pays. This
 * file reads the page's inputs from the address, makes the three queries,
 * says the refusals and the states in words (i18n keys) and writes the CSV.
 */
import { csvCell } from './vatReturn';

export type DepositScheduleValue = 'monthly' | 'semiweekly';
export type DueStatus = 'paid' | 'late' | 'short' | 'unpaid' | 'open' | 'none';

export interface ScheduleBasis {
  value: DepositScheduleValue | null;
  basis: 'lookback' | 'stated' | 'next-day' | null;
  lookback: {
    from: string;
    to: string;
    covered: boolean;
    total: string | null;
  };
  note: string;
}

export interface DueRow {
  quarter: string;
  kind: 'monthly' | 'semiweekly' | 'next-day' | 'with-return';
  from: string;
  to: string;
  amount: string;
  due: string;
  paid: string;
  paidOn: string | null;
  status: DueStatus;
  daysLate: number | null;
}

export interface Tie {
  tie: string;
  ok: boolean;
  expected: string | null;
  actual: string | null;
  difference: string | null;
  note: string;
}

export interface Form941 {
  preview: true;
  words: string;
  year: number;
  quarter: number;
  from: string;
  to: string;
  runs: string[];
  lines: Record<string, string | number | null>;
  line16: {
    box: 'under-2500' | 'monthly' | 'semiweekly' | null;
    months: { month: string; liability: string }[];
    days: { date: string; liability: string }[];
    total: string;
  };
  schedule: ScheduleBasis;
  dues: DueRow[];
  ties: Tie[];
  notes: string[];
}

export interface DepositSchedule {
  preview: true;
  words: string;
  year: number;
  quarter: number | null;
  schedule: ScheduleBasis;
  dues: DueRow[];
  nextDay: string[];
  becameSemiweekly: string | null;
  /** Quarters a covered prior quarter without taxes kept from the $2,500 rule (v2). */
  priorQuarterZero?: string[];
  notes: string[];
}

export interface Agency {
  agency: string;
  form: string | null;
  accounts: {
    account: string;
    opening: string;
    accrued: string;
    paid: string;
    closing: string;
  }[];
  opening: string;
  accrued: string;
  paid: string;
  closing: string;
  /** By date and amount only (the view keeps nothing per person). */
  deposits: { date: string; amount: string }[];
}

export interface PayrollLiabilities {
  preview: true;
  words: string;
  from: string;
  to: string;
  agencies: Agency[];
}

export interface PayrollTaxes {
  form941: Form941;
  schedule: DepositSchedule;
  liabilities: PayrollLiabilities;
}

/** The years the rates table holds (core's `US_PAYROLL_YEARS`). */
export const PAYROLL_YEARS = ['2026', '2025'] as const;

export interface PayrollInputs {
  year: string;
  quarter: string;
  /** '' (the books decide), 'monthly' or 'semiweekly'. */
  stated: string;
}

/** The last quarter ended on `today` (a year the table holds), else its first. */
export function defaultQuarter(today: string): {
  year: string;
  quarter: string;
} {
  let y = Number(today.slice(0, 4));
  let q = Math.floor((Number(today.slice(5, 7)) - 1) / 3);
  if (q === 0) {
    y -= 1;
    q = 4;
  }
  const newest = Number(PAYROLL_YEARS[0]);
  const oldest = Number(PAYROLL_YEARS[PAYROLL_YEARS.length - 1]);
  if (y > newest) return { year: String(newest), quarter: '4' };
  if (y < oldest) return { year: String(oldest), quarter: '1' };
  return { year: String(y), quarter: String(q) };
}

/** The inputs from the address, with the default quarter where not given. */
export function payrollInputsOf(
  q: Record<string, unknown>,
  today: string
): PayrollInputs {
  const s = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : '');
  const d = defaultQuarter(today);
  const year = (PAYROLL_YEARS as readonly string[]).includes(s('year'))
    ? s('year')
    : d.year;
  const quarter = ['1', '2', '3', '4'].includes(s('quarter'))
    ? s('quarter')
    : d.quarter;
  const stated = ['monthly', 'semiweekly'].includes(s('stated'))
    ? s('stated')
    : '';
  return { year, quarter, stated };
}

/** The quarter's first and last day. */
export function quarterDates(year: string, quarter: string) {
  const q = Number(quarter);
  const pad = (n: number) => String(n).padStart(2, '0');
  const last = new Date(Date.UTC(Number(year), q * 3, 0)).getUTCDate();
  return {
    from: `${year}-${pad(q * 3 - 2)}-01`,
    to: `${year}-${pad(q * 3)}-${pad(last)}`,
  };
}

/** The three views' queries, and the address's. */
export function payrollQueries(i: PayrollInputs) {
  const stated = i.stated ? { stated: i.stated } : {};
  return {
    address: { year: i.year, quarter: i.quarter, ...stated },
    form941: { year: i.year, quarter: i.quarter, ...stated },
    schedule: { year: i.year, quarter: i.quarter, ...stated },
    liabilities: quarterDates(i.year, i.quarter),
  };
}

/** A refusal's words (an i18n key), or null for another error. */
export function payrollRefusalKey(err: unknown): string | null {
  const e = err as { code?: unknown; details?: { reason?: unknown } } | null;
  if (e?.details?.reason === 'PAYROLL_NOT_US')
    return 'payrollTaxes.refused.notUs';
  if (e?.details?.reason === 'PAYROLL_YEAR_UNKNOWN')
    return 'payrollTaxes.refused.year';
  return null;
}

/** Form 941's lines, in the form's order, with their i18n keys. */
export const FORM_941_LINES: readonly (readonly [string, string])[] = [
  ['1', 'payrollTaxes.line.1'],
  ['2', 'payrollTaxes.line.2'],
  ['3', 'payrollTaxes.line.3'],
  ['5a', 'payrollTaxes.line.5a'],
  ['5b', 'payrollTaxes.line.5b'],
  ['5c', 'payrollTaxes.line.5c'],
  ['5d', 'payrollTaxes.line.5d'],
  ['5e', 'payrollTaxes.line.5e'],
  ['5f', 'payrollTaxes.line.5f'],
  ['6', 'payrollTaxes.line.6'],
  ['7', 'payrollTaxes.line.7'],
  ['8', 'payrollTaxes.line.8'],
  ['9', 'payrollTaxes.line.9'],
  ['10', 'payrollTaxes.line.10'],
  ['11', 'payrollTaxes.line.11'],
  ['12', 'payrollTaxes.line.12'],
  ['13', 'payrollTaxes.line.13'],
  ['14', 'payrollTaxes.line.14'],
  ['15a', 'payrollTaxes.line.15a'],
];
/** Lines 5a–5d have two columns: wages and tax. */
export const TWO_COLUMNS = new Set(['5a', '5b', '5c', '5d']);

/** An agency's name: the IRS (941 or 940), a state, a locality. */
export function agencyKey(a: Agency): { key: string; code: string } {
  if (a.agency === 'IRS')
    return {
      key:
        a.form === '940'
          ? 'payrollTaxes.agency.irs940'
          : 'payrollTaxes.agency.irs941',
      code: '',
    };
  const m = /^(State|Locality): (.+)$/.exec(a.agency);
  if (m)
    return {
      key:
        m[1] === 'State'
          ? 'payrollTaxes.agency.state'
          : 'payrollTaxes.agency.locality',
      code: m[2],
    };
  return { key: '', code: a.agency };
}

/**
 * Everything on the page as a CSV: the quarter, the schedule and why, the
 * 941 lines, line 16, the dues, the ties, the agencies. Plain values, as
 * the views give them; the preview words first.
 */
export function payrollTaxesCsv(p: PayrollTaxes): string {
  const f = p.form941;
  const s = p.schedule;
  const rows: string[][] = [
    ['preview', f.words],
    ['year', String(f.year)],
    ['quarter', String(f.quarter)],
    ['schedule', s.schedule.value ?? ''],
    ['scheduleBasis', s.schedule.basis ?? ''],
    ['lookbackFrom', s.schedule.lookback.from],
    ['lookbackTo', s.schedule.lookback.to],
    ['lookbackTotal', s.schedule.lookback.total ?? ''],
    ['nextDay', s.nextDay.join(' ')],
    ['becameSemiweekly', s.becameSemiweekly ?? ''],
    [],
    ['line', 'column1', 'column2'],
    ...FORM_941_LINES.map(([l]) =>
      TWO_COLUMNS.has(l)
        ? [l, String(f.lines[`${l}_1`] ?? ''), String(f.lines[`${l}_2`] ?? '')]
        : [l, String(f.lines[l] ?? ''), '']
    ),
    ['16', f.line16.box ?? '', f.line16.total],
    ...(f.line16.box === 'semiweekly'
      ? f.line16.days.map((d) => ['16 day', d.date, d.liability])
      : f.line16.months.map((m) => ['16 month', m.month, m.liability])),
    [],
    [
      'kind',
      'from',
      'to',
      'amount',
      'due',
      'paid',
      'paidOn',
      'status',
      'daysLate',
    ],
    ...s.dues.map((d) => [
      d.kind,
      d.from,
      d.to,
      d.amount,
      d.due,
      d.paid,
      d.paidOn ?? '',
      d.status,
      d.daysLate === null ? '' : String(d.daysLate),
    ]),
    [],
    ['tie', 'ok', 'expected', 'actual', 'difference'],
    ...f.ties.map((x) => [
      x.tie,
      x.ok ? 'yes' : 'no',
      x.expected ?? '',
      x.actual ?? '',
      x.difference ?? '',
    ]),
    [],
    ['agency', 'form', 'opening', 'accrued', 'paid', 'closing'],
    ...p.liabilities.agencies.map((a) => [
      a.agency,
      a.form ?? '',
      a.opening,
      a.accrued,
      a.paid,
      a.closing,
    ]),
    [],
    ['deposit', 'agency', 'date', 'amount'],
    ...p.liabilities.agencies.flatMap((a) =>
      a.deposits.map((d) => [
        'deposit',
        a.form ? `${a.agency} ${a.form}` : a.agency,
        d.date,
        d.amount,
      ])
    ),
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** "Payroll-taxes-2026-Q2.csv". */
export const payrollTaxesFileName = (p: PayrollTaxes) =>
  `Payroll-taxes-${p.form941.year}-Q${p.form941.quarter}.csv`;
