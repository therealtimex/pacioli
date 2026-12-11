/**
 * core2 r164 (P2 of team/core-dev-2/plan-first-year-15m.md): closing a
 * first fiscal year of another length, at the API.
 *
 * Setup still refuses a year that isn't 12 months (P4), so company L is set
 * up as a calendar 2025 TT133 company and its stated year then written as
 * 2025-10-15..2026-12-31: a first year under 90 days joined with the next
 * (Accounting Law 88/2015 Art. 12(4)). Company C stays a calendar year.
 *
 * - W1 (Product/UX words-core2-r164): a close dated on a day that isn't a
 *   year end is refused naming the year that holds it by both dates and
 *   its end; "first" only for a first year that isn't 12 months.
 * - get_period_close_check's yearEnd gives `fiscalYearStart` (every year)
 *   and `otherLength: true` (only such a first year).
 * - The close covers the whole first year; its year start (4212 → 4211) is
 *   dated 2027-01-01; yearStartTransfer finds no fiscal year starting in
 *   2026.
 * - core-dev's S4-1: years after a stated year ending on a month's last day
 *   end on that month's last day (28 or 29 February); years tile.
 *
 * Synthetic companies only (rule 9).
 */
import { Fyo } from 'fyo';
import * as yearEnd from 'models/closing/yearEnd';
import {
  isTwelveMonths,
  statedFiscalYear,
  yearOfStated,
} from 'models/fiscalYear';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-firstyear164-0123456789';
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const CODES = { income: '5113-05', expense: '64227', cash: '1111' };

function helpers(fyo: Fyo, prefix: string) {
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      agentId: 'firstyear-agent',
      reason: 'first year close test',
      ...input,
    });
  const refusal = async (fn: () => Promise<unknown>): Promise<string> => {
    try {
      await fn();
    } catch (e) {
      return (e as Error).message;
    }
    return '(not refused)';
  };
  const je = async (date: string, ref: string, lines: Any[]) =>
    (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
  const post = async (names: string[]) => {
    const req = await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    });
    await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== names.length)
      throw new Error(
        `posted ${String(out.posted)}: ${JSON.stringify(out.stoppedAt)}`
      );
  };
  const year = async (tag: string, dates: [string, string]) => {
    const a = await je(dates[0], `${tag}-IN`, [
      { account: CODES.cash, debit: '1000000' },
      { account: CODES.income, credit: '1000000' },
    ]);
    const b = await je(dates[1], `${tag}-EX`, [
      { account: CODES.expense, debit: '400000' },
      { account: CODES.cash, credit: '400000' },
    ]);
    await post([a, b]);
  };
  const check = (fromDate: string, toDate: string) =>
    read('get_period_close_check', { fromDate, toDate });
  const close = (toDate: string) =>
    write('create_draft_closing_entries', { toDate });
  return { read, write, refusal, je, post, year, check, close };
}

const l = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(l, __filename, { fiscalYear: 2025 });
const L = helpers(l, 'long164');

const c = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(c, __filename, { fiscalYear: 2025 });
const C = helpers(c, 'cal164');

test('setup: L states 2025-10-15..2026-12-31; a sale in 2025, a cost in 2026', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const settings = await l.doc.getDoc('AccountingSettings');
  await settings.setAndSync('fiscalYearStart', parseCalendarDate('2025-10-15'));
  await settings.setAndSync('fiscalYearEnd', parseCalendarDate('2026-12-31'));
  const stated = await statedFiscalYear(l);
  t.deepEqual(
    [stated?.start, stated?.end, stated?.otherLength],
    ['2025-10-15', '2026-12-31', true],
    'the stated first year, not 12 months'
  );
  t.equal(
    (await statedFiscalYear(c))?.otherLength,
    undefined,
    'C: a 12-month year has no otherLength'
  );
  // 4212 before the first year (dated in the year before it), so the year
  // start of 2025-10-15 is something and 2026's would be too, were a year
  // said to start in 2026.
  await L.post([
    await L.je('2025-10-01', 'L-PRIOR', [
      { account: CODES.cash, debit: '100000' },
      { account: '4212', credit: '100000' },
    ]),
  ]);
  await L.year('L', ['2025-11-10', '2026-05-10']);
  await C.year('C', ['2025-03-10', '2025-04-10']);
  t.end();
});

