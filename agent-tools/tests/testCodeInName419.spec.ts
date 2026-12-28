/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 419: an older account, as from Frappe Books, has 33311 only in its
 * name. A new account can have it as its number, and every lookup by the code
 * finds that one; what names the older one stays with it.
 * Synthetic company; every name and figure is made up.
 */
import { execFileSync } from 'child_process';
import path from 'path';
import test from 'tape';
import { getTestSetupWizardOptions } from 'tests/helpers';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import setupInstance from 'setup/setupInstance';
import { AgentToolError } from '../errors';
import { loadAccountIndex, resolveAccountRef } from '../imports/accounts';
import { invokeAgentTool } from '../invoke';
import { accountRows, resolveAccount } from '../ledgerAccounts';
import { accountsOf, chartOf, treeOf } from '../oldBooks/books';
import { findChartAccount } from '../tools/chart';
import { IN, OUT, post, unnumberedCompany } from './vatNumbers419';

type Any = any;
const fyo = getTestFyo();
const abroad = getTestFyo();
let seq = 0;
const run = async (tool: string, input: Any, where = fyo) =>
  (
    await invokeAgentTool(where, tool, {
      idempotencyKey: `code-in-name-${++seq}`,
      agentId: 'sample-agent',
      reason: 'synthetic',
      ...input,
    })
  ).result as Any;
const read = async (tool: string, input: Any) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const refused = async (tool: string, input: Any, where = fyo) => {
  try {
    await run(tool, input, where);
  } catch (e) {
    if (e instanceof AgentToolError) return e.details?.accountCode ?? e.code;
    throw e;
  }
  return 'accepted';
};
const FILE = [
  'Số hiệu tài khoản,Tên tài khoản,Số dư đầu kỳ,,Số phát sinh trong kỳ,,Số dư cuối kỳ,',
  ',,Nợ,Có,Nợ,Có,Nợ,Có',
  'A,B,1,2,3,4,5,6',
  '3337,Nhóm,,900,,,,900',
  '33371,Cũ,,400,,,,400',
  '33372,Mới,,500,,,,500',
].join('\n');
const NEW_OUT = 'VAT on sales';
const NEW_IN = 'VAT on purchases';
const sale = { parentAccount: 'Duties and Taxes', isGroup: false };
const bill = { parentAccount: 'Tax Assets', isGroup: false };
const rowsOf = async (account: string) =>
  await fyo.db.count('AccountingLedgerEntry', { filters: { account } });

test('setup: 33311 and 1331 only in the names', async (t) => {
  await unnumberedCompany(fyo);
  t.end();
});

test('the new account gets the number, and the answer names the older one', async (t) => {
  const was = await rowsOf(OUT);
  const input = {
    idempotencyKey: 'code-in-name-the-first',
    name: NEW_OUT,
    accountNumber: '33311',
    ...sale,
  };
  const made = await run('create_account', input);
  t.equal(made.account.accountNumber, '33311');
  t.deepEqual(made.sameCodeInName.accounts, [OUT]);
  t.match(
    made.sameCodeInName.message,
    /33311 - .* only in the name.* Nothing moves: .*33311 means "VAT on sales"/
  );
  t.deepEqual(
    (await run('create_account', input)).sameCodeInName,
    made.sameCodeInName,
    'also when it is asked again'
  );
  await run('create_account', {
    name: NEW_IN,
    accountNumber: '1331',
    ...bill,
  });
  t.equal(await rowsOf(OUT), was, 'the older one keeps its rows');
  const plain = await run('create_account', {
    name: 'Plain',
    accountNumber: '33399',
    ...sale,
  });
  t.notOk('sameCodeInName' in plain, 'nothing said where there is none');
  t.end();
});

