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
import { LANGUAGES } from '../locales';
import { periodText } from './format';
import { csvCell } from './vatReturn';
import type { TaxDeadline } from './taxDue';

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
  /** The month it counts in (of payment, issue 446), and how it was found. */
  month?: string;
  monthFrom?: 'paymentDay' | 'payrollPeriod' | 'postingDate';
  postedIn?: string;
  kind?: string;
  why?: string;
  /** cit-quarters: the quarter (1–4) an amount set aside counts in. */
  quarter?: number;
  /** cit-quarters: what a payment settles (opening, Q1 …, ahead). */
  settles?: Record<string, string>;
  afterYearEnd?: boolean;
  /** cit-quarters (issue 400): why it, or this part of it, isn't counted. */
  reason?: string;
  accounts?: string[];
  part?: boolean;
  /** cit-quarters: what came back of a payment, and by which entries. */
  takenBack?: { name: string; date: string; amount: string }[];
}

export interface PitSalary {
  /** YYYY-MM. */
  period: string;
  paidOn: string;
}

export interface PitReturn {
  preview: string;
  form: string;
  period: string;
  declares: 'quarterly';
  periodLabel: string;
  fromDate: string;
  toDate: string;
  /** issue 109 F: when the form and its tax are due. */
  deadline: TaxDeadline | null;
  currency: string;
  /** Issue 446: whose months' salaries these are, and when they were paid. */
  salaries?: PitSalary[];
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
    currency?: string;
    rateSources?: {
      referenceType: string;
      referenceName: string;
      rate: string;
      source: string | null;
      basis: string;
      history: { rate: string; source: string }[];
    }[];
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
  journalEntry?: string;
  period: string;
  payrollDate: string;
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

const YEAR = /^\d{4}$/;
/** issue 109 (vn11): a period of the page: a quarter, or a year from 2026. */
export function pitPeriodOf(v: unknown): string | null {
  return typeof v === 'string' && YEAR.test(v) && v >= '2026'
    ? v
    : pitQuarterOf(v);
}
export const isPitYear = (period: string) => YEAR.test(period);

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

/** The periods to choose, latest first: each year above its own quarters. */
export function pitPeriods(today: string): string[] {
  const out: string[] = [];
  for (const q of pitQuarters(today)) {
    const year = q.slice(0, 4);
    if (!out.includes(year)) out.push(year);
    out.push(q);
  }
  return out;
}

/** The last day of a month, moved from a weekend to the Monday after. */
function lastDay(year: number, month: number): string {
  const d = new Date(Date.UTC(year, month, 0));
  const weekday = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (weekday === 6 ? 2 : weekday === 0 ? 1 : 0));
  return d.toISOString().slice(0, 10);
}
/**
 * What the page opens on: the return that is due next. Once the fourth
 * quarter's day (31 January) has passed, that is last year's, until its own
 * day (31 March); otherwise the quarter just ended.
 */
export function duePeriod(today: string): string {
  const y = Number(today.slice(0, 4));
  return y > 2026 && today > lastDay(y, 1) && today <= lastDay(y, 3)
    ? String(y - 1)
    : lastQuarter(today);
}

/** A period's months, "YYYY-MM": a quarter's three or a year's twelve. */
export function periodMonths(period: string): string[] {
  return isPitYear(period)
    ? Array.from(
        { length: 12 },
        (_, i) => `${period}-${String(i + 1).padStart(2, '0')}`
      )
    : quarterMonths(period);
}