test('W1: a close on a day that is no year end names the year by both dates and its end', async (t) => {
  t.deepEqual(
    [
      await L.refusal(() => L.close('2026-10-14')),
      await L.refusal(() => L.close('2025-12-31')),
      await C.refusal(() => C.close('2025-06-30')),
    ],
    [
      "2026-10-14 isn't the last day of a fiscal year: it's in the first fiscal year, 2025-10-15 – 2026-12-31, which ends on 2026-12-31.",
      "2025-12-31 isn't the last day of a fiscal year: it's in the first fiscal year, 2025-10-15 – 2026-12-31, which ends on 2026-12-31.",
      "2025-06-30 isn't the last day of a fiscal year: it's in the fiscal year 2025-01-01 – 2025-12-31, which ends on 2025-12-31.",
    ],
    'the long first year (its old 10-14 end and the stub’s 12-31), and a 12-month year'
  );
  t.end();
});

test('get_period_close_check: yearEnd gives fiscalYearStart, and otherLength for the first year only', async (t) => {
  const year = (out: Any) =>
    out.yearEnd
      ? {
          fiscalYearStart: out.yearEnd.fiscalYearStart,
          fiscalYearEnd: out.yearEnd.fiscalYearEnd,
          otherLength: out.yearEnd.otherLength,
          keys: Object.keys(out.yearEnd).slice(0, 3),
        }
      : null;
  t.deepEqual(
    year(await L.check('2026-12-01', '2026-12-31')),
    {
      fiscalYearStart: '2025-10-15',
      fiscalYearEnd: '2026-12-31',
      otherLength: true,
      keys: ['fiscalYearStart', 'fiscalYearEnd', 'otherLength'],
    },
    'L at 2026-12-31: the first year by both dates, otherLength'
  );
  t.equal(
    year(await L.check('2026-10-01', '2026-10-14')),
    null,
    'L at 2026-10-14: no year end'
  );
  t.deepEqual(
    year(await C.check('2025-12-01', '2025-12-31')),
    {
      fiscalYearStart: '2025-01-01',
      fiscalYearEnd: '2025-12-31',
      otherLength: undefined,
      keys: ['fiscalYearStart', 'fiscalYearEnd', 'closingEntries'],
    },
    'C at 2025-12-31: a 12-month year, no otherLength key'
  );
  t.end();
});

test('the close covers the whole first year; its year start is dated 2027-01-01', async (t) => {
  const out = await L.close('2026-12-31');
  t.deepEqual(
    [out.fromDate, out.toDate, out.profit],
    ['2025-10-15', '2026-12-31', '600000.00'],
    'from the first year’s own first day: the 2025 sale and the 2026 cost'
  );
  t.deepEqual(
    (out.entries as Any[]).map((e) => [e.purpose, e.journalEntry.date]),
    [
      ['income', '2026-12-31'],
      ['expense', '2026-12-31'],
      ['result', '2026-12-31'],
      ['yearStart', '2027-01-01'],
    ],
    'three closing drafts on its last day, the year start the next day'
  );
  t.ok(
    String(out.entries[0].journalEntry.userRemark).includes(
      '2025-10-15..2026-12-31'
    ),
    `the remark names the year (W3): ${String(
      out.entries[0].journalEntry.userRemark
    )}`
  );
  t.equal(out.yearStart?.date, '2027-01-01', 'yearStart.date');
  await L.post((out.drafts as Any[]).map((d) => d.name as string));
  const transfer = await yearEnd.yearStartTransfer(l, 2027);
  t.deepEqual(
    [transfer?.date, transfer?.posted.length],
    ['2027-01-01', 1],
    'yearStartTransfer(2027): the posted year start on 2027-01-01'
  );
  t.equal(
    await yearEnd.yearStartTransfer(l, 2026),
    null,
    'yearStartTransfer(2026): no fiscal year starts in 2026'
  );
  const first = await yearEnd.yearStartTransfer(l, 2025);
  t.deepEqual(
    [first?.date, first?.amount.float, first?.direction],
    ['2025-10-15', 100000, 'profit'],
    'yearStartTransfer(2025): the first year’s first day, 4212 before it'
  );
  t.deepEqual(
    (await L.check('2027-12-01', '2027-12-31')).yearStart?.missing,
    [],
    'no year start missing'
  );
  t.end();
});

