/**
 * #120 SG2: the cash flow statement and the changes in equity place every
 * balance-sheet account of Singapore's chart (fixtures/verified/sg.json).
 *
 * Before, a static check of the chart's names against the name maps found
 * Share Capital, Proposed Dividends and Current Year Earnings in Other
 * equity (by the Equity root), and about 19 accounts in the cash flow's
 * `unclassified`: the loans and the bank overdraft, quoted and unquoted
 * shares, goodwill, prepayments, the accruals and provisions, deferred tax
 * and sponsorship funds.
 *
 * - Every balance-sheet leaf of a fresh Singapore company has a cash flow
 *   classification, and no equity account falls back to Other equity.
 * - A year of entries on those accounts: nothing in `unclassified`, each
 *   on its line, and the cash flow reconciles.
 * - No other chart changes, except that the UAE chart's Share Capital is
 *   now Capital (it was Other equity): it is the one name the charts share.
 *
 * - #120 SG3a: a new company's chart spells CUP Receivable, Bank Overdraft
 *   Account and Temporary Accounts right. A file set up before keeps the
 *   old spellings, and its overdraft is still placed: the cash flow goes by
 *   the group (Loans-Current), not the account's own name.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { getCOAList } from 'models/baseModels/SetupWizard/SetupWizard';
import { loadClassification } from 'models/statements/classification';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { getCountryInfo } from 'utils/misc';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SG_CHART = 'Singapore - Chart of Accounts';
const UAE_CHART = 'U.A.E - Chart of Accounts';

/** The names #120 SG2 added to the maps. */
const SG_NAMES = new Set([
  'Current assets',
  'Current liabilities',
  'Loans-Current',
  'Loans-Non Current',
  'Shares',
  'Non-Fixed Assets',
  'Provision and Accruals',
  'Deferred Tax Liabilities',
  'Share Capital',
  'Proposed Dividends',
  'Current Year Earnings',
]);

const BALANCE_SHEET = new Set(['Asset', 'Liability', 'Equity']);

const fyo: Fyo = getTestFyo();
const at = (date: string) => new Date(`${date}T00:00:00`);

async function entry(date: string, lines: [string, number, number][]) {
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: at(date),
  });
  for (const [account, debit, credit] of lines) {
    await je.append('accounts', {
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    } as Any);
  }
  await je.sync();
  await je.submit();
}

async function tool(name: string, input: Record<string, unknown>) {
  return JSON.parse(
    JSON.stringify((await invokeAgentTool(fyo, name, input)).result)
  ) as Any;
}

/** The line's key and section of an account in a cash flow result. */
function lineOf(cf: Any, account: string): string | null {
  const groups: [string, Any[]][] = [
    ['operating', cf.operating.adjustments],
    ['operating', cf.operating.workingCapital],
    ['investing', cf.investing.lines],
    ['financing', cf.financing.lines],
  ];
  for (const [section, lines] of groups) {
    for (const l of lines) {
      if (l.accounts.some((a: Any) => a.account === account)) {
        return `${section}/${l.line}`;
      }
    }
  }
  return null;
}

test('setup: a Singapore company on its own chart', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Trading Pte. Ltd.',
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  t.equal(options.chartOfAccounts, SG_CHART);
  await setupInstance(':memory:', options, fyo);
  t.end();
});