/** Months of one year, short: "1–5, 8–12". */
export function monthsShort(months: string[]): string {
  const ns = [...new Set(months.map((m) => Number(m.slice(5))))].sort(
    (a, b) => a - b
  );
  const out: [number, number][] = [];
  for (const n of ns) {
    const last = out[out.length - 1];
    if (last && last[1] === n - 1) last[1] = n;
    else out.push([n, n]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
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
  'paidOn',
] as const;
type Column = typeof RUN_COLUMNS[number] | 'journalEntry';
const REQUIRED: readonly Column[] = ['month', 'code', 'grossPay', 'dependants'];

/** A heading as compared: no case, accents, spaces or marks ("Mã NV" → manv). */
const headingKey = (v: string) =>
  v
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .replace(/ł/g, 'l')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** A few more headings a payroll sheet uses for the same column. */
const MORE_HEADINGS: Record<Column, string[]> = {
  month: ['period', 'payroll month', 'tháng lương', 'kỳ lương'],
  code: ['employee code', 'mã', 'mã nhân viên', 'kod pracownika'],
  grossPay: ['gross', 'gross salary', 'tổng lương', 'lương', 'brutto'],
  dependants: ['dependents', 'số người phụ thuộc', 'npt'],
  insuranceSalary: ['insurance base', 'lương bảo hiểm', 'lương đóng bhxh'],
  taxExemptPay: ['tax exempt', 'thu nhập miễn thuế', 'lương miễn thuế'],
  resident: ['cư trú?', 'rezydencja'],
  paidOn: [
    'payment date',
    'pay date',
    'ngày trả',
    'ngày chi trả',
    'data wypłaty',
  ],
  journalEntry: [
    'payroll journal entry',
    'bút toán lương',
    'zapis księgowy listy płac',
  ],
};

/**
 * The column each heading names (Product/UX S3-1 on r143): the template's
 * name, each language's heading (`pitReturn.runCol.*`) and a few more.
 */
export function runHeadings(): Map<string, Column> {
  const out = new Map<string, Column>();
  for (const c of [...RUN_COLUMNS, 'journalEntry'] as Column[]) {
    const names = [
      c,
      ...LANGUAGES.map((l) => l.messages[`pitReturn.runCol.${c}`] ?? ''),
      ...MORE_HEADINGS[c],
    ];
    for (const n of names) if (headingKey(n)) out.set(headingKey(n), c);
  }
  return out;
}

/**
 * Same rule as the server's (agent-tools payroll/vnPayroll.ts, agent r186):
 * no nine digits in a row, even with - or _ between them (a tax or ID
 * number written in groups is still one).
 */
export const EMPLOYEE_CODE = /^(?!.*\d(?:[-_]*\d){8})[A-Za-z0-9_-]{1,40}$/;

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

/**
 * Whole đồng as digits, or null (Product/UX S2 on r143: every dot and comma
 * was dropped, so "25,000,000.00" read as 2,500,000,000). A dot, comma or
 * space is read only between groups of three digits, the same one each
 * time; a final ".00" or ",00" (or ".0") of zeros is dropped, with the
 * other mark; anything else ("1.5", "25.000.000,50", "12,34,567") is not an
 * amount. At most `digits` digits.
 */
export function wholeDong(v: string, digits = 15): string | null {
  const s = v.trim();
  const tail = /^(.*?)([.,])0{1,2}$/.exec(s);
  const whole = tail && /\d$/.test(tail[1]) ? tail[1] : s;
  const grouped = /^\d{1,3}([.,\u0020\u00a0\u202f])\d{3}(?:\1\d{3})*$/.exec(
    whole
  );
  if (!grouped && !/^\d+$/.test(whole)) return null;
  if (grouped && tail && whole !== s && grouped[1] === tail[2]) return null;
  const d = whole.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  return d.length <= digits ? d : null;
}
const dong = (v: string) => wholeDong(v, 15);

/** One answer for every line without a day: its month, or the one after it. */
export interface Payday {
  day: number;
  of: 'same' | 'next';
}
/** 31 is the last day of any month, as the server reads it. */
export function paydayOf(month: string, { day, of }: Payday): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + (of === 'next' ? 1 : 0), 0));
  const on = Math.min(day, last.getUTCDate());
  return `${last.toISOString().slice(0, 8)}${String(on).padStart(2, '0')}`;
}

/** "2026-11-05", or "5/11/2026" as Vietnam and Poland write it; else null. */
export function dayWritten(v: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const own = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  const [y, m, d] = iso ? iso.slice(1) : own ? own.slice(1).reverse() : [];
  if (!y) return null;
  const day = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day
    ? day
    : null;
}

const YES = new Set(['', 'yes', 'y', 'true', '1', 'có', 'co', 'tak']);
const NO = new Set(['no', 'n', 'false', '0', 'không', 'khong', 'nie']);

const monthsApart = (month: string, day: string) =>
  (Number(month.slice(0, 4)) - Number(day.slice(0, 4))) * 12 +
  Number(month.slice(5)) -
  Number(day.slice(5, 7));

/** The pasted runs as the page sends them, with the months they are for. */
export interface ParsedRuns {
  runs: PitRun[];
  problems: RunProblem[];
  /** The period's months in which pay was paid, in order. */
  used: string[];
  /** Months whose pay was paid outside the period, left out. */
  left: string[];
}

/**
 * The pasted runs for `quarter` (or a year, "2026"), one run per month: the text as a sheet
 * pasted from a spreadsheet (tabs) or a CSV (commas or semicolons), with a
 * header naming the columns (RUN_COLUMNS, in any order; others ignored).
 * `month` is "YYYY-MM" or the month's number. Returns the runs, or the
 * problems found (nothing is sent then).
 *
 * Issue 446: a line belongs to the period in which it was paid: the day in its
 * own column, else by `payday`, the one answer for all; without either it is a
 * problem. Lines paid outside the period are left out and their months named
 * (Product/UX 14 S2-1: a whole year pasted once serves its quarters too).
 */
