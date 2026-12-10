/**
 * Pacioli (#103 round 1, lead core-task r97; plan §1c): `PayrollRun`, one
 * imported payroll run's totals by column, pay date and headcount. The
 * payroll import writes it beside the run's journal entries (contract r97,
 * agent-dev's round F); round 2's 941 preview reads it.
 *
 * - **Totals and a count only**, by default. No employee code, row or
 *   personal data is stored: the sheet stays only as its SHA-256, as in #39.
 * - **Per employee, only by the company's choice** (plan §1d, core r104):
 *   with the mapping's `keepEmployeeTotals`, the run also keeps each
 *   anonymous code's totals of the W-2 columns (`EMPLOYEE_TOTAL_COLUMN`:
 *   the wage bases and the taxes withheld), never a name, ID or other row.
 * - **Its journal entry is the truth.** A run whose accrual is a draft,
 *   discarded or cancelled is skipped by readers (`postedPayrollRuns`), so
 *   nothing cascades.
 * - **US runs carry their checks** (models/payroll/us/checks.ts), stored
 *   and returned. Other countries' runs store none.
 */
import type { Fyo } from 'fyo';
import { getCurrencyMinorUnit } from 'utils/currency';
import { ModelNameEnum } from 'models/types';
import { reportingPack, US_NONPROFIT } from 'models/statements/packWords';
import { storedCalendarDate } from 'utils/dates';
import { RunCheck, RunColumnTotal, usRunChecks } from './us/checks';

const KINDS = ['gross', 'deduction', 'employer', 'net', 'basis'];
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LABEL = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
// Cents at most (core-verify r61 S4-2; the US checks read cents, and USD
// has two), unless the company's currency has a finer minor unit (KWD, BHD,
// OMR: three decimals), which a run keeps (core r101, agent r185 S4).

/** The most decimals a run's totals may carry for this company. */
export function payrollRunDecimals(fyo: Fyo): number {
  const currency = fyo.singles.SystemSettings?.currency as string | undefined;
  return Math.max(2, getCurrencyMinorUnit(currency)?.decimals ?? 2);
}
const SHA = /^[0-9a-f]{64}$/;
/** An anonymous employee code, as the import accepts it. */
const CODE = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * The columns kept per employee when the company chooses (plan §1d): the
 * wage bases and the taxes withheld, what a W-2 and the per-employee
 * checks need. Gross and net pay, employer taxes and other deductions
 * aren't kept.
 */
export const EMPLOYEE_TOTAL_COLUMN =
  /^(fit_wages|ss_wages|ss_tips|medicare_wages|addl_medicare_wages|futa_wages|fit_withheld|ss_employee|medicare_employee|addl_medicare|state_wages_[A-Z]{2}|state_withheld_[A-Z]{2}|suta_wages_[A-Z]{2}|local_wages_[A-Za-z0-9]+|local_withheld_[A-Za-z0-9]+)$/;

/** Each anonymous code's totals by column (decimal strings). */
export type EmployeeTotals = Record<string, Record<string, string>>;

export interface PayrollRunInput {
  mapping: string;
  period: string;
  runLabel: string;
  /** The day wages were paid (YYYY-MM-DD): the 941 counts wages when paid. */
  payDate: string;
  employees: number;
  columns: RunColumnTotal[];
  journalEntry: string;
  netPayment: string | null;
  sheetSha256: string;
  /** Only when the mapping keeps employee totals (plan §1d); else null. */
  employeeTotals?: EmployeeTotals | null;
}

export interface PayrollRunRecord extends PayrollRunInput {
  name: string;
  checks: RunCheck[];
}

