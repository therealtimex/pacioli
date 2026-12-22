/**
 * Issue 276: đồng documents on books kept in USD, at the bank's rate: 25,400
 * đồng for 1 USD is stored as 1/25400, and every amount is the đồng divided
 * by 25,400. A draft saved before keeps the amounts it was saved with.
 */
import { decideBatch } from 'agent-tools/batches';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import {
  foreignAccountsNotRevalued,
  revalueForeignCurrencyAccounts,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'sample-276-approver-token';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
const RATE = 1 / 25400;
let seq = 0;
let bank = '';

const write = async (name: string, args: Any): Promise<Any> =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `dong-276-${++seq}`,
      agentId: 'a',
      reason: 'issue 276',
      ...args,
    })
  ).result;
async function approve(schemaName: string, name: string) {
  const r = await write('request_batch_approval', {
    documents: [{ schemaName, name }],
  });
  const decision = {
    decision: 'approve',
    approverId: 'o',
    approverKind: 'human',
    reason: 'issue 276',
  };
  await decideBatch(fyo, r.batch.id, decision as Any, TOKEN);
  return r.batch.id as string;
}
const submit = (batchId: string) => write('submit_batch', { batchId });
const post = async (schemaName: string, name: string) =>
  submit(await approve(schemaName, name));
/** An account by its number; the bank account made here has its own name. */
const numberOf = (account: unknown) =>
  account === bank ? '1121-09' : String(account).split(' ')[0];
/** The ledger of a document: { account number: net debit }. */
async function ledger(name: string) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Any[];
  const out: Record<string, string> = {};
  for (const r of rows) {
    const key = numberOf(r.account);
    out[key] = fyo
      .pesa(out[key] ?? 0)
      .add(String(r.debit))
      .sub(String(r.credit))
      .round(2);
  }
  return out;
}
async function bill(lines: [string, string | null][]) {
  const d = fyo.doc.getNewDoc('PurchaseInvoice', {}, false) as Any;
  await d.set('party', 'NCC');
  await d.set('exchangeRate', RATE);
  await d.set('date', new Date('2026-08-05T00:00:00'));
  await d.set('account', accountName('331'));
  for (const [rate, tax] of lines) {
    await d.append('items', { item: 'X', quantity: 1 });
    const item = d.items[d.items.length - 1];
    await item.set('rate', fyo.pesa(rate));
    await item.set('tax', tax);
  }
  await d.sync();
  return d;
}
/** The stored document again, as after an update of the app. */
async function reopened(schemaName: string, name: string): Promise<Any> {
  fyo.doc.removeFromCache(schemaName, name);
  return fyo.doc.getDoc(schemaName, name);
}
async function entry(lines: Any[], date = '2026-08-03') {
  const d = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
    accounts: lines,
  }) as Any;
  await d.sync();
  return d;
}
const money = (v: string) => fyo.pesa(v);
const sides = (d: Any) =>
  d.accounts.map((l: Any) => [
    numberOf(l.account),
    l.debit.round(2),
    l.credit.round(2),
  ]);

test('set up: a VND bank account, a supplier in VND', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  bank = (
    await write('create_account', {
      name: 'Bank VND',
      parentAccount: accountName('1121'),
      isGroup: false,
      accountNumber: '1121-09',
      currency: 'VND',
    })
  ).account.name;
  await write('create_item', {
    name: 'X',
    for: 'Purchases',
    itemType: 'Service',
    rate: '1',
    tax: null,
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('64227'),
  });
  await write('create_party', {
    name: 'NCC',
    role: 'Supplier',
    currency: 'VND',
  });
  t.end();
});

test('a bill of 25.4 billion dong is 1,000,000.00 USD', async (t) => {
  const big = await bill([['25400000000', null]]);
  t.equal(big.baseGrandTotal.round(2), '1000000.00', 'the total');
  await post('PurchaseInvoice', big.name);
  t.deepEqual(await ledger(big.name), {
    '331': '-1000000.00',
    '64227': '1000000.00',
  });
  const vat = await bill([['254000000', 'VAT-10-IN']]);
  await post('PurchaseInvoice', vat.name);
  t.deepEqual(
    await ledger(vat.name),
    { '331': '-11000.00', '64227': '10000.00', '1331': '1000.00' },
    'with 10% VAT'
  );
  t.end();
});

test('a bill saved before keeps its amount until it changes', async (t) => {
  const draft = await bill([['25400000000', null]]);
  await fyo.db.update('PurchaseInvoice', {
    name: draft.name,
    baseGrandTotal: money('1000000.03').store,
    outstandingAmount: money('1000000.03').store,
  });
  const saved = await reopened('PurchaseInvoice', draft.name);
  const batch = await approve('PurchaseInvoice', saved.name);
  await submit(batch);
  t.deepEqual(
    await ledger(saved.name),
    { '331': '-1000000.03', '64227': '1000000.03' },
    'it posts as approved'
  );

  const other = await bill([['25400000000', null]]);
  await fyo.db.update('PurchaseInvoice', {
    name: other.name,
    baseGrandTotal: money('1000000.03').store,
  });
  const changed = await reopened('PurchaseInvoice', other.name);
  await changed.items[0].set('rate', money('50800000000'));
  await changed.sync();
  t.equal(changed.baseGrandTotal.round(2), '2000000.00', 'changed: exact');
  t.end();
});