export function parseRuns(
  text: string,
  quarter: string,
  region: Region | '',
  missingRunIndexes: number[] = [],
  payday: Payday | null = null
): ParsedRuns {
  const problems: RunProblem[] = [];
  if (!region) problems.push({ line: 0, key: 'pitReturn.problem.region' });
  const lines = text
    .split(/\r?\n/)
    .map((l, i) => ({ l, n: i + 1 }))
    .filter((x) => x.l.trim() !== '');
  if (!lines.length) {
    problems.push({ line: 0, key: 'pitReturn.problem.empty' });
    return { runs: [], problems, used: [], left: [] };
  }
  const head = lines[0].l;
  const sep = head.includes('\t') ? '\t' : head.includes(';') ? ';' : ',';
  const known = runHeadings();
  const at = new Map<Column, number>();
  cells(head, sep).forEach((h, i) => {
    const c = known.get(headingKey(h));
    if (c && !at.has(c)) at.set(c, i);
  });
  const missing = REQUIRED.filter((c) => !at.has(c));
  if (missing.length) {
    problems.push({
      line: lines[0].n,
      key: 'pitReturn.problem.columns',
      params: { columns: missing.join(', ') },
    });
    return { runs: [], problems, used: [], left: [] };
  }
  const months = periodMonths(quarter);
  const year = quarter.slice(0, 4);
  const left = new Set<string>();
  const noDay = new Set<string>();
  const residency = new Map<string, { line: number; resident: boolean }>();
  const groups = new Map<string, PitRun>();
  const sourceLines = new Map<PitRun, { line: number; code: string }[]>();
  for (const { l, n } of lines.slice(1)) {
    const row = cells(l, sep);
    const get = (c: Column) => (at.has(c) ? row[at.get(c)!] ?? '' : '');
    const say = (key: string, params: Record<string, string> = {}) =>
      problems.push({ line: n, key, params });
    const m = get('month');
    const typed = get('paidOn');
    const given = typed ? dayWritten(typed) : null;
    if (typed && !given) {
      say('pitReturn.problem.paidOn', { value: typed.slice(0, 40) });
      continue;
    }
    const paidFor = (x: string) => given ?? (payday && paydayOf(x, payday));
    const isPaidHere = (x: string) =>
      months.includes((paidFor(x) ?? x).slice(0, 7));
    // Only its number: the year in which it was paid here. "12" on the first
    // quarter's return is last December.
    const byNumber = (n: string) => {
      const its = [0, -1, 1].map((k) => `${Number(year) + k}-${n}`);
      const near = its
        .filter((x) => given && Math.abs(monthsApart(x, given)) <= 6)
        .shift();
      return near ?? its.find(isPaidHere) ?? its[0];
    };
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m)
      ? m
      : /^(0?[1-9]|1[0-2])$/.test(m)
      ? byNumber(m.padStart(2, '0'))
      : '';
    const paidOn = month && paidFor(month);
    // The year's own months, and those near it: a sheet can run into the next.
    const near = (day: string) =>
      monthsApart(`${year}-01`, day) <= 3 &&
      monthsApart(`${year}-12`, day) >= -3;
    if (!month || !(near(month) || near(paidOn || month))) {
      say('pitReturn.problem.month', {
        month: m,
        quarter,
        example: months[0],
        number: String(Number(months[0].slice(5))),
      });
      continue;
    }
    if (!paidOn) {
      noDay.add(month);
      continue;
    }
    if (!isPaidHere(month)) {
      left.add(month);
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
    const journalEntry = get('journalEntry').trim();
    if (journalEntry.length > 140 || /[\u0000-\u001f]/.test(journalEntry)) {
      say('pitReturn.problem.journalEntry');
      continue;
    }
    const groupKey = `${month}\u0000${paidOn}\u0000${journalEntry}`;
    const group = groups.get(groupKey) ?? {
      period: month,
      payrollDate: paidOn,
      region: region as Region,
      employees: [],
      ...(journalEntry ? { journalEntry } : {}),
    };
    const list = group.employees;
    if (list.some((e) => e.code === code)) {
      say('pitReturn.problem.twice', { code, month });
      continue;
    }
    // The server refuses the whole return for it: said here, at its line.
    const resident = employee.resident !== false;
    const before = residency.get(code);
    if (before && before.resident !== resident) {
      say('pitReturn.problem.residency', { code, line: String(before.line) });
      continue;
    }
    if (!before) residency.set(code, { line: n, resident });
    list.push(employee);
    sourceLines.set(group, [
      ...(sourceLines.get(group) ?? []),
      { line: n, code },
    ]);
    groups.set(groupKey, group);
  }
  if (noDay.size)
    problems.push({
      line: 0,
      key: 'pitReturn.problem.noDay',
      params: { months: [...noDay].sort().join(', ') },
    });
  if (!problems.length && !groups.size)
    problems.push(
      left.size
        ? {
            line: 0,
            key: 'pitReturn.problem.otherMonths',
            params: { period: quarter, months: monthsShort([...left]) },
          }
        : { line: 0, key: 'pitReturn.problem.empty' }
    );
  const runs = [...groups.values()].sort(
    (a, b) =>
      a.period.localeCompare(b.period) ||
      a.payrollDate.localeCompare(b.payrollDate) ||
      (a.journalEntry ?? '').localeCompare(b.journalEntry ?? '')
  );
  if (at.has('journalEntry'))
    for (const index of missingRunIndexes) {
      const run = runs[index];
      if (run)
        for (const row of sourceLines.get(run) ?? [])
          problems.push({
            line: row.line,
            key: 'pitReturn.problem.entryRequired',
            params: { code: row.code, month: run.period },
          });
    }
  return {
    runs: problems.length ? [] : runs,
    problems,
    used: [...new Set(runs.map((x) => x.payrollDate.slice(0, 7)))].sort(),
    left: [...left].sort(),
  };
}

