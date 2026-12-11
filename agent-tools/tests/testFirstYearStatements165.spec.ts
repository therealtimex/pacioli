/**
 * core2 r165 (P3 of team/core-dev-2/plan-first-year-15m.md): statements and
 * comparisons around a first fiscal year of another length, at the API.
 * Product/UX's words-core2-r165 (W1–W4).
 *
 * Setup still refuses a year that isn't 12 months (P4), so each company is
 * set up as a calendar 2025 TT133 company and its stated year written after.
 * - L: 2025-10-15..2026-12-31 (14 months and 17 days), then calendar years.
 * - C: a calendar company (12 months): nothing changes.
 * - S: other stated years for the note's length: 2025-11-01..2026-12-31
 *   ("14 months, not 12") and a short first year 2025-09-15..2025-12-31.
 * - T: a short first year 2025-01-01..2025-06-30 then July years: two
 *   fiscal years start in 2025 (verifier-2's r164 S4-3).
 *
 * Synthetic companies only (rule 9).
 */
import { Fyo } from 'fyo';
import * as yearEnd from 'models/closing/yearEnd';
import { isTwelveMonths, yearOfStated } from 'models/fiscalYear';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import {
  FIRST_YEAR_NO_COMPARISON,
  NO_EARLIER_YEAR_NOTE,
  yearLength,
} from '../tools/statements';
import { check, coverage, shapeOfExport } from './typeShape';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-firstyear165-0123456789';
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
      reason: 'first year statements test',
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
  const post = async (entries: [string, Any[]][]) => {
    const names: string[] = [];
    for (const [date, lines] of entries)
      names.push(
        (
          await write('create_draft_journal_entry', {
            date,
            referenceNumber: `${prefix}-${date}`,
            userRemark: `synthetic ${date}`,
            lines,
          })
        ).name as string
      );
    const req = await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    });
    await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== names.length)
      throw new Error(`posted ${String(out.posted)}`);
  };
  const sale = (date: string, amount: string): [string, Any[]] => [
    date,
    [
      { account: CODES.cash, debit: amount },
      { account: CODES.income, credit: amount },
    ],
  ];
  const cost = (date: string, amount: string): [string, Any[]] => [
    date,
    [
      { account: CODES.expense, debit: amount },
      { account: CODES.cash, credit: amount },
    ],
  ];
  const state = async (start: string, end: string) => {
    const settings = await fyo.doc.getDoc('AccountingSettings');
    await settings.setAndSync('fiscalYearStart', parseCalendarDate(start));
    await settings.setAndSync('fiscalYearEnd', parseCalendarDate(end));
  };
  const pl = (fromDate: string, toDate: string, more: Any = {}) =>
    read('get_profit_and_loss', {
      fromDate,
      toDate,
      periodicity: 'none',
      compare: 'previousYear',
      ...more,
    });
  return { read, write, refusal, post, sale, cost, state, pl };
}

const lFyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(lFyo, __filename, { fiscalYear: 2025 });
const L = helpers(lFyo, 'l165');
const cFyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(cFyo, __filename, { fiscalYear: 2025 });
const C = helpers(cFyo, 'c165');
const sFyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(sFyo, __filename, { fiscalYear: 2025 });
const S = helpers(sFyo, 's165');
const tFyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(tFyo, __filename, { fiscalYear: 2025 });
const T = helpers(tFyo, 't165');

const W1 =
  'The year before is the first fiscal year, 2025-10-15 – 2026-12-31: 14 months and 17 days, not 12, so the two columns cover different lengths of time.';

test('setup: L 2025-10-15..2026-12-31 (sale 2025-11-10, cost 2026-05-10, sale 2027-03-10); C calendar', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await L.state('2025-10-15', '2026-12-31');
  await L.post([
    L.sale('2025-11-10', '1000000'),
    L.cost('2026-05-10', '400000'),
    L.sale('2027-03-10', '2000000'),
  ]);
  await C.post([C.sale('2025-03-10', '700000')]);
  t.equal(FIRST_YEAR_NO_COMPARISON, 'otherLength', 'W2 (a), as built');
  t.end();
});