test('every balance-sheet account is placed', async (t) => {
  const c = await loadClassification(fyo);
  t.equal(c.chart, 'Standard', "Singapore's chart is read by name");
  const leaves = [...c.accounts.values()].filter(
    (a) => !a.isGroup && BALANCE_SHEET.has(a.rootType)
  );
  t.ok(leaves.length > 50, `${leaves.length} balance-sheet accounts`);
  t.deepEqual(
    leaves.filter((a) => !a.cashFlow).map((a) => a.account),
    [],
    'no account without a cash flow classification'
  );
  t.deepEqual(
    leaves
      .filter((a) => a.equity?.source === 'equityRoot')
      .map((a) => a.account),
    [],
    'no equity account in Other equity by fallback'
  );

  const of = (name: string) => {
    const a = c.accounts.get(name);
    return [
      a?.cashFlow ? `${a.cashFlow.section}/${a.cashFlow.line}` : null,
      a?.equity ? `${a.equity.component}/${a.equity.movement}` : null,
    ];
  };
  for (const [name, expected] of [
    ['Share Capital', ['financing/ownerContributions', 'capital/contributions']],
    ['Proposed Dividends', ['financing/distributions', 'retainedEarnings/distributions']],
    ['Current Year Earnings', ['financing/otherEquity', 'retainedEarnings/other']],
    ['Retained Earnings', ['financing/otherEquity', 'retainedEarnings/other']],
    ['Reserves and Surplus', ['financing/otherEquity', 'retainedEarnings/other']],
    ['Shareholder Funds', ['financing/ownerContributions', 'capital/contributions']],
    ['Secured Loans', ['financing/borrowings', null]],
    ['Amount Owing to Directors', ['financing/borrowings', null]],
    ['Bank Overdraft Account', ['financing/borrowings', null]],
    ['Loans-Non Current', ['financing/borrowings', null]],
    ['Shares-Quoted', ['investing/investments', null]],
    ['Goodwill', ['investing/investments', null]],
    ['Prepayments', ['operating/otherReceivables', null]],
    ['Accr-CPF', ['operating/accruals', null]],
    ['Prov-Audit Fee', ['operating/accruals', null]],
    ['Deferred Tax Liabilities', ['operating/taxes', null]],
    ['GST-Output', ['operating/taxes', null]],
    ['GST-Input', ['operating/taxes', null]],
    ['Sponsorship Funds', ['operating/otherPayables', null]],
    ['Debtors', ['operating/receivables', null]],
    ['Petty Cash', ['cash/null', null]],
  ] as [string, (string | null)[]][]) {
    t.deepEqual(of(name), expected, `${name}: ${expected.join(', ')}`);
  }
  t.end();
});

test('a year of entries: nothing unclassified, the cash flow reconciles', async (t) => {
  await entry('2026-01-05', [
    ['Petty Cash', 10000, 0],
    ['Share Capital', 0, 10000],
  ]);
  await entry('2026-01-10', [
    ['Petty Cash', 5300, 0],
    ['Secured Loans', 0, 5000],
    ['Bank Overdraft Account', 0, 300],
  ]);
  await entry('2026-02-01', [
    ['Shares-Quoted', 2000, 0],
    ['Goodwill', 1000, 0],
    ['Petty Cash', 0, 3000],
  ]);
  await entry('2026-03-01', [
    ['Petty Cash', 3000, 0],
    ['Sales Income', 0, 3000],
  ]);
  await entry('2026-03-31', [
    ['CPF', 400, 0],
    ['Accr-CPF', 0, 400],
  ]);
  await entry('2026-06-30', [
    ['Audit Fees', 200, 0],
    ['Prov-Audit Fee', 0, 200],
  ]);
  await entry('2026-07-01', [
    ['Prepayments', 120, 0],
    ['Petty Cash', 0, 120],
  ]);
  await entry('2026-08-01', [
    ['Petty Cash', 50, 0],
    ['Sponsorship Funds', 0, 50],
  ]);
  await entry('2026-09-30', [
    ['Proposed Dividends', 500, 0],
    ['Petty Cash', 0, 500],
  ]);
  await entry('2026-12-31', [
    ['Tax Expenses 1', 150, 0],
    ['Deferred Tax Liabilities', 0, 150],
  ]);

  const range = { fromDate: '2026-01-01', toDate: '2026-12-31' };
  const cf = await tool('get_cash_flow_statement', range);
  t.deepEqual(cf.unclassified.accounts, [], 'no unclassified accounts');
  t.deepEqual(cf.basis.unclassified, [], 'basis lists none either');
  t.equal(cf.reconciles, true, 'the cash flow reconciles');
  for (const [account, line] of [
    ['Share Capital', 'financing/ownerContributions'],
    ['Secured Loans', 'financing/borrowings'],
    ['Bank Overdraft Account', 'financing/borrowings'],
    ['Proposed Dividends', 'financing/distributions'],
    ['Shares-Quoted', 'investing/investments'],
    ['Goodwill', 'investing/investments'],
    ['Accr-CPF', 'operating/accruals'],
    ['Prov-Audit Fee', 'operating/accruals'],
    ['Prepayments', 'operating/otherReceivables'],
    ['Sponsorship Funds', 'operating/otherPayables'],
    ['Deferred Tax Liabilities', 'operating/taxes'],
  ]) {
    t.equal(lineOf(cf, account), line, `${account} on ${line}`);
  }

  const eq = await tool('get_changes_in_equity', range);
  t.deepEqual(
    (eq.basis.accounts as Any[])
      .filter((a) => a.source === 'equityRoot')
      .map((a) => a.account),
    [],
    'the changes in equity puts no account in Other equity by fallback'
  );
  const row = (account: string) =>
    (eq.basis.accounts as Any[]).find((a) => a.account === account);
  t.deepEqual(
    [row('Share Capital')?.component, row('Share Capital')?.source],
    ['capital', 'chart'],
    'Share Capital is Capital, by the chart'
  );
  t.deepEqual(
    [row('Proposed Dividends')?.component, row('Proposed Dividends')?.movement],
    ['retainedEarnings', 'distributions'],
    'Proposed Dividends are distributions from retained earnings'
  );
  t.end();
});