test('a journal entry in dong balances at the rate', async (t) => {
  const paidIn = await entry([
    { account: bank, foreignDebit: 25400000000, exchangeRate: RATE },
    { account: accountName('4111'), credit: money('1000000') },
  ]);
  t.deepEqual(sides(paidIn), [
    ['1121-09', '1000000.00', '0.00'],
    ['4111', '0.00', '1000000.00'],
  ]);
  await post('JournalEntry', paidIn.name);
  t.deepEqual(await ledger(paidIn.name), {
    '1121-09': '1000000.00',
    '4111': '-1000000.00',
  });
  t.end();
});

test('an entry saved before keeps its amounts', async (t) => {
  const old = await entry([
    { account: bank, foreignDebit: 25400000000, exchangeRate: RATE },
    { account: accountName('4111'), credit: money('1000000.03') },
  ]);
  t.deepEqual(
    sides(old),
    [
      ['1121-09', '1000000.03', '0.00'],
      ['4111', '0.00', '1000000.03'],
    ],
    'its other row says which'
  );
  const again = await reopened('JournalEntry', old.name);
  await post('JournalEntry', again.name);
  t.deepEqual(await ledger(old.name), {
    '1121-09': '1000000.03',
    '4111': '-1000000.03',
  });
  t.end();
});

const revalue = (date: string, dong: number) =>
  revalueForeignCurrencyAccounts(fyo, {
    date,
    rates: { VND: String(1 / dong) },
  });
const notRevalued = async (date: string) =>
  (await foreignAccountsNotRevalued(fyo, date)).some((a) => a.account === bank);

test('a revaluation at the rate the bank prints', async (t) => {
  const made = await revalue('2026-09-30', 23500);
  t.equal(
    fyo.pesa(made.lines.find((l) => l.account === bank)!.revalued).round(2),
    '2161702.13',
    '50.8 billion dong at 23,500'
  );
  await post('JournalEntry', made.journalEntry!);
  t.equal((await ledger(made.journalEntry!))['1121-09'], '161702.10');
  t.equal(await notRevalued('2026-09-30'), false, 'the account is at its rate');
  t.end();
});

test('a revaluation drafted before still posts, as it was', async (t) => {
  // 50.8 billion at 21,700: 2,341,013.82; by the rate cut to 11 decimals,
  // 2,341,013.86.
  const made = await revalue('2026-10-31', 21700);
  t.equal(
    fyo.pesa(made.lines.find((l) => l.account === bank)!.revalued).round(2),
    '2341013.82'
  );
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['name', 'debit', 'credit'],
    filters: { parent: made.journalEntry! },
  })) as Any[];
  for (const row of rows) {
    const side = Number(row.debit) ? 'debit' : 'credit';
    const before = money(String(row[side])).add('0.04').store;
    await fyo.db.update('JournalEntryAccount', {
      name: row.name,
      [side]: before,
    });
  }
  const saved = await reopened('JournalEntry', made.journalEntry!);
  await post('JournalEntry', saved.name);
  t.equal((await ledger(saved.name))['1121-09'], '179311.73');
  t.equal(await notRevalued('2026-10-31'), false, 'and counts as revalued');
  t.end();
});

test('an entry saved before still balances when the book rate has moved', async (t) => {
  // Money out, saved with the other row at the rate as it was cut then.
  const old = await entry(
    [
      { account: bank, foreignCredit: 25400000000, exchangeRate: RATE },
      { account: accountName('64227'), debit: money('1000000.03') },
    ],
    '2026-11-10'
  );
  const later = await entry(
    [
      { account: bank, foreignDebit: 25400000000, exchangeRate: RATE },
      { account: accountName('4111'), credit: money('1000000') },
    ],
    '2026-11-05'
  );
  await post('JournalEntry', later.name);
  const saved = await reopened('JournalEntry', old.name);
  await post('JournalEntry', saved.name);
  const rows = await ledger(old.name);
  t.deepEqual(
    [rows['1121-09'], rows['64227']],
    // A third of 2,341,013.86 + 1,000,000.00.
    ['-1113671.29', '1000000.03'],
    'at the new book rate, its own row as saved'
  );
  const { result } = (await invokeAgentTool(fyo, 'get_cash_flow_statement', {
    fromDate: '2026-11-10',
    toDate: '2026-11-10',
    periodicity: 'none',
  })) as Any;
  t.deepEqual(
    [result.exchangeEffect.total, result.reconciles],
    ['-113671.26', true],
    'the cash flow statement finds its difference on the bank account'
  );
  t.end();
});

test('the foreign-debts book reads an advance paid before', async (t) => {
  const old = await entry(
    [
      { account: bank, foreignCredit: 25400000000, exchangeRate: RATE },
      {
        account: accountName('331'),
        debit: money('1000000.03'),
        party: 'NCC',
      },
    ],
    '2026-11-20'
  );
  await post('JournalEntry', old.name);
  const { result } = (await invokeAgentTool(fyo, 'get_accounting_book', {
    book: 'VN-S13-DNN',
    fromDate: '2026-11-20',
    toDate: '2026-11-20',
  })) as Any;
  const row = result.sections
    .flatMap((s: Any) => s.rows)
    .find((r: Any) => r.kind === 'entry' && r.cells.voucherNo === old.name);
  t.deepEqual(
    [
      row?.foreignFrom,
      row?.foreignMissing ?? null,
      row?.cells.exchangeRate,
      row?.cells.foreignDebit,
      row?.cells.debit,
    ],
    ['moneyLine', null, '25400', '25400000000', '1000000.03'],
    'its dong from the bank line, its dollars as saved'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
