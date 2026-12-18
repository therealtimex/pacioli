/**
 * Issue 233, round 1: budget against actual gains a percent, a favourable
 * mark by the account's side, the year to date, and the issue's
 * /finance/budget-variance path. Read-only.
 *
 * Lead (team/task/tz1/233/LEAD-OK-233.md): favourable by the account's
 * side; balance sheet rows null, with the reason; YTD from the fiscal
 * year's start.
 *
 * A synthetic US company, fiscal year April to March; all names and
 * figures are made up (rule 9). Budget "Plan 2026" (2026-04..2027-03):
 *   income I     budget 1,000 Apr, May, Jun; actual 1,200, 900, 1,000
 *   expense E    budget 300 Apr, May, 0 Jun;  actual 250, 400, 50
 *   expense E2   budget 100 Apr;              actual 100 Apr (only April)
 *   cash         budget 500 Apr;              actual its movement
 * The VN company's figures (whole đồng) are in testBudgets.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { getFyo, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { handleViewRequest, ViewRoute } from '../viewHttp';
import {
  FAVOURABLE_NOTE,
  varianceFavourable,
  variancePercent,
} from '../tools/budgets';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'budget233-'));
const dbPath = path.join(tmp, 'budget233.books.db');
const TOKEN = 'budget-233-agent-token';
const APPROVER_TOKEN = 'budget-233-approver-token-0123456789';
let server: RunningServer | undefined;
let fyo: Fyo;
const a: Record<string, string> = {};
let seq = 0;

const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `budget-233-${tool}-${++seq}`,
    agentId: 'budget-233-agent',
    reason: 'budget variance test',
    ...input,
  });

async function postJE(date: string, rows: [string, number, number][]) {
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(date),
  });
  for (const [account, debit, credit] of rows)
    await je.append('accounts', {
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    });
  await je.sync();
  await je.submit();
}

const sha = () =>
  ['', '-wal']
    .map((x) => dbPath + x)
    .filter((f) => fs.existsSync(f))
    .map(
      (f) =>
        `${path.basename(f)}:${createHash('sha256')
          .update(fs.readFileSync(f))
          .digest('hex')}`
    )
    .join(' ');

const rowOf = (r: Any, account: string) =>
  r.rows.find((x: Any) => x.account === account && !x.postedOnGroup);
const marks = (p: Any) => [p.variance, p.percent, p.favourable];

test('percent: one decimal, half away from zero, signed as the variance', (t) => {
  const cases: [bigint, bigint, string | null][] = [
    [200n, 1000n, '20.0'],
    [-100n, 1000n, '-10.0'],
    [1n, 3n, '33.3'],
    [2n, 3n, '66.7'],
    [-2n, 3n, '-66.7'],
    [1n, 2000n, '0.1'], // 0.05 %: half, away from zero
    [-1n, 2000n, '-0.1'],
    [1n, 2001n, '0.0'], // just under half
    [0n, 500n, '0.0'],
    [500n, 0n, null], // no budget: no percent
    [-5n, -10n, '-50.0'], // a negative budget: its size, the variance's sign
    [5n, -10n, '50.0'],
    [123456789n, 1000n, '12345678.9'],
  ];
  t.deepEqual(
    cases.map(([v, b]) => variancePercent(v, b)),
    cases.map((c) => c[2])
  );
  t.end();
});

test('favourable: by the account side; on budget and balance sheet null', (t) => {
  t.deepEqual(
    [
      varianceFavourable('Income', 1n),
      varianceFavourable('Income', -1n),
      varianceFavourable('Expense', -1n),
      varianceFavourable('Expense', 1n),
      varianceFavourable('Income', 0n),
      varianceFavourable('Expense', 0n),
      varianceFavourable('Asset', 1n),
      varianceFavourable('Liability', -1n),
      varianceFavourable('Equity', 1n),
    ],
    [true, false, true, false, null, null, null, null, null]
  );
  t.end();
});

test('setup: a US company, fiscal year April to March, one budget', async (t) => {
  fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Budget Variance Co',
    bankName: 'Bank X',
    country: 'United States',
    fiscalYearStart: '2026-04-01',
  } as Any);
  await setupInstance(dbPath, options, fyo);
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  const leaf = (rootType: string) =>
    accounts.filter(
      (x) => x.rootType === rootType && !Number(x.isGroup) && !x.accountType
    );
  a.income = leaf('Income')[0].name;
  a.expense = leaf('Expense')[0].name;
  a.expense2 = leaf('Expense')[1].name;
  a.cash = accounts.find(
    (x) => x.accountType === 'Cash' && !Number(x.isGroup)
  ).name;
  for (const [day, amount] of [
    ['2026-04-10', 1200],
    ['2026-05-10', 900],
    ['2026-06-10', 1000],
  ] as const)
    await postJE(day, [
      [a.cash, amount, 0],
      [a.income, 0, amount],
    ]);
  for (const [day, account, amount] of [
    ['2026-04-12', a.expense, 250],
    ['2026-05-12', a.expense, 400],
    ['2026-06-12', a.expense, 50],
    ['2026-04-20', a.expense2, 100],
  ] as const)
    await postJE(day, [
      [account, amount, 0],
      [a.cash, 0, amount],
    ]);
  await write('set_budget', {
    name: 'Plan 2026',
    fromDate: '2026-04-01',
    toDate: '2027-03-31',
    lines: [
      ...['2026-04', '2026-05', '2026-06'].map((period) => ({
        account: a.income,
        period,
        amount: '1000',
      })),
      { account: a.expense, period: '2026-04', amount: '300' },
      { account: a.expense, period: '2026-05', amount: '300' },
      { account: a.expense2, period: '2026-04', amount: '100' },
      { account: a.cash, period: '2026-04', amount: '500' },
    ],
  });
  t.ok(true, 'set up');
});

test('each month: percent and favourable by side', async (t) => {
  const r = await read('get_budget_variance', {
    budget: 'Plan 2026',
    toPeriod: '2026-06',
  });
  const inc = rowOf(r, a.income);
  const exp = rowOf(r, a.expense);
  const cash = rowOf(r, a.cash);
  t.deepEqual(
    inc.periods.map(marks),
    [
      ['200.00', '20.0', true],
      ['-100.00', '-10.0', false],
      ['0.00', '0.0', null],
    ],
    'income: above budget favourable, below unfavourable, on budget null'
  );
  t.deepEqual(
    exp.periods.map(marks),
    [
      ['-50.00', '-16.7', true],
      ['100.00', '33.3', false],
      ['50.00', null, false],
    ],
    'expense: under budget favourable, over unfavourable; budget 0: no percent, still unfavourable'
  );
  t.deepEqual(
    marks(cash.periods[0]),
    ['350.00', '70.0', null],
    'cash (an asset): its movement 850 against 500; percent, never favourable'
  );
  t.deepEqual(
    [marks(inc.total), marks(exp.total)],
    [
      ['100.00', '3.3', true],
      ['100.00', '16.7', false],
    ],
    'range totals: the same rule'
  );
  const group = r.rows.find(
    (x: Any) => x.isGroup && x.rootType === 'Expense' && x.level === 0
  );
  t.deepEqual(
    marks(group.total),
    ['100.00', '14.3', false],
    'a group: its children summed (700 against 800 actual), then the rule'
  );
  t.equal(r.favourableNote, FAVOURABLE_NOTE, 'the rule is in the answer');
  t.ok(
    /balance sheet account is neither good nor bad/.test(r.favourableNote),
    'with the reason balance sheet rows have none'
  );
  t.equal(r.ytdFrom, undefined, 'no year to date unless asked');
  t.equal(inc.periods[0].ytdBudget, undefined, 'no ytd figures unless asked');
});

test('year to date: from the fiscal year start, though the range starts later', async (t) => {
  const r = await read('get_budget_variance', {
    budget: 'Plan 2026',
    fromPeriod: '2026-05',
    toPeriod: '2026-06',
    cumulative: true,
    ytd: true,
  });
  t.equal(r.ytdFrom, '2026-04', "ytdFrom: the budget's first month");
  const inc = rowOf(r, a.income);
  t.deepEqual(
    inc.periods.map((p: Any) => p.period),
    ['2026-05', '2026-06'],
    'only the range is shown'
  );
  t.deepEqual(
    inc.periods.map((p: Any) => [
      p.ytdBudget,
      p.ytdActual,
      p.ytdVariance,
      p.ytdPercent,
      p.ytdFavourable,
    ]),
    [
      ['2000.00', '2100.00', '100.00', '5.0', true],
      ['3000.00', '3100.00', '100.00', '3.3', true],
    ],
    'income YTD counts April'
  );
  t.deepEqual(
    inc.periods.map((p: Any) => [
      p.cumulativeBudget,
      p.cumulativeActual,
      p.cumulativePercent,
      p.cumulativeFavourable,
    ]),
    [
      ['1000.00', '900.00', '-10.0', false],
      ['2000.00', '1900.00', '-5.0', false],
    ],
    'running figures still count from fromPeriod: YTD favourable, running not'
  );
  const e2 = rowOf(r, a.expense2);
  t.deepEqual(
    e2 &&
      e2.periods.map((p: Any) => [
        p.budget,
        p.actual,
        p.ytdBudget,
        p.ytdActual,
        p.ytdPercent,
        p.ytdFavourable,
      ]),
    [
      ['0.00', '0.00', '100.00', '100.00', '0.0', null],
      ['0.00', '0.00', '100.00', '100.00', '0.0', null],
    ],
    'an account with figures only in April: a row, its YTD on budget'
  );
  t.deepEqual(
    [e2.total.budget, e2.total.actual, e2.total.percent],
    ['0.00', '0.00', null],
    "its range total is the range's"
  );
  const plain = await read('get_budget_variance', {
    budget: 'Plan 2026',
    fromPeriod: '2026-05',
    toPeriod: '2026-06',
  });
  t.equal(
    rowOf(plain, a.expense2),
    undefined,
    'without ytd: no row for it, as before'
  );
  t.deepEqual(
    plain.rows.map((x: Any) => [x.account, x.total]),
    r.rows
      .filter((x: Any) => x.account !== a.expense2 && rowOf(plain, x.account))
      .map((x: Any) => [x.account, x.total]),
    'and every other row the same with or without ytd'
  );
});

test('csv: the new columns after postedOnGroup', async (t) => {
  const r = await read('get_budget_variance', {
    budget: 'Plan 2026',
    fromPeriod: '2026-05',
    toPeriod: '2026-05',
    cumulative: true,
    ytd: true,
    format: 'csv',
  });
  const lines = r.csv.trim().split('\n');
  t.equal(
    lines[0],
    'account,accountNumber,rootType,level,isGroup,disabled,period,budget,actual,variance,cumulativeBudget,cumulativeActual,cumulativeVariance,postedOnGroup,percent,favourable,cumulativePercent,cumulativeFavourable,ytdBudget,ytdActual,ytdVariance,ytdPercent,ytdFavourable'
  );
  const cell = (line: string, column: string) =>
    line.split(',')[lines[0].split(',').indexOf(column)];
  const inc = lines.find((l: string) => l.startsWith(`${a.income},`))!;
  const cash = lines.find((l: string) => l.startsWith(`${a.cash},`))!;
  t.deepEqual(
    [
      'percent',
      'favourable',
      'cumulativeFavourable',
      'ytdPercent',
      'ytdFavourable',
    ].map((c) => cell(inc, c)),
    ['-10.0', '0', '0', '5.0', '1'],
    'income in May: 1 / 0 for favourable'
  );
  t.equal(cell(cash, 'favourable'), '', 'cash: favourable empty (null)');
});

test('the view: ytd=true and the percent and marks', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const view = async (query: Record<string, string>) =>
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'budget-variance' as ViewRoute,
        params: {},
        query,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
  const on = await view({
    budget: 'Plan 2026',
    fromPeriod: '2026-06',
    toPeriod: '2026-06',
    ytd: 'true',
  });
  const off = await view({
    budget: 'Plan 2026',
    fromPeriod: '2026-06',
    toPeriod: '2026-06',
    ytd: 'false',
  });
  const inc = (r: Any) => rowOf(r.payload, a.income).periods[0];
  t.deepEqual(
    [on.status, inc(on).ytdActual, inc(on).ytdPercent, on.payload.ytdFrom],
    [200, '3100.00', '3.3', '2026-04'],
    'ytd=true: the year to date'
  );
  t.deepEqual(
    [off.status, inc(off).ytdActual, inc(off).percent, inc(off).favourable],
    [200, undefined, '0.0', null],
    'ytd=false: none; percent and favourable always'
  );
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});

test('read-only: get_budget_variance and its /finance/budget-variance path write nothing', async (t) => {
  process.env.PACIOLI_AGENT_TOOL_TOKEN = TOKEN;
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Budget Variance Co',
      country: 'United States',
      fiscalYearStart: '2026-04-01',
    } as Any,
  });
  const live = getFyo();
  const tables = [
    'AccountingLedgerEntry',
    'JournalEntry',
    'Budget',
    'BudgetLine',
    'AgentToolCall',
    'AuditRecord',
    'AgentApproval',
  ];
  const counts = async () => {
    const out: Record<string, number> = {};
    for (const name of tables) out[name] = await live.db.count(name);
    return out;
  };
  const before = { files: sha(), rows: await counts() };
  const call = async (route: string, body: Record<string, unknown>) => {
    const res = await fetch(`${server!.url}${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Any };
  };
  for (const body of [
    { budget: 'Plan 2026' },
    { budget: 'Plan 2026', fromPeriod: '2026-05', ytd: true, cumulative: true },
    { budget: 'Plan 2026', ytd: true, format: 'csv' },
  ]) {
    const named = await call('/api/agent-tools/get_budget_variance', body);
    const alias = await call('/api/agent-tools/finance/budget-variance', body);
    t.deepEqual(
      [named.status, alias.status],
      [200, 200],
      `both paths answer ${JSON.stringify(body)}`
    );
    t.deepEqual(alias.body, named.body, 'the path is the same tool');
  }
  t.deepEqual(
    await counts(),
    before.rows,
    `no rows added (${JSON.stringify(before.rows)})`
  );
  t.equal(
    sha(),
    before.files,
    'the database and its WAL are byte for byte the same'
  );
});

test('cleanup: the server', async () => {
  await server?.close();
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  fs.rmSync(tmp, { recursive: true, force: true });
});
