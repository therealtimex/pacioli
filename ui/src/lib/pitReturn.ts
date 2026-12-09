/**
 * issue 109 part 2 (ui r143): Vietnam's return of personal income tax
 * withheld from wages, 05/KK-TNCN, as `POST /api/view/pit-return` gives it
 * (agent-tools get_pit_return, agent r182/r183): a read-only preview, for a
 * quarter from 2026-Q3, never filed or submitted.
 *
 * The books keep payroll per account, never per person, so the people
 * come from the quarter's payroll runs, which the page takes as pasted
 * text: one employee per line, by an anonymous code. This file reads that
 * text into the view's `runs` (only the columns below are sent: a pasted
 * sheet's other columns, a name say, never leave the page), checks what it
 * can before sending, says the view's refusals in words, and writes the
 * plain CSV.
 */
import { csvCell } from './vatReturn';

export interface PitIndicator {
  /** "15" … "44", as printed. */
  id: string;
  /** The form's printed label (Vietnamese). */
  label: string;
  /** "Người" (people) or "VNĐ". */
  unit: string;
  /** A count of people, or an amount as a decimal string. */
  value: number | string;
  formula?: string;
  /** [29]–[31]: "secondary" (the form doesn't define the term). */
  basis?: 'secondary';
}

/** A ledger row on 3335 (agent-tools taxLedger docRow). */
export interface TaxLedgerRow {
  schemaName: string;
  name: string;
  date: string;
  amount: string;
  side: 'debit' | 'credit';
  against?: string[];
  /** The payroll month it counts in, and how that month was found. */
  month?: string;
  monthFrom?: 'payrollPeriod' | 'postingDate';
  postedIn?: string;
  kind?: string;
  why?: string;
  /** cit-quarters: the quarter (1–4) an amount set aside counts in. */
  quarter?: number;
  /** cit-quarters: what a payment settles (opening, Q1 …, ahead). */
  settles?: Record<string, string>;
  afterYearEnd?: boolean;
}

export interface PitReturn {
  preview: string;
  form: string;
  period: string;
  declares: 'quarterly';
  periodLabel: string;
  fromDate: string;
  toDate: string;
  currency: string;
  indicators: PitIndicator[];
  notFilled: { ids: string[]; why: string }[];
  people: {
    code: string;
    resident: boolean;
    months: string[];
    taxableIncome: string;
    assessableIncome: string;
    taxWithheld: string;
  }[];
  ledger: {
    account: string;
    ties: boolean;
    withheld: string;
    declared42: string;
    months: {
      month: string;
      fromRuns: string;
      ledger: string;
      difference: string;
      ties: boolean;
    }[];
    withholdings: TaxLedgerRow[];
    latePostings: TaxLedgerRow[];
    otherQuarter: TaxLedgerRow[];
    differences: TaxLedgerRow[];
    paymentsLeftOut: TaxLedgerRow[];
  };
  issues: {
    code: string;
    message: string;
    entries?: string[];
    months?: string[];
  }[];
  note?: string;
}

/** One payroll run as the view takes it (calculate_vn_payroll's input). */
export interface PitRun {
  period: string;
  region: Region;
  employees: {
    code: string;
    grossPay: string;
    dependants: number;
    insuranceSalary?: string;
    taxExemptPay?: string;
    resident?: boolean;
  }[];
}

export type Region = 'I' | 'II' | 'III' | 'IV';
export const REGIONS: readonly Region[] = ['I', 'II', 'III', 'IV'];

/** The first quarter the Circular 89/2026 form applies to. */
export const PIT_FIRST_QUARTER = '2026-Q3';

const QUARTER = /^(\d{4})-Q([1-4])$/;

/** A quarter "YYYY-Qn" from 2026-Q3, else null. */
export function pitQuarterOf(v: unknown): string | null {
  return typeof v === 'string' && QUARTER.test(v) && v >= PIT_FIRST_QUARTER
    ? v
    : null;
}