/** A template to fill: the header, and one synthetic line per month. */
export function runsTemplate(quarter: string, foreignBooks = false): string {
  const rows = [
    [...RUN_COLUMNS, ...(foreignBooks ? ['journalEntry'] : [])],
    // The month as its number: Excel turns 2026-10 into a date (S3-2).
    ...periodMonths(quarter).map((m) => [
      String(Number(m.slice(5))),
      'NV001',
      '15000000',
      '1',
      '',
      '',
      'yes',
      // The month's last day, to be corrected.
      paydayOf(m, { day: 31, of: 'same' }),
      ...(foreignBooks ? [''] : []),
    ]),
  ];
  return `${rows.map((r) => r.join(',')).join('\r\n')}\r\n`;
}

/** The view's refusals by details.reason, in words (keys). */
export const PIT_RETURN_REFUSALS: Record<string, string> = {
  PIT_RETURN_FORM_NOT_VERIFIED: 'pitReturn.refused.beforeForm',
  PIT_RETURN_QUARTERLY_ONLY: 'pitReturn.refused.quarterly',
  PIT_PAYMENT_DAY_REQUIRED: 'pitReturn.refused.noDay',
  PIT_PAYROLL_ENTRY_REQUIRED: 'pitReturn.refused.entryRequired',
  PIT_PAYROLL_ENTRY_INVALID: 'pitReturn.refused.entryInvalid',
  VND_RATE_MISSING: 'vatReturn.refused.missingRates',
};

/** A refusal's words (an i18n key), or null for another error. */
export function pitReturnRefusalKey(err: unknown): string | null {
  const e = err as {
    code?: unknown;
    status?: unknown;
    details?: { reason?: unknown; field?: unknown };
  } | null;
  // A year for hundreds of employees can pass the server's 1 MB (S4-2).
  if (e?.status === 413) return 'pitReturn.refused.tooLarge';
  const reason = typeof e?.details?.reason === 'string' ? e.details.reason : '';
  if (PIT_RETURN_REFUSALS[reason]) return PIT_RETURN_REFUSALS[reason];
  // requireVietnam: a company outside Vietnam.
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

/* ---- "To look at", on both returns (Product/UX 14) ---- */

type Words = (key: string, vars?: Record<string, string | number>) => string;
export interface PitCheck {
  code: string;
  text: string;
  /** The heading's id, and the link's words. */
  to: string;
  go: string;
  /** Entries that part doesn't name itself. */
  entries?: string[];
}
/** "Salaries in it: 2026-11 (paid 5 Dec 2026), …": whose they are, and when. */
export const salariesText = (
  salaries: PitSalary[],
  t: Words,
  day: (d: string) => string
) =>
  t('pitReturn.salaries', {
    list: salaries
      .map((x) =>
        t('pitReturn.salaryPaid', { month: x.period, date: day(x.paidOn) })
      )
      .join(', '),
  });

/** These the ledger's part already lists entry by entry. */
const LISTED = [
  'PIT_POSTED_LATE',
  'PIT_OTHER_QUARTER',
  'PIT_OTHER_YEAR',
  'LEDGER_DIFFERS',
];
/** The ledger's issues as lines that lead to it, in the session's words. */
export function ledgerChecks(
  issues: PitReturn['issues'],
  t: Words
): PitCheck[] {
  return issues.map((i) => {
    const key = `pitReturn.issue.${i.code}`;
    const w = t(key, {
      months: (i.months ?? []).map((m) => periodText(m)).join(', '),
    });
    return {
      code: i.code,
      text: w === key ? i.message : w,
      to: 'pit-ledger',
      go: t('pitReturn.goLedger'),
      entries: LISTED.includes(i.code) ? undefined : i.entries,
    };
  });
}