test('W2: the whole first year that isn’t 12 months: no comparison, and why', async (t) => {
  const out = await L.pl('2025-10-15', '2026-12-31');
  t.deepEqual(
    [out.comparative, out.noComparison, out.netProfit.total],
    [
      null,
      { compare: 'previousYear', note: NO_EARLIER_YEAR_NOTE },
      '600000.00',
    ],
    'comparative null, noComparison with the note; the year itself whole'
  );
  t.equal(
    NO_EARLIER_YEAR_NOTE,
    "There's no earlier year in these books to compare with."
  );
  const cf = await L.read('get_cash_flow_statement', {
    fromDate: '2025-10-15',
    toDate: '2026-12-31',
    periodicity: 'none',
    compare: 'previousYear',
  });
  const ce = await L.read('get_changes_in_equity', {
    fromDate: '2025-10-15',
    toDate: '2026-12-31',
    compare: 'previousYear',
  });
  t.deepEqual(
    [
      cf.comparative,
      cf.noComparison?.note,
      ce.comparative,
      ce.noComparison?.note,
    ],
    [null, NO_EARLIER_YEAR_NOTE, null, NO_EARLIER_YEAR_NOTE],
    'the cash flow and the changes in equity the same'
  );
  t.end();
});

test('W1: year 2 compares with the whole first year, with the note and its parts', async (t) => {
  const out = await L.pl('2027-01-01', '2027-12-31');
  const c = out.comparative;
  t.deepEqual(
    [c.fromDate, c.toDate, c.note, c.fiscalYear, 'noComparison' in out],
    [
      '2025-10-15',
      '2026-12-31',
      W1,
      {
        start: '2025-10-15',
        end: '2026-12-31',
        otherLength: true,
        length: { months: 14, days: 17 },
      },
      false,
    ],
    'the whole year before, by both dates, its length in parts'
  );
  t.deepEqual(
    [out.netProfit.total, out.netProfit.comparative.total],
    ['2000000.00', '600000.00'],
    'this year and the whole first year'
  );
  const monthly = await L.pl('2027-01-01', '2027-12-31', {
    periodicity: 'monthly',
  });
  t.deepEqual(
    [
      monthly.periods.length,
      monthly.comparative.periods.length,
      monthly.comparative.periods[0].fromDate,
      monthly.comparative.periods[14].toDate,
    ],
    [12, 15, '2025-10-15', '2026-12-31'],
    'monthly: 12 columns against the first year’s 15'
  );
  const cf = await L.read('get_cash_flow_statement', {
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
    periodicity: 'none',
    compare: 'previousYear',
  });
  const ce = await L.read('get_changes_in_equity', {
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
    compare: 'previousYear',
  });
  t.deepEqual(
    [
      cf.comparative.fromDate,
      cf.comparative.note,
      ce.comparative.fromDate,
      ce.comparative.toDate,
      ce.comparative.note,
      ce.comparative.fiscalYear?.length,
    ],
    [
      '2025-10-15',
      W1,
      '2025-10-15',
      '2026-12-31',
      W1,
      { months: 14, days: 17 },
    ],
    'the cash flow and the changes in equity the same'
  );
  t.end();
});

test('not a whole fiscal year: the same dates a year earlier, as before', async (t) => {
  const q = await L.pl('2027-01-01', '2027-03-31');
  t.deepEqual(
    [q.comparative.fromDate, q.comparative.toDate, 'note' in q.comparative],
    ['2026-01-01', '2026-03-31', false],
    'a quarter of year 2: the quarter a year earlier, no note'
  );
  t.equal(
    await L.refusal(() => L.pl('2025-11-01', '2026-12-31')),
    'compare: previousYear gives 2024-11-01..2025-12-31, which overlaps the range: compare a whole fiscal year, a range of at most a year, or use previousPeriod.',
    'W3: over a year and not a fiscal year'
  );
  t.end();
});

test('C, 12 months: the first year still compares with the calendar year before (W2 (a)); no note', async (t) => {
  const out = await C.pl('2025-01-01', '2025-12-31');
  t.deepEqual(
    [
      out.comparative.fromDate,
      out.comparative.toDate,
      'note' in out.comparative,
      'fiscalYear' in out.comparative,
      'noComparison' in out,
      out.comparative.periods.length,
    ],
    ['2024-01-01', '2024-12-31', false, false, false, 1]
  );
  t.end();
});

