/**
 * Issue 446: income tax counts when the pay is paid (Decree 253/2026 Art.
 * 46(3)), its cost in the month of the work. So a payroll has two days: the day
 * of payment, by which the tax returns and the tax calendar go, and the date of
 * its entry. The day is read from the call that drafted the entry; nothing is
 * stored for it. Read-only.
 */
import type { Fyo } from 'fyo';
import { AgentToolError } from '../errors';
import { storedCalendarDate } from 'utils/dates';
import { s } from '../spec';
import { AGENT_TOOL_CALL } from '../store';
import { lastDayOf, PayrollInput } from './vnPayroll';

/** The tools that draft a payroll entry, with its `period` (#40, #39). */
export const PAYROLL_TOOLS = [
  'create_draft_vn_payroll_entry',
  'import_payroll_run',
];

export interface PayrollDays {
  /** YYYY-MM, the month the pay is for. */
  period: string;
  /** The day of payment, if the call had it. */
  day: string | null;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-\d{2}-\d{2}/;

type Stored = Record<string, unknown>;
const parsed = (value: unknown): Stored | null => {
  try {
    return (typeof value === 'string' ? JSON.parse(value) : value) as Stored;
  } catch {
    return null;
  }
};
const dayIn = (value: unknown) =>
  typeof value === 'string' && DAY.test(value) ? value.slice(0, 10) : null;
const periodIn = (r: Stored | null) =>
  typeof r?.period === 'string' && MONTH.test(r.period) ? r.period : null;

/**
 * The day whose rules a payroll call took (olderRules.ts); an import has it by
 * other names. It isn't always the day of payment: see `daysOfCall`.
 */
export function daysOfRequest(request: unknown): PayrollDays | null {
  const r = parsed(request);
  const period = periodIn(r);
  if (!r || !period) return null;
  return { period, day: dayIn(r.payrollDate ?? r.paymentDate ?? r.date) };
}

/**
 * The day of payment, only where the call says it. An import's `date` is its
 * entry's, and so was `payrollDate` before v0.4.82. A call made since then has
 * `rulesOf` in the run it answered (issue 438).
 */
export function daysOfCall(call: {
  request: unknown;
  response?: unknown;
}): PayrollDays | null {
  const r = parsed(call.request);
  const period = periodIn(r);
  if (!r || !period) return null;
  const run = parsed(call.response)?.run as Stored | undefined;
  return {
    period,
    day: dayIn(r.paymentDate) ?? (run?.rulesOf ? dayIn(r.payrollDate) : null),
  };
}

/** Null: no payroll call drafted the entry. */
export async function payrollDaysOf(
  fyo: Fyo,
  journalEntry: string
): Promise<PayrollDays | null> {
  const rows = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
    fields: ['request', 'response'],
    filters: {
      tool: ['in', PAYROLL_TOOLS],
      referenceType: 'JournalEntry',
      referenceName: journalEntry,
    } as never,
  })) as { request: unknown; response: unknown }[];
  for (const call of rows) {
    const days = daysOfCall(call);
    if (days) return days;
  }
  return null;
}

/**
 * The entry's date: the cost belongs to the month of the work, so pay that is
 * paid in another month is dated on the nearest day of its own: December's
 * salary paid in January on 31 December, January's paid before Tết on 1 January.
 */
export const entryDateOf = (o: {
  period: string;
  payrollDate?: string;
  entryDate?: string;
}): string => {
  const last = lastDayOf(o.period);
  if (o.entryDate) return o.entryDate;
  if (!o.payrollDate || o.payrollDate > last) return last;
  const first = `${o.period}-01`;
  return o.payrollDate < first ? first : o.payrollDate;
};

/** For a return: the day of payment of an entry that has none in the books. */
export const paidOnSpec = s.optional(
  s.array(
    s.object({
      journalEntry: s.string({ max: 140, description: 'The payroll entry.' }),
      day: s.date('The day its pay was paid, as the Human says.'),
    }),
    {
      max: 100,
      description:
        'The day of payment of payroll entries that Pacioli has none for (issue PIT_PAYMENT_DAY_UNKNOWN names them), such as one made by hand. Nothing is stored.',
    }
  )
);
/** One answer for every run, such as "always on the 5th of the next month". */
export const paydaySpec = s.optional(
  s.object({
    day: s.int({
      min: 1,
      max: 31,
      description: 'The day of the month; 31 is the last day of any month.',
    }),
    of: s.enum(
      ['same', 'next'] as const,
      'The month of the work, or the month after it.'
    ),
  })
);
export type Payday = { day: number; of: 'same' | 'next' };

export function paydayOf(period: string, { day, of }: Payday): string {
  const [year, month] = [Number(period.slice(0, 4)), Number(period.slice(5))];
  const last = new Date(Date.UTC(year, month + (of === 'next' ? 1 : 0), 0));
  const on = Math.min(day, last.getUTCDate());
  return `${last.toISOString().slice(0, 8)}${String(on).padStart(2, '0')}`;
}

export type PaidOn = { journalEntry: string; day: string };

/** "2026-10-05" → "2026-Q4"; also of a month. */
export const quarterOf = (day: string) =>
  `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`;

type Run = PayrollInput & { journalEntry?: string };

/**
 * The runs, each with its day of payment: the return's figures depend on it. A
 * missing one is taken from the books if they have it for sure: from the call
 * that drafted the entry, or from all of the month's, if they were paid in one
 * month and there is one for each run. Otherwise it is asked for, and there are no figures; also where the
 * books and `payday` have different months, so that neither wins in silence.
 */