test('what stays refused', async (t) => {
  for (const [what, input] of [
    ['the number a second time', { name: 'Third', accountNumber: '33311' }],
    [
      'with the code in the name too',
      { name: '33311 - 3', accountNumber: '33311' },
    ],
    ['the code only in the name', { name: '33311 - Third' }],
  ] as const)
    t.equal(
      await refused('create_account', { ...input, ...sale }),
      'ACCOUNT_EXISTS',
      what
    );
  await run('create_account', { name: '3338a - Older', ...sale });
  t.equal(
    await refused('create_account', { name: '3338a - Two', ...sale }),
    'ACCOUNT_EXISTS',
    'two that have it only in their names'
  );
  t.equal(
    await refused('create_account', {
      name: 'Other case',
      accountNumber: '3338A',
      ...sale,
    }),
    'ACCOUNT_EXISTS',
    'and one that differs only in letter case'
  );
  await run('create_account', { name: 'Unused', ...sale });
  t.equal(
    await refused('rename_account', {
      account: 'Unused',
      newName: '33311 - U',
    }),
    'ACCOUNT_EXISTS',
    'nor by a new name'
  );
  t.end();
});

test('each lookup by the code finds the one with the number', async (t) => {
  const index = await loadAccountIndex(fyo);
  t.deepEqual(
    index.byCode.get('33311')?.map((a) => a.name),
    [NEW_OUT]
  );
  t.equal(index.all.get(OUT)?.code, '33311', 'the older one is still known');
  const accounts = await accountRows(fyo);
  for (const [value, name] of [
    ['33311', NEW_OUT],
    [OUT, OUT],
    ['1331', NEW_IN],
    [IN, IN],
  ]) {
    const ref = await resolveAccountRef(fyo, value);
    t.equal(ref.ok && ref.name, name, `a draft: ${value}`);
    t.equal((await findChartAccount(fyo, value, 'account')).name, name);
    t.equal((await resolveAccount(fyo, value, accounts)).name, name);
  }
  // By way of the tools.
  const ledger = await read('get_general_ledger', {
    account: '33311',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.ok(JSON.stringify(ledger).includes(NEW_OUT), 'the ledger');
  t.notOk(JSON.stringify(ledger).includes(OUT));
  const entry = await run('create_draft_journal_entry', {
    date: '2026-10-31',
    entryType: 'Journal Entry',
    lines: [
      { account: OUT, debit: '800000' },
      { account: '33311', credit: '800000' },
    ],
  });
  const doc = (await fyo.doc.getDoc('JournalEntry', entry.name)) as Any;
  t.deepEqual(
    doc.accounts.map((r: Any) => r.account),
    [OUT, NEW_OUT],
    'from the older one to the new one, in one entry'
  );
  t.end();
});

test('who reads a code: a new reader has to be looked at', (t) => {
  const files = (words: string) =>
    execFileSync(
      'grep',
      ['-rlE', words, 'agent-tools', 'models', 'server', 'regional', 'reports'],
      { cwd: path.resolve(__dirname, '../..'), encoding: 'utf8' }
    )
      .split('\n')
      .filter((f) => f.endsWith('.ts') && !f.includes('/tests/'))
      .sort();
  t.deepEqual(
    files('codeOfAccountName\\('),
    [
      'agent-tools/claims/claims.ts', // Shown only: a name's code.
      'agent-tools/imports/accounts.ts', // The index.
      'agent-tools/ledgerAccounts.ts', // Then the index.
      'agent-tools/oldBooks/books.ts', // Added up: see the next test.
      'agent-tools/tools/chart.ts', // The checks above; then the index.
    ],
    'the code in a name'
  );
  t.deepEqual(
    files('loadAccountIndex\\('),
    [
      'agent-tools/claims/claims.ts',
      'agent-tools/imports/accounts.ts',
      'agent-tools/ledgerAccounts.ts',
      'agent-tools/tools/chart.ts',
      'agent-tools/tools/imports.ts',
      'agent-tools/tools/journal.ts',
      'agent-tools/tools/payroll.ts',
      'agent-tools/tools/trialBalanceImports.ts',
      'agent-tools/tools/tt200Opening.ts',
      'agent-tools/tools/vatInvoiceImports.ts',
      'agent-tools/vat/vatNumbers.ts', // The page names the others.
    ],
    'the index'
  );
  t.end();
});

test('beside the old books both are the one account of the old program', async (t) => {
  const chart = await accountsOf(fyo);
  const { balances } = treeOf(
    chart,
    new Map([
      [OUT, -500n],
      [NEW_OUT, -300n],
    ])
  );
  const its = balances.filter((b) => b.code === '33311');
  t.deepEqual(
    its.map((b) => [b.name, b.net]),
    [[NEW_OUT, -800n]],
    'added up, under the name of the one with the number'
  );
  t.ok((await chartOf(fyo)).has('33311'));
  t.end();
});

test('accounts under an older group keep it when a trial balance is read', async (t) => {
  const add = (values: Any) =>
    fyo.doc.getNewDoc('Account', { accountType: 'Tax', ...values }).sync();
  await add({
    name: '3337 - Older group',
    rootType: 'Liability',
    parentAccount: 'Duties and Taxes',
    isGroup: true,
  });
  await add({
    name: '33371 - Under it',
    rootType: 'Liability',
    parentAccount: '3337 - Older group',
  });
  await run('create_account', {
    name: 'With the number',
    accountNumber: '3337',
    ...sale,
    isGroup: true,
  });
  const index = await loadAccountIndex(fyo);
  const under = index.all.get('33371 - Under it');
  t.equal(index.all.get(under?.parentAccount ?? '')?.code, '3337');
  // A new one in the file goes under the one with the number.
  const [planned] = (
    await run('import_chart_from_trial_balance', {
      content: FILE,
      dryRun: true,
    })
  ).planned;
  t.deepEqual([planned.code, planned.parent], ['33372', '3337']);
  const made = await run('import_chart_from_trial_balance', {
    content: FILE,
  });
  t.equal(made.created.length, 1, 'only the new one');
  t.equal(
    await fyo.getValue('Account', made.created[0].account, 'parentAccount'),
    'With the number'
  );
  t.end();
});

test('templates and drafts that name the older account stay with it', async (t) => {
  const tax = (await fyo.doc.getDoc('Tax', 'VAT ra')) as Any;
  t.equal(tax.details[0].account, OUT);
  const was = [await rowsOf(OUT), await rowsOf(NEW_OUT)];
  await post(fyo, true, '2026-10-20', 40_000);
  t.deepEqual(
    [await rowsOf(OUT), await rowsOf(NEW_OUT)],
    [was[0] + 1, was[1]],
    'a sale on the old template'
  );
  t.end();
});

test('the way with two new accounts leads to a return', async (t) => {
  for (const [name, account] of [
    ['New sales', '33311'],
    ['New purchases', '1331'],
  ])
    await run('create_tax_template', {
      name,
      details: [{ account, rate: '10' }],
    });
  const line = (isSale: boolean) => ({
    items: [
      {
        item: 'Việc',
        account: isSale ? 'Sales' : 'Marketing Expenses',
        quantity: 1,
        rate: fyo.pesa(500_000),
        tax: isSale ? 'New sales' : 'New purchases',
      },
    ],
  });
  await post(fyo, true, '2026-11-10', 1, line(true));
  await post(fyo, false, '2026-11-12', 1, line(false));
  const { indicators } = await read('get_vat_return', { period: '2026-11' });
  t.deepEqual(
    ['24', '35'].map((id) =>
      Number(indicators.find((i: Any) => i.id === id).value)
    ),
    [50_000, 50_000]
  );
  const list = await read('get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
  });
  t.equal(Number(list.total.vat), 50_000);
  t.end();
});

test('the same in a company outside Vietnam', async (t) => {
  await setupInstance(
    ':memory:',
    { ...getTestSetupWizardOptions(), companyName: 'Sample Abroad Co' },
    abroad
  );
  const [group] = (await abroad.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: true, rootType: 'Expense' },
  })) as { name: string }[];
  const under = { parentAccount: group.name, isGroup: false };
  await run('create_account', { name: 'Office - 6100', ...under }, abroad);
  const made = await run(
    'create_account',
    { name: 'Office costs', accountNumber: '6100', ...under },
    abroad
  );
  t.deepEqual(made.sameCodeInName.accounts, ['Office - 6100']);
  t.equal(
    (await findChartAccount(abroad, '6100', 'account')).name,
    'Office costs'
  );
  t.equal(
    await refused(
      'create_account',
      { name: 'Third', accountNumber: '6100', ...under },
      abroad
    ),
    'ACCOUNT_EXISTS'
  );
  t.end();
});

closeTestFyo(abroad, __filename);
closeTestFyo(fyo, __filename);