test('W1 S3: "14 months, not 12" and a short first year', async (t) => {
  await S.state('2025-11-01', '2026-12-31');
  const a = await S.pl('2027-01-01', '2027-12-31');
  t.deepEqual(
    [a.comparative.note, a.comparative.fiscalYear.length],
    [
      'The year before is the first fiscal year, 2025-11-01 – 2026-12-31: 14 months, not 12, so the two columns cover different lengths of time.',
      { months: 14, days: 0 },
    ]
  );
  await S.state('2025-09-15', '2025-12-31');
  const b = await S.pl('2026-01-01', '2026-12-31');
  const first = await S.pl('2025-09-15', '2025-12-31');
  t.deepEqual(
    [
      b.comparative.note,
      b.comparative.fiscalYear.length,
      first.noComparison?.note,
    ],
    [
      'The year before is the first fiscal year, 2025-09-15 – 2025-12-31: 3 months and 17 days, not 12, so the two columns cover different lengths of time.',
      { months: 3, days: 17 },
      NO_EARLIER_YEAR_NOTE,
    ],
    'a short first year: year 2’s note; the first year itself, none'
  );
  t.deepEqual(
    [
      yearLength('2025-12-10', '2025-12-31'),
      yearLength('2025-01-01', '2025-12-31'),
    ],
    [
      { months: 0, days: 22 },
      { months: 12, days: 0 },
    ]
  );
  t.end();
});

test('W4: a budget covers one whole fiscal year, the long first one too', async (t) => {
  const set = (fromDate: string, toDate: string, name: string) =>
    L.write('set_budget', {
      name,
      fromDate,
      toDate,
      annual: [{ account: CODES.expense, amount: '1500000' }],
    });
  t.equal(
    await L.refusal(() => set('2026-01-01', '2026-12-31', 'Plan 2026')),
    "toDate: 2026-01-01 – 2026-12-31 isn't one fiscal year: 2026-01-01 is in the first fiscal year, 2025-10-15 – 2026-12-31. A budget covers one whole fiscal year."
  );
  t.equal(
    await C.refusal(() =>
      C.write('set_budget', {
        name: 'Plan C',
        fromDate: '2025-03-01',
        toDate: '2026-02-28',
        annual: [{ account: CODES.expense, amount: '1200000' }],
      })
    ),
    "toDate: 2025-03-01 – 2026-02-28 isn't one fiscal year: 2025-03-01 is in the fiscal year 2025-01-01 – 2025-12-31. A budget covers one whole fiscal year."
  );
  t.equal(
    await L.refusal(() => set('2027-01-01', '2027-06-30', 'Plan half')),
    "toDate: 2027-01-01 – 2027-06-30 isn't one fiscal year: 2027-01-01 is in the fiscal year 2027-01-01 – 2027-12-31. A budget covers one whole fiscal year.",
    'on a year’s first day, but not to its end'
  );
  const out = await set('2025-10-15', '2026-12-31', 'Plan first year');
  const lines = out.budget.lines as Any[];
  t.deepEqual(
    [lines.length, lines[0].period, lines[14].period],
    [15, '2025-10', '2026-12'],
    'the first year’s budget spreads over its 15 calendar months'
  );
  t.equal(
    (await set('2027-01-01', '2027-12-31', 'Plan 2027')).budget.lines.length,
    12,
    'year 2: 12 months'
  );
  t.end();
});

test('the answers match their types; the keys testStatementKeyWalk names first-year-only are reached here', async (t) => {
  const cov = coverage();
  const errs: string[] = [];
  const shape = (type: string) =>
    shapeOfExport('agent-tools/viewTypes.ts', type);
  const json = (x: unknown) => JSON.parse(JSON.stringify(x)) as Any;
  const FIRST = { fromDate: '2025-10-15', toDate: '2026-12-31' };
  const Y2 = { fromDate: '2027-01-01', toDate: '2027-12-31' };
  const cmp = { compare: 'previousYear' };
  const tools: [string, string, Any][] = [];
  for (const [name, type] of [
    ['get_profit_and_loss', 'ProfitAndLoss'],
    ['get_cash_flow_statement', 'CashFlow'],
    ['get_changes_in_equity', 'ChangesInEquity'],
  ])
    for (const range of [FIRST, Y2]) {
      tools.push([name, `${type}Answer`, { ...range, ...cmp }]);
      tools.push([
        name,
        `${type}CsvAnswer`,
        { ...range, ...cmp, format: 'csv' },
      ]);
    }
  for (const [name, type, input] of tools)
    check(json(await L.read(name, input)), shape(type), type, errs, cov);
  const view = async (route: string, query: Record<string, string>) => {
    const out = (await handleViewRequest(
      {
        method: 'GET',
        route: route as Any,
        query,
        params: {},
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => lFyo }
    )) as { status: number; payload: Any };
    if (out.status !== 200) throw new Error(`${route} ${out.status}`);
    return json(out.payload);
  };
  for (const [route, key, type] of [
    ['profit-and-loss', 'profitAndLoss', 'ProfitAndLossView'],
    ['cash-flow', 'cashFlow', 'CashFlowView'],
    ['changes-in-equity', 'changesInEquity', 'ChangesInEquityAnswer'],
  ])
    for (const [from, to] of [
      ['2025-10-15', '2026-12-31'],
      ['2027-01-01', '2027-12-31'],
    ])
      check(
        (await view(route, { from, to, compare: 'previousYear' }))[key],
        shape(type),
        type,
        errs,
        cov
      );
  t.deepEqual(
    errs,
    [],
    'the tools (json, csv) and the views match their types'
  );
  const keys = [
    'ProfitAndLossAnswer',
    'ProfitAndLossCsvAnswer',
    'CashFlowAnswer',
    'CashFlowCsvAnswer',
    'ChangesInEquityAnswer',
    'ProfitAndLossView',
    'CashFlowView',
  ].flatMap((x) => [
    `${x}.noComparison`,
    `${x}.comparative.note`,
    `${x}.comparative.fiscalYear`,
  ]);
  t.deepEqual(
    [...keys, 'ChangesInEquityCsvAnswer.noComparison'].filter(
      (k) => !cov.seen.has(k)
    ),
    [],
    'noComparison, comparative.note and comparative.fiscalYear seen in each'
  );
  t.end();
});