test('SG3a: a new company gets the chart\'s names spelled right; an older file\'s misspelt overdraft is still placed', async (t) => {
  const names = new Set(
    (
      (await fyo.db.getAll('Account', { fields: ['name'] })) as {
        name: string;
      }[]
    ).map((a) => a.name)
  );
  for (const name of [
    'CUP Receivable',
    'Bank Overdraft Account',
    'Temporary Accounts',
  ]) {
    t.ok(names.has(name), `${name} is in a new company's chart`);
  }
  for (const name of [
    'CUP Receivale',
    'Bank Overdaft Account',
    'Temporary Accunts',
  ]) {
    t.notOk(names.has(name), `${name} (the old spelling) is not`);
  }

  // A company set up before SG3a keeps the old spelling, under the same
  // group.
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Bank Overdaft Account',
      parentAccount: 'Loans-Current',
      rootType: 'Liability',
      isGroup: false,
    })
    .sync();
  const c = await loadClassification(fyo);
  const old = c.accounts.get('Bank Overdaft Account');
  t.equal(
    old?.cashFlow ? `${old.cashFlow.section}/${old.cashFlow.line}` : null,
    'financing/borrowings',
    'the old spelling, under Loans-Current, is still financing/borrowings'
  );
  t.end();
});

test("no other chart changes, but the UAE chart's Share Capital", async (t) => {
  const touched: string[] = [];
  for (const coa of getCOAList()) {
    if (coa.name === SG_CHART) continue;
    const other = getTestFyo();
    // A pack's chart belongs to its country (as tests/testChartPacks).
    const country = coa.pack
      ? Object.keys(getCountryInfo()).find(
          (name) => getCountryInfo()[name]?.code === coa.countryCode
        )
      : undefined;
    const options = await resolveSetupWizardOptions(other, {
      companyName: 'Pack Test Co',
      chartOfAccounts: coa.name,
      fiscalYearStart: '2026-01-01',
      ...(country ? { country } : {}),
    } as never);
    await setupInstance(':memory:', options, other);
    const c = await loadClassification(other);
    for (const a of c.accounts.values()) {
      if (
        (a.cashFlow && SG_NAMES.has(a.cashFlow.from)) ||
        (a.equity && SG_NAMES.has(a.equity.from))
      ) {
        touched.push(`${coa.name}: ${a.account}`);
      }
    }
    if (coa.name === UAE_CHART) {
      const share = c.accounts.get('Share Capital');
      t.deepEqual(
        [share?.equity?.component, share?.equity?.movement],
        ['capital', 'contributions'],
        "the UAE chart's Share Capital is Capital (it was Other equity)"
      );
    }
    await other.close();
  }
  t.deepEqual(
    touched,
    [`${UAE_CHART}: Share Capital`],
    'only the UAE chart shares a name: Share Capital'
  );
  t.end();
});

test('cleanup', async (t) => {
  await fyo.close();
  t.end();
});