test('the year after: a calendar year, named without "first"', async (t) => {
  t.equal(
    await L.refusal(() => L.close('2027-06-30')),
    "2027-06-30 isn't the last day of a fiscal year: it's in the fiscal year 2027-01-01 – 2027-12-31, which ends on 2027-12-31."
  );
  const out = await L.check('2027-12-01', '2027-12-31');
  t.deepEqual(
    [
      out.yearEnd?.fiscalYearStart,
      out.yearEnd?.fiscalYearEnd,
      'otherLength' in (out.yearEnd ?? {}),
    ],
    ['2027-01-01', '2027-12-31', false]
  );
  t.end();
});

const addDays = (date: string, days: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const span = (stated: [string, string], day: string) => {
  const y = yearOfStated({ start: stated[0], end: stated[1], months: 0 }, day);
  return `${y.start}..${y.end}`;
};

test('S4-1: years after a stated year ending on a month’s last day end on its last day; no overlap', (t) => {
  t.deepEqual(
    [
      span(['2025-03-01', '2026-02-28'], '2028-02-29'),
      span(['2025-03-01', '2026-02-28'], '2028-03-01'),
      span(['2024-02-29', '2025-02-28'], '2028-02-29'),
      span(['2024-02-29', '2025-02-28'], '2023-03-01'),
      span(['2023-01-01', '2024-02-28'], '2028-02-28'),
      span(['2023-01-01', '2024-02-28'], '2028-02-29'),
    ],
    [
      '2027-03-01..2028-02-29',
      '2028-03-01..2029-02-28',
      '2027-03-01..2028-02-29',
      '2023-03-01..2024-02-28',
      '2027-03-01..2028-02-28',
      '2028-02-29..2029-02-28',
    ],
    'February ends tile: 2028-02-29 in one year only'
  );
  const statedYears: [string, string][] = [
    ['2025-01-01', '2025-12-31'],
    ['2025-03-01', '2026-02-28'],
    ['2025-02-28', '2026-02-27'],
    ['2024-02-29', '2025-02-28'],
    ['2023-01-01', '2024-02-28'],
    ['2025-10-15', '2026-12-31'],
    ['2025-09-15', '2025-12-31'],
  ];
  const broken: string[] = [];
  for (const s of statedYears) {
    const st = { start: s[0], end: s[1], months: 0 };
    let prev = yearOfStated(st, '2015-01-01');
    for (let day = '2015-01-02'; day <= '2035-12-31'; day = addDays(day, 1)) {
      const y = yearOfStated(st, day);
      if (y.start > day || y.end < day) broken.push(`${s[0]} ${day} outside`);
      if (y.start !== prev.start && y.start !== addDays(prev.end, 1))
        broken.push(`${s[0]} ${day} gap/overlap`);
      prev = y;
    }
  }
  t.deepEqual(
    broken.slice(0, 5),
    [],
    'every day 2015..2035 in one year; each year starts the day after the last ends'
  );
  t.end();
});

test('isTwelveMonths: one year, 29 February as setup and luxon state it', (t) => {
  t.deepEqual(
    [
      isTwelveMonths('2025-01-01', '2025-12-31'),
      isTwelveMonths('2025-10-15', '2026-10-14'),
      isTwelveMonths('2024-02-29', '2025-02-28'),
      isTwelveMonths('2024-02-29', '2025-02-27'),
      isTwelveMonths('2025-10-15', '2026-12-31'),
      isTwelveMonths('2025-09-15', '2025-12-31'),
    ],
    [true, true, true, true, false, false]
  );
  t.end();
});

test('close', async (t) => {
  for (const f of [l, c]) await f.close().catch(() => undefined);
  t.end();
});