/** The quarter just ended on `today` (2026-Q3 at the earliest). */
export function lastQuarter(today: string): string {
  const y = Number(today.slice(0, 4));
  const q = Math.ceil(Number(today.slice(5, 7)) / 3);
  const last = q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}`;
  return last < PIT_FIRST_QUARTER ? PIT_FIRST_QUARTER : last;
}

/** The quarters from 2026-Q3 to the one `today` is in, latest first. */
export function pitQuarters(today: string): string[] {
  const y = Number(today.slice(0, 4));
  const q = Math.ceil(Number(today.slice(5, 7)) / 3);
  const out: string[] = [];
  for (let yy = y; yy >= 2026; yy--)
    for (let qq = yy === y ? q : 4; qq >= 1; qq--) {
      const p = `${yy}-Q${qq}`;
      if (p >= PIT_FIRST_QUARTER) out.push(p);
    }
  return out;
}

/** A quarter's three months, "YYYY-MM". */
export function quarterMonths(quarter: string): string[] {
  const m = QUARTER.exec(quarter);
  if (!m) return [];
  const first = (Number(m[2]) - 1) * 3 + 1;
  return [0, 1, 2].map((i) => `${m[1]}-${String(first + i).padStart(2, '0')}`);
}

/** The columns read, as the template names them; the first four needed. */
export const RUN_COLUMNS = [
  'month',
  'code',
  'grossPay',
  'dependants',
  'insuranceSalary',
  'taxExemptPay',
  'resident',
] as const;
type Column = typeof RUN_COLUMNS[number];
const REQUIRED: readonly Column[] = ['month', 'code', 'grossPay', 'dependants'];

/** Same rule as the server's (agent-tools payroll/vnPayroll.ts). */
export const EMPLOYEE_CODE = /^(?!.*\d{9})[A-Za-z0-9_-]{1,40}$/;

/** A problem with the pasted runs: a line (1 = the header), an i18n key. */
export interface RunProblem {
  line: number;
  key: string;
  params?: Record<string, string>;
}

/** Split a line on the sheet's separator, a quoted cell kept whole. */
function cells(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"' && cur === '') quoted = true;
    else if (c === sep) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** Whole đồng: digits, with any grouping ("15,000,000", "15.000.000"). */
function dong(v: string): string | null {
  const s = v.replace(/[\s., ]/g, '');
  return /^\d{1,15}$/.test(s) ? String(Number(s)) : null;
}

const YES = new Set(['', 'yes', 'y', 'true', '1', 'có', 'co', 'tak']);
const NO = new Set(['no', 'n', 'false', '0', 'không', 'khong', 'nie']);

/**
 * The pasted runs for `quarter`, one run per month: the text as a sheet
 * pasted from a spreadsheet (tabs) or a CSV (commas or semicolons), with a
 * header naming the columns (RUN_COLUMNS, in any order; others ignored).
 * `month` is "YYYY-MM" or the month's number. Returns the runs, or the
 * problems found (nothing is sent then).
 */
export function parseRuns(
  text: string,
  quarter: string,
  region: Region | ''
): { runs: PitRun[]; problems: RunProblem[] } {
  const problems: RunProblem[] = [];
  if (!region) problems.push({ line: 0, key: 'pitReturn.problem.region' });
  const lines = text
    .split(/\r?\n/)
    .map((l, i) => ({ l, n: i + 1 }))
    .filter((x) => x.l.trim() !== '');
  if (!lines.length) {
    problems.push({ line: 0, key: 'pitReturn.problem.empty' });
    return { runs: [], problems };
  }
  const head = lines[0].l;
  const sep = head.includes('\t') ? '\t' : head.includes(';') ? ';' : ',';
  const names = cells(head, sep).map((c) => c.toLowerCase());
  const at = new Map<Column, number>();
  for (const c of RUN_COLUMNS) {
    const i = names.indexOf(c.toLowerCase());
    if (i >= 0) at.set(c, i);
  }
  const missing = REQUIRED.filter((c) => !at.has(c));
  if (missing.length) {
    problems.push({
      line: lines[0].n,
      key: 'pitReturn.problem.columns',
      params: { columns: missing.join(', ') },
    });
    return { runs: [], problems };
  }
  const months = quarterMonths(quarter);
  const byMonth = new Map<string, PitRun['employees']>();
  for (const { l, n } of lines.slice(1)) {
    const row = cells(l, sep);
    const get = (c: Column) => (at.has(c) ? row[at.get(c)!] ?? '' : '');
    const say = (key: string, params: Record<string, string> = {}) =>
      problems.push({ line: n, key, params });
    const m = get('month');
    const month = /^\d{4}-\d{2}$/.test(m)
      ? m
      : /^\d{1,2}$/.test(m)
      ? `${quarter.slice(0, 4)}-${m.padStart(2, '0')}`
      : '';
    if (!months.includes(month)) {
      say('pitReturn.problem.month', { month: m, quarter });
      continue;
    }
    const code = get('code');
    if (!EMPLOYEE_CODE.test(code)) {
      say('pitReturn.problem.code', { code: code.slice(0, 40) });
      continue;
    }
    const gross = dong(get('grossPay'));
    if (gross === null) {
      say('pitReturn.problem.amount', { column: 'grossPay' });
      continue;
    }
    const dep = get('dependants') === '' ? '0' : get('dependants');
    if (!/^\d{1,2}$/.test(dep) || Number(dep) > 20) {
      say('pitReturn.problem.dependants', { value: dep });
      continue;
    }
    const employee: PitRun['employees'][number] = {
      code,
      grossPay: gross,
      dependants: Number(dep),
    };
    let ok = true;
    for (const c of ['insuranceSalary', 'taxExemptPay'] as const) {
      const v = get(c);
      if (v === '') continue;
      const d = dong(v);
      if (d === null) {
        say('pitReturn.problem.amount', { column: c });
        ok = false;
      } else employee[c] = d;
    }
    const r = get('resident').toLowerCase();
    if (NO.has(r)) employee.resident = false;
    else if (!YES.has(r)) {
      say('pitReturn.problem.resident', { value: r });
      ok = false;
    }
    if (!ok) continue;
    const list = byMonth.get(month) ?? [];
    if (list.some((e) => e.code === code)) {
      say('pitReturn.problem.twice', { code, month });
      continue;
    }
    list.push(employee);
    byMonth.set(month, list);
  }
  if (!problems.length && !byMonth.size)
    problems.push({ line: 0, key: 'pitReturn.problem.empty' });
  const runs = months
    .filter((m) => byMonth.has(m))
    .map((period) => ({
      period,
      region: region as Region,
      employees: byMonth.get(period)!,
    }));
  return { runs: problems.length ? [] : runs, problems };
}

/** A template to fill: the header, and one synthetic line per month. */
export function runsTemplate(quarter: string): string {
  const rows = [
    [...RUN_COLUMNS],
    ...quarterMonths(quarter).map((m) => [
      m,
      'NV001',
      '15000000',
      '1',
      '',
      '',
      'yes',
    ]),
  ];
  return `${rows.map((r) => r.join(',')).join('\r\n')}\r\n`;
}

/** The view's refusals by details.reason, in words (keys). */
export const PIT_RETURN_REFUSALS: Record<string, string> = {
  PIT_RETURN_FORM_NOT_VERIFIED: 'pitReturn.refused.beforeForm',
  PIT_RETURN_QUARTERLY_ONLY: 'pitReturn.refused.quarterly',
};

/** A refusal's words (an i18n key), or null for another error. */
export function pitReturnRefusalKey(err: unknown): string | null {
  const e = err as {
    code?: unknown;
    details?: { reason?: unknown; field?: unknown };
  } | null;
  const reason = typeof e?.details?.reason === 'string' ? e.details.reason : '';
  if (PIT_RETURN_REFUSALS[reason]) return PIT_RETURN_REFUSALS[reason];
  // requireVietnam: a company outside Vietnam or not in VND.
  if (e?.code === 'BUSINESS_RULE_VIOLATION' && e.details?.field === 'region')
    return 'pitReturn.refused.notVietnam';
  return null;
}

/** An indicator's value as plain text: a count, or the amount string. */
const plain = (v: number | string) => String(v);

/**
 * The return as a CSV, in the form's order (indicator, label, value, unit,
 * basis), then the people by code. Plain values, as the view gives them.
 */
export function pitReturnCsv(r: PitReturn): string {
  const rows: string[][] = [
    ['form', r.form],
    ['period', r.period],
    ['periodLabel', r.periodLabel],
    ['currency', r.currency],
    ['preview', r.preview],
    [],
    ['indicator', 'label', 'value', 'unit', 'basis'],
    ...r.indicators.map((i) => [
      `[${i.id}]`,
      i.label,
      plain(i.value),
      i.unit,
      i.basis === 'secondary' ? 'secondary' : '',
    ]),
    [],
    [
      'code',
      'resident',
      'months',
      'taxableIncome',
      'assessableIncome',
      'taxWithheld',
    ],
    ...r.people.map((p) => [
      p.code,
      p.resident ? 'yes' : 'no',
      p.months.join(' '),
      p.taxableIncome,
      p.assessableIncome,
      p.taxWithheld,
    ]),
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** "05KKTNCN-2026-Q3.csv". */
export const pitReturnFileName = (r: PitReturn) =>
  `${r.form.replace(/\W+/g, '')}-${r.period}.csv`;