/** Writes the run's record; returns its name and its checks. */
export async function recordPayrollRun(
  fyo: Fyo,
  run: PayrollRunInput
): Promise<{ name: string; checks: RunCheck[] }> {
  if (!PERIOD.test(run.period))
    throw new Error(`period: not YYYY-MM: ${run.period}`);
  if (!DAY.test(run.payDate))
    throw new Error(`payDate: not YYYY-MM-DD: ${run.payDate}`);
  if (!LABEL.test(run.runLabel))
    throw new Error(`runLabel: not a label: ${run.runLabel}`);
  if (!Number.isInteger(run.employees) || run.employees < 1)
    throw new Error(`employees: not a positive count: ${run.employees}`);
  if (!SHA.test(run.sheetSha256)) throw new Error('sheetSha256: not a SHA-256');
  const us = fyo.singles.SystemSettings?.countryCode === 'us';
  const places = payrollRunDecimals(fyo);
  const amount = new RegExp(`^-?\\d+(\\.\\d{1,${places}})?$`);
  for (const c of run.columns)
    if (!KINDS.includes(c.kind) || !amount.test(c.total))
      throw new Error(`columns: ${c.column}: kind ${c.kind}, total ${c.total}`);
  for (const [i, [code, cols]] of Object.entries(
    run.employeeTotals ?? {}
  ).entries()) {
    // The code isn't repeated: one shaped like an SSN mustn't reach a log.
    if (!CODE.test(code) || /\d{9}/.test(code.replace(/[-_]/g, '')))
      throw new Error(
        `employeeTotals: code ${
          i + 1
        } isn't an anonymous code (letters, digits, "-" and "_", no run of 9 digits)`
      );
    for (const [c, v] of Object.entries(cols))
      if (!EMPLOYEE_TOTAL_COLUMN.test(c) || !amount.test(v))
        throw new Error(`employeeTotals: ${code}: ${c} ${v}`);
  }

  const checks = us
    ? usRunChecks({
        payDate: run.payDate,
        employees: run.employees,
        columns: run.columns,
        nonprofit: (await reportingPack(fyo)) === US_NONPROFIT,
      })
    : [];

  const prefix = `PRUN-${run.period}-${run.runLabel}-`;
  // core-verify r61 S4-1: "_" in a label is a LIKE wildcard and SQLite's
  // LIKE ignores case, so the LIKE only narrows. The next number is one
  // past this label's highest (not a count, which a deletion would make
  // collide).
  const highest = (
    (await fyo.db.getAllRaw(ModelNameEnum.PayrollRun, {
      fields: ['name'],
      filters: { name: ['like', `${prefix}%`] },
    })) as { name: string }[]
  )
    .filter(
      (r) =>
        r.name.startsWith(prefix) && /^\d+$/.test(r.name.slice(prefix.length))
    )
    .reduce((m, r) => Math.max(m, Number(r.name.slice(prefix.length))), 0);
  const name = `${prefix}${highest + 1}`;
  await fyo.doc
    .getNewDoc(ModelNameEnum.PayrollRun, {
      name,
      mapping: run.mapping,
      period: run.period,
      runLabel: run.runLabel,
      payDate: run.payDate,
      employees: run.employees,
      columns: JSON.stringify(run.columns),
      checks: JSON.stringify(checks),
      journalEntry: run.journalEntry,
      netPayment: run.netPayment,
      sheetSha256: run.sheetSha256,
      employeeTotals: run.employeeTotals
        ? JSON.stringify(run.employeeTotals)
        : null,
    })
    .sync();
  return { name, checks };
}

/** A stored Date field as its calendar day, in any time zone (lead r129). */
function day(v: unknown): string {
  return storedCalendarDate(v as string) ?? '';
}

/**
 * The runs whose accrual journal entry is posted (submitted, not
 * cancelled), paid from `from` to `to` (inclusive, YYYY-MM-DD), by pay date.
 */
export async function postedPayrollRuns(
  fyo: Fyo,
  from: string,
  to: string
): Promise<PayrollRunRecord[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PayrollRun, {
    fields: [
      'name',
      'mapping',
      'period',
      'runLabel',
      'payDate',
      'employees',
      'columns',
      'checks',
      'journalEntry',
      'netPayment',
      'sheetSha256',
      'employeeTotals',
    ],
    orderBy: 'payDate',
    order: 'asc',
  })) as Record<string, unknown>[];
  const posted = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { submitted: true, cancelled: false },
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  return rows
    .map((r) => ({
      name: String(r.name),
      mapping: String(r.mapping),
      period: String(r.period),
      runLabel: String(r.runLabel),
      payDate: day(r.payDate),
      employees: Number(r.employees),
      columns: JSON.parse(String(r.columns)) as RunColumnTotal[],
      checks: JSON.parse(String(r.checks ?? '[]')) as RunCheck[],
      journalEntry: String(r.journalEntry),
      netPayment: (r.netPayment as string | null) ?? null,
      sheetSha256: String(r.sheetSha256),
      employeeTotals: r.employeeTotals
        ? (JSON.parse(String(r.employeeTotals)) as EmployeeTotals)
        : null,
    }))
    .filter(
      (r) => posted.has(r.journalEntry) && r.payDate >= from && r.payDate <= to
    );
}

/**
 * A journal entry's delete releases the runs that point to it (agent-dev's
 * r185 ask, contract r97 C): a run whose accrual is deleted goes with it;
 * a run whose net-pay entry is deleted keeps its record, without it. The
 * Links are foreign keys with ON DELETE RESTRICT, so without this neither
 * draft could be discarded. Called from JournalEntry.beforeDelete, inside
 * the delete's transaction; a posted entry is refused before it runs.
 */
export async function releasePayrollRunsOf(
  fyo: Fyo,
  entry: string
): Promise<void> {
  const of = (field: 'journalEntry' | 'netPayment') =>
    fyo.db.getAllRaw(ModelNameEnum.PayrollRun, {
      fields: ['name'],
      filters: { [field]: entry },
    }) as Promise<{ name: string }[]>;
  for (const r of await of('journalEntry'))
    await fyo.db.delete(ModelNameEnum.PayrollRun, r.name);
  for (const r of await of('netPayment'))
    await fyo.db.update(ModelNameEnum.PayrollRun, {
      name: r.name,
      netPayment: null,
    });
}