export async function runsWithDays<T extends Run>(
  fyo: Fyo,
  runs: T[],
  payday?: Payday
): Promise<(T & { payrollDate: string })[]> {
  const live = runs.every((r) => r.payrollDate) ? [] : await liveCalls(fyo);
  const missing: { index: number; period: string; entryDates?: string[] }[] =
    [];
  const differ: {
    index: number;
    period: string;
    books: string;
    payday: string;
  }[] = [];
  const out = runs.map((run, index) => {
    const name = run.journalEntry?.trim();
    const its = live.filter((c) =>
      name ? c.name === name : c.period === run.period
    );
    const months = new Set(its.map((c) => c.day?.slice(0, 7)));
    // More runs than entries: one of them isn't in these, so its day isn't.
    const isBooked =
      !!name ||
      runs.filter((r) => r.period === run.period).length <= its.length;
    const known = isBooked && months.size === 1 ? its[0].day : null;
    const answer =
      payday && MONTH.test(run.period) ? paydayOf(run.period, payday) : null;
    const other = its.find(
      (c) => c.day && answer && c.day.slice(0, 7) !== answer.slice(0, 7)
    );
    if (!run.payrollDate && answer && other?.day)
      differ.push({
        index,
        period: run.period,
        books: other.day,
        payday: answer,
      });
    const payrollDate = run.payrollDate ?? known ?? answer;
    if (!payrollDate) {
      const entryDates = its.flatMap((c) => (c.day ? [] : [c.dated]));
      missing.push({
        index,
        period: run.period,
        ...(entryDates.length ? { entryDates } : {}),
      });
    }
    return { ...run, payrollDate: payrollDate ?? '' };
  });
  if (differ.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `${differ
        .map(
          (x) =>
            `The books have ${x.books} for the salary of ${x.period}, and your answer gives ${x.payday}.`
        )
        .join(
          ' '
        )} Ask the Human which is right, and give each of those runs its \`payrollDate\`.`,
      { reason: 'PIT_PAYMENT_DAYS_DIFFER', field: 'runs', runs: differ }
    );
  const hints = missing.flatMap((m) =>
    (m.entryDates ?? []).map((d) => `${m.period} is dated ${d}`)
  );
  if (missing.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `Pacioli needs the day on which each salary was paid: the tax belongs to the quarter of that day. Ask the Human for ${[
        ...new Set(missing.map((m) => m.period)),
      ].join(
        ', '
      )}. Don’t assume a day. If it is always the same, such as the 5th of the next month, one answer does: give \`payday\`. Otherwise give each run its \`payrollDate\`.${
        hints.length
          ? ` The books only have the entry’s date (${[...new Set(hints)].join(
              '; '
            )}): ask whether it was paid on that day.`
          : ''
      }`,
      { reason: 'PIT_PAYMENT_DAY_REQUIRED', field: 'runs', runs: missing }
    );
  return out;
}

/** The payroll calls whose entries aren't cancelled. */
async function liveCalls(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
    fields: ['request', 'response', 'referenceName'],
    filters: {
      tool: ['in', PAYROLL_TOOLS],
      referenceType: 'JournalEntry',
    } as never,
  })) as { request: unknown; response: unknown; referenceName: string }[];
  const entries = (await fyo.db.getAllRaw('JournalEntry', {
    fields: ['name', 'date'],
    filters: { cancelled: false },
  })) as { name: string; date: string }[];
  const dates = new Map(
    entries.map((e) => [e.name, storedCalendarDate(e.date) ?? ''])
  );
  return rows.flatMap(({ referenceName: name, ...call }) => {
    const days = dates.has(name) ? daysOfCall(call) : null;
    return days ? [{ name, dated: dates.get(name)!, ...days }] : [];
  });
}

/** Which month's salary a return has, and when it was paid. */
export interface Salary {
  period: string;
  paidOn: string;
}
export function salariesOf(
  runs: { period: string; payrollDate: string }[]
): Salary[] {
  const key = (x: Salary) => `${x.paidOn} ${x.period}`;
  const all = runs.map((r) => ({ period: r.period, paidOn: r.payrollDate }));
  return [...new Map(all.map((x) => [key(x), x])).values()].sort((a, b) =>
    key(a) < key(b) ? -1 : 1
  );
}

/** The first and last quarters whose returns Pacioli may have made by period. */
const BY_PERIOD = { from: '2026-Q3', to: '2026-Q4' };

/**
 * Before v0.4.87 a salary counted in the quarter of its period. A return filed
 * like that has it already, and lacks the one paid in its first month.
 */
export function filedBeforeIssues(
  salaries: Salary[],
  form: 'quarter' | 'year',
  label: string
) {
  const moved = salaries.filter(({ period, paidOn }) => {
    const before = quarterOf(period);
    return (
      before < quarterOf(paidOn) &&
      before >= BY_PERIOD.from &&
      before <= BY_PERIOD.to
    );
  });
  if (!moved.length) return [];
  const quarters = [...new Set(moved.map((x) => quarterOf(x.period)))];
  const list = quarters.join(', ');
  const isYear = form === 'year';
  return [
    {
      code: 'PIT_FILED_BY_PERIOD',
      quarters,
      salaries: moved,
      message: `${label} has the salary of ${moved
        .map((x) => `${x.period}, paid on ${x.paidOn}`)
        .join('; ')}. Pacioli used to count it in the quarter ${
        isYear ? 'of the work' : 'before'
      }. Did the return you filed for ${list} have it? Don’t take it out here: show ${
        isYear ? 'the returns' : 'both returns'
      } to your accountant, who decides on a supplementary return for ${list}. Also check whether ${list} has the salary paid in its first month.`,
    },
  ];
}
