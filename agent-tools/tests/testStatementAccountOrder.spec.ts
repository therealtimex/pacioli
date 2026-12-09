/**
 * #89 S4-2 (lead core2-task r117, follow-up 5): on a Standard company,
 * whose chart has no account numbers, the trial balance, the cash flow's
 * line accounts and changes in equity's accounts list accounts in the
 * chart's order, as the balance sheet and the P&L have since task 89 v2,
 * not by name. The chart's order: walked depth first, a group's children in
 * the order setup made them (numbered ones in number order). An account
 * added later sits under its parent, after the siblings made before it.
 *
 * - The trial balance: Assets Bank, Cash, then Plants and Machineries
 *   before Buildings (Fixed Assets in the chart's order), then "Audio
 *   Equipment (sample)", added after setup; Income Sales,
 *   Service, then Discounts (Direct before Indirect Income); Equity Capital
 *   Stock before "Additional Paid-in Capital (sample)", added after setup.
 *   Its asset and equity rows are in the balance sheet's order.
 * - The cash flow: the investing line's accounts Plants and Machineries,
 *   Buildings, then the audio equipment.
 * - Changes in equity: Capital Stock … Retained Earnings, then the added
 *   account.
 *
 * All names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { Any, APPROVER_TOKEN, harness, rows } from './cashFlowHarness';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const { read, je } = harness(fyo, 'order-us');
const PAID_IN = 'Additional Paid-in Capital (sample)';
const AUDIO = 'Audio Equipment (sample)';

test('a Standard company: statements list accounts in the chart order', async (t) => {
  try {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Order Sample Co (sample)',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.doc
      .getNewDoc('Account', {
        name: PAID_IN,
        parentAccount: 'Equity',
        rootType: 'Equity',
        isGroup: false,
      })
      .sync();
    await fyo.doc
      .getNewDoc('Account', {
        name: AUDIO,
        parentAccount: 'Fixed Assets',
        rootType: 'Asset',
        isGroup: false,
      })
      .sync();

    await je('2026-01-02', 'CAP-1', [
      { account: 'Cash', debit: '10000' },
      { account: 'Capital Stock', credit: '9000' },
      { account: PAID_IN, credit: '1000' },
    ]);
    await je('2026-01-05', 'BNK-1', [
      { account: 'Bank', debit: '3000' },
      { account: 'Cash', credit: '3000' },
    ]);
    await je('2026-02-01', 'FA-1', [
      { account: 'Buildings', debit: '2000' },
      { account: 'Plants and Machineries', debit: '1000' },
      { account: AUDIO, debit: '500' },
      { account: 'Cash', credit: '3500' },
    ]);
    await je('2026-03-01', 'INC-1', [
      { account: 'Cash', debit: '700' },
      { account: 'Discounts', debit: '50' },
      { account: 'Service', credit: '500' },
      { account: 'Sales', credit: '250' },
    ]);
    await je('2026-03-02', 'EXP-1', [
      { account: 'Write Off', debit: '30' },
      { account: 'Administrative Expenses', debit: '100' },
      { account: 'Cash', credit: '130' },
    ]);

    const tb = await read('get_trial_balance', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    const of = (rootType: string) =>
      (tb.accounts as Any[])
        .filter((a) => a.rootType === rootType)
        .map((a) => a.account);
    t.deepEqual(
      [of('Asset'), of('Income'), of('Expense'), of('Equity')],
      [
        ['Bank', 'Cash', 'Plants and Machineries', 'Buildings', AUDIO],
        ['Sales', 'Service', 'Discounts'],
        ['Administrative Expenses', 'Write Off'],
        ['Capital Stock', PAID_IN],
      ],
      'the trial balance: within each root type the chart order (Plants and Machineries before Buildings, Direct before Indirect Income, the account added after setup last), not by name'
    );

    const bs = await read('get_balance_sheet', { date: '2026-12-31' });
    const leaves = (section: Any) =>
      (section.accounts as Any[])
        .filter((a) => !a.isGroup && a.balance !== '0.00')
        .map((a) => a.account);
    t.deepEqual(
      [leaves(bs.asset), leaves(bs.equity)],
      [of('Asset'), of('Equity')],
      'the balance sheet lists the same asset and equity accounts in the same order'
    );

    // The chart walked depth first: the audio equipment, made after setup,
    // sits with Fixed Assets, before Temporary Accounts' Temporary Opening
    // (made by setup), not after every account setup made.
    const all = await read('get_trial_balance', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      includeZeroAccounts: true,
    });
    const assets = (all.accounts as Any[])
      .filter((a) => a.rootType === 'Asset')
      .map((a) => a.account);
    const from = assets.indexOf('Accumulated Depreciation');
    t.deepEqual(
      assets.slice(from, from + 3),
      ['Accumulated Depreciation', AUDIO, 'Temporary Opening'],
      'with includeZeroAccounts: the account added to Fixed Assets after setup comes after its siblings, before the next group'
    );

    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    const investing = (cf.investing.lines as Any[]).filter(
      (l) => l.accounts.length > 0
    );
    t.deepEqual(
      investing.map((l) => [l.line, rows(l)]),
      [
        [
          'fixedAssets',
          [
            ['Plants and Machineries', '-1000.00'],
            ['Buildings', '-2000.00'],
            [AUDIO, '-500.00'],
          ],
        ],
      ],
      "the cash flow: the investing line's accounts in the chart order"
    );

    const ce = await read('get_changes_in_equity', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    t.deepEqual(
      (ce.accounts as Any[]).map((a) => a.account),
      [
        'Capital Stock',
        'Dividends Paid',
        'Opening Balance Equity',
        'Retained Earnings',
        PAID_IN,
      ],
      'changes in equity: its accounts in the chart order, the account added after setup last'
    );
  } finally {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    await fyo.close();
  }
});
