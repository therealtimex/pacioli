/**
 * Lead core2-task r119 (Refs #90, r117's chart order): the trial balance
 * reads in the order a reader expects, assets, liabilities, equity (net
 * assets), income, expenses, and in the chart's order within each. Upstream
 * listed equity last (after expenses); the bookkeeper (a Vietnamese chart)
 * and the verifier (the US nonprofit pack) both saw it on v0.4.7.
 *
 * The same root order is the chart order the cash flow and the changes in
 * equity sort by (chartOrderIndex), whatever order a chart file lists its
 * roots in. Totals are unchanged.
 *
 * Three charts: TT133 (Vietnam), the US Standard chart and the US nonprofit
 * pack. Each company is made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import { byChartOrder, chartOrderIndex } from 'reports/statements/ledger';
import { TrialBalance } from 'reports/TrialBalance/TrialBalance';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { approvalsPostingGate } from '../postingGate';
import { Any, APPROVER_TOKEN, harness } from './cashFlowHarness';

const READER_ORDER = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'];
const NOT_PLAIN = new Set([
  'Bank',
  'Cash',
  'Receivable',
  'Payable',
  'Stock',
  'Stock Received But Not Billed',
  'Fixed Asset',
  'Accumulated Depreciation',
  'Depreciation',
  'Round Off',
  'Tax',
  'Temporary',
  'Cost of Goods Sold',
  'Stock Adjustment',
  'Expenses Included In Valuation',
  'Chargeable',
]);

// A leaf to post to, where the first by name won't take a plain line.
const charts: [string, Record<string, unknown>, Record<string, string>][] = [
  [
    'TT133 (Vietnam)',
    {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Thứ Tự Thử (mẫu)',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    },
    {},
  ],
  [
    'the US Standard chart',
    {
      country: 'United States',
      companyName: 'Root Order Sample Co (sample)',
      fiscalYearStart: '2026-01-01',
    },
    {},
  ],
  [
    'the US nonprofit pack',
    {
      country: 'United States',
      companyName: 'Root Order Theatre (sample)',
      fiscalYearStart: '2026-01-01',
      chartOfAccounts: 'us-nonprofit',
    },
    // 3200 takes a line only with its restriction.
    { Equity: '3100 - Net assets without donor restrictions' },
  ],
];

for (const [label, wizard, prefer] of charts) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const { read, je } = harness(fyo, `tbro-${label.replace(/\W+/g, '-')}`);
  const pick = new Map<string, string>();

  test(`${label}: setup, and one entry touching each root type`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, wizard as Any),
      fyo
    );
    const accounts = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'rootType', 'accountType', 'isGroup'],
      orderBy: 'name',
    })) as Any[];
    const leaves = accounts.filter((a) => !Number(a.isGroup));
    pick.set(
      'Cash',
      leaves.find((a) => a.accountType === 'Cash' || a.accountType === 'Bank')
        ?.name
    );
    for (const rt of READER_ORDER)
      pick.set(
        rt,
        prefer[rt] ??
          leaves.find(
            (a) =>
              a.rootType === rt &&
              !NOT_PLAIN.has(String(a.accountType ?? '')) &&
              a.name !== pick.get('Cash')
          )?.name
      );
    t.ok(
      ['Cash', ...READER_ORDER].every((k) => pick.get(k)),
      `a leaf for cash and each root type: ${[...pick.values()].join(' | ')}`
    );
    const at = (k: string) => pick.get(k)!;
    await je('2026-01-05', 'RO-1', [
      { account: at('Cash'), debit: '1000' },
      { account: at('Equity'), credit: '1000' },
    ]);
    await je('2026-02-01', 'RO-2', [
      { account: at('Asset'), debit: '200' },
      { account: at('Liability'), credit: '200' },
    ]);
    await je('2026-03-01', 'RO-3', [
      { account: at('Cash'), debit: '300' },
      { account: at('Income'), credit: '300' },
    ]);
    await je('2026-04-01', 'RO-4', [
      { account: at('Expense'), debit: '100' },
      { account: at('Cash'), credit: '100' },
    ]);
    t.end();
  });

  test(`${label}: get_trial_balance lists assets, liabilities, equity, income, expenses; totals unchanged`, async (t) => {
    const tb = await read('get_trial_balance', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    const seq = (tb.accounts as Any[])
      .map((a) => a.rootType as string)
      .filter((rt, i, all) => i === 0 || all[i - 1] !== rt);
    t.deepEqual(seq, READER_ORDER, 'the rows by root type, each once');
    t.deepEqual(
      Object.keys(tb.rootTypeTotals),
      READER_ORDER,
      'rootTypeTotals in the same order'
    );
    t.deepEqual(
      [tb.totals.debit, tb.totals.credit, tb.balanced],
      [moneyText(fyo, 1600), moneyText(fyo, 1600), true],
      'the period totals: 1,600 each side, balanced'
    );
    t.end();
  });

  test(`${label}: the chart order (cash flow, changes in equity) and upstream's report take the same root order`, async (t) => {
    const order = byChartOrder(await chartOrderIndex(fyo));
    const one = [...READER_ORDER].reverse().map((rt) => pick.get(rt)!);
    const rootOf = new Map(
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name', 'rootType'],
        })) as Any[]
      ).map((a) => [a.name, a.rootType])
    );
    t.deepEqual(
      one.sort(order).map((a) => rootOf.get(a)),
      READER_ORDER,
      'one account of each root type, in chart order'
    );
    t.deepEqual(
      new TrialBalance(fyo).rootTypes,
      READER_ORDER,
      "upstream's Trial Balance report"
    );
    t.end();
  });

  test(`cleanup: ${label}`, async () => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    await fyo.close();
  });
}

function moneyText(fyo: Any, n: number) {
  return fyo.pesa(n).round(2).toString();
}