const span = (stated: [string, string], day: string) => {
  const y = yearOfStated({ start: stated[0], end: stated[1], months: 0 }, day);
  return `${y.start}..${y.end}`;
};

test('verifier-2 r164 S4-2 (core2 r166b): a stored year one day short of 12 months is a year of another length; the years after it keep its ends', (t) => {
  const short: [string, string] = ['2023-03-01', '2024-02-28'];
  t.deepEqual(
    [
      isTwelveMonths(...short),
      isTwelveMonths('2023-03-01', '2024-02-29'),
      span(short, '2024-02-29'),
      span(short, '2028-02-28'),
      span(short, '2028-02-29'),
      span(short, '2023-02-28'),
    ],
    [
      false,
      true,
      '2024-02-29..2025-02-28',
      '2027-03-01..2028-02-28',
      '2028-02-29..2029-02-28',
      '2022-03-01..2023-02-28',
    ],
    'what verifier-2 read at r164 and again at r165: setup can’t store it (it refuses a year that isn’t 12 months), and no live company has one (the lead’s read of RTA and sandbox-vn); pinned so a change to it is seen'
  );
  t.end();
});

test('verifier-2 r164 S4-1: years before a stated start of 29 February end on February’s last day', (t) => {
  t.deepEqual(
    [
      span(['2024-02-29', '2025-02-28'], '2023-03-01'),
      span(['2024-02-29', '2025-02-28'], '2020-02-29'),
      span(['2024-02-29', '2025-02-28'], '2020-03-01'),
      span(['2024-02-29', '2025-02-28'], '2028-02-29'),
    ],
    [
      '2023-03-01..2024-02-28',
      '2019-03-01..2020-02-29',
      '2020-03-01..2021-02-28',
      '2027-03-01..2028-02-29',
    ],
    'before and after alike: 1 March to February’s last day'
  );
  t.end();
});

test('verifier-2 r164 S4-3: yearStartTransfer by a fiscal year’s first day, for two starts in one calendar year', async (t) => {
  await T.state('2025-01-01', '2025-06-30');
  // 4212 before each start: 2024-12-01 and 2025-03-01.
  const to4212 = (date: string, amount: string): [string, Any[]] => [
    date,
    [
      { account: CODES.cash, debit: amount },
      { account: '4212', credit: amount },
    ],
  ];
  await T.post([to4212('2024-12-01', '100000'), to4212('2025-03-01', '50000')]);
  const of = async (y: number | string) => {
    const r = await yearEnd.yearStartTransfer(tFyo, y);
    return r ? [r.date, r.amount.float] : null;
  };
  t.deepEqual(
    [
      await of('2025-01-01'),
      await of('2025-07-01'),
      await of(2025),
      await of('2025-03-01'),
    ],
    [
      ['2025-01-01', 100000],
      ['2025-07-01', 150000],
      ['2025-07-01', 150000],
      null,
    ],
    'the first start reached by its date; the year still gives the one holding 31 December; a day that starts no year: none'
  );
  t.end();
});

test('close', async (t) => {
  for (const f of [lFyo, cFyo, sFyo, tFyo])
    await f.close().catch(() => undefined);
  t.end();
});
