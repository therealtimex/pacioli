/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 453, on books kept in USD with invoices in đồng, where every amount is
 * rounded: a payment dated before the year-end rates and entered after them.
 * The rates' part goes back apart, and nothing stays on an invoice paid in full.
 *
 * Invoices at 25,000 đồng for a dollar, rates of 31 December at 25,400,
 * payments at 25,100. Made up.
 */
import { decideApproval } from 'agent-tools/approvals';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import { foreignInvoicePosition } from 'models/baseModels/Invoice/foreignInvoice';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'sample-453-dollar-books-approver-token';
const [SALE, BILL, ENTRY] = ['SalesInvoice', 'PurchaseInvoice', 'JournalEntry'];
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
let seq = 0;
const write = async (name: string, args: Any): Promise<Any> =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `late-usd-${++seq}`,
      agentId: 'a',
      reason: 'issue 453',
      ...args,
    })
  ).result;
const act = async (schemaName: string, name: string, action = 'submit') => {
  const { approval } = await write('request_approval', {
    schemaName,
    name,
    action,
  });
  await decideApproval(
    fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  await write(`${action}_document`, { schemaName, name });
  return name;
};
const lines = async (parent: string) =>
  (
    (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: [
        'account',
        'debit',
        'credit',
        'isExchangeDifference',
        'fxAdjustment',
        'idx',
      ],
      filters: { parent },
    })) as Any[]
  )
    .filter((l) => Number(l.isExchangeDifference))
    .sort((a, b) => a.idx - b.idx)
    .map((l) => [
      Number(l.fxAdjustment) ? 'rates' : 'own',
      l.account === accountName('515-05') ? '515' : '635',
      (Number(l.credit) - Number(l.debit)).toFixed(2),
    ]);
const left = async (schemaName: string, name: string) => {
  const p = (await foreignInvoicePosition(fyo, schemaName, name))!;
  return [p.foreign.float, p.base.float];
};
const results = async () =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { reverted: false },
    })) as Any[]
  )
    .filter((r) =>
      [accountName('515-05'), accountName('635-05')].includes(r.account)
    )
    .reduce((n, r) => n + Number(r.credit) - Number(r.debit), 0);
const invoice = async (schemaName: string, rate: string) => {
  const sales = schemaName === SALE;
  const { name } = await write(
    sales ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
    {
      party: sales ? 'KH' : 'NCC',
      date: '2026-11-10',
      [sales ? 'receivableAccount' : 'payableAccount']: accountName(
        sales ? '131' : '331'
      ),
      vndRate: '25000',
      items: [{ item: 'X', quantity: 1, rate, tax: null }],
    }
  );
  return act(schemaName, name);
};
const pay = async (schemaName: string, name: string, amount: string) =>
  act(
    ENTRY,
    (
      await write('create_draft_payment', {
        invoiceType: schemaName,
        invoice: name,
        amount,
        vndRate: '25100',
        date: '2026-11-20',
        cashAccount: accountName('1111'),
        paymentMethod: 'Cash',
      })
    ).journalEntry.name
  );
const postRates = async () => {
  const { journalEntry } = await write('create_draft_revaluation', {
    date: '2026-12-31',
    invoices: true,
    rates: [{ currency: 'VND', vndRate: '25400' }],
  });
  return journalEntry ? act(ENTRY, journalEntry.name) : null;
};

test('set up', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await write('create_item', {
    name: 'X',
    for: 'Both',
    itemType: 'Service',
    rate: '1',
    tax: null,
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('64227'),
  });
  for (const [name, role] of [
    ['NCC', 'Supplier'],
    ['KH', 'Customer'],
  ])
    await write('create_party', { name, role, currency: 'VND' });
  await write('update_accounting_settings', {
    exchangeGainAccount: accountName('515-05'),
    exchangeLossAccount: accountName('635-05'),
    exchangeRevaluationAccount: '4131',
    enablePartialPayment: true,
  });
  t.end();
});

// 250,000,000 đồng: 10,000.00 at 25,000; 9,842.52 at 25,400.
for (const [schemaName, sign] of [
  [SALE, 1],
  [BILL, -1],
] as [string, number][])
  test(`${schemaName}: in part and in full`, async (t) => {
    const its = sign > 0 ? '635' : '515';
    const n = (x: number) => (sign * x).toFixed(2);
    const from = await results();
    const name = await invoice(schemaName, '250000000');
    const made = (await postRates())!;
    const part = await pay(schemaName, name, '100000000');
    t.deepEqual(
      await lines(part),
      [
        ['own', its, n(-15.94)],
        ['rates', its, n(62.99)],
      ],
      '3,984.06 for 4,000.00, and 62.99 of the rates back'
    );
    t.deepEqual(await left(schemaName, name), [150000000, 5905.51]);
    const rest = await pay(schemaName, name, '150000000');
    t.deepEqual(await left(schemaName, name), [0, 0], 'nothing stays');
    t.equal(
      ((await results()) - from).toFixed(2),
      n(-39.84),
      'all paid before the rates: only the payments’ own, 9,960.16'
    );
    t.equal(await postRates(), null, 'no rates to make again');
    for (const e of [rest, part, made]) await act(ENTRY, e, 'cancel');
    await act(schemaName, name, 'cancel');
    t.equal(((await results()) - from).toFixed(2), '0.00', 'all is gone');
    t.end();
  });

test('odd amounts in seven payments: nothing stays', async (t) => {
  for (const schemaName of [SALE, BILL]) {
    const from = await results();
    const name = await invoice(schemaName, '123456789');
    await postRates();
    const parts = [1234567, 7654321, 33333333, 101010, 45678901, 22222222];
    parts.push(123456789 - parts.reduce((a, b) => a + b, 0));
    for (const p of parts) await pay(schemaName, name, String(p));
    t.deepEqual(await left(schemaName, name), [0, 0], schemaName);
    const own = (schemaName === SALE ? 1 : -1) * (123456789 / 25100 - 4938.27);
    t.ok(
      Math.abs((await results()) - from - own) <= 0.04,
      `exchange: ${((await results()) - from).toFixed(2)} for ${own.toFixed(2)}`
    );
  }
  t.end();
});

closeTestFyo(fyo, __filename);
