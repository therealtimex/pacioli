/**
 * Issue 263 (task wo1): a payment with a write-off posts the money that
 * moved, once. Before, the whole amount went through the cash account and
 * the write-off came back out of it: the balance was right, both movements
 * too high. Payments posted that way keep their rows, and are reversed as
 * they were posted. Synthetic company and figures (rule 9).
 */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Payment } from 'models/baseModels/Payment/Payment';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { postingWriteOffsTheOldWay } from 'tests/oldWriteOff';
import { parseCalendarDate } from 'utils/dates';
import { planWriteOffRepair } from '../writeOffRepair';

type Row = Record<string, unknown>;
const fyo = getTestFyo();
let cash = '';
let writeOff = '';

async function invoice(schemaName: string, rate: number) {
  const inv = fyo.doc.getNewDoc(schemaName, {
    party: schemaName === ModelNameEnum.SalesInvoice ? 'Cust' : 'Supp',
    date: parseCalendarDate('2026-03-02'),
    items: [{ item: 'Widget', rate: fyo.pesa(rate), quantity: 1 }],
  }) as Invoice;
  await inv.runFormulas();
  await inv.sync();
  await inv.submit();
  return inv;
}

async function settle(inv: Invoice, off: number) {
  const pay = (await inv.getPayment()) as Payment;
  await pay.set('date', parseCalendarDate('2026-03-05'));
  await pay.set('paymentMethod', 'Cash');
  await pay.set(
    inv.schemaName === ModelNameEnum.SalesInvoice
      ? 'paymentAccount'
      : 'account',
    cash
  );
  await pay.set('writeoff', fyo.pesa(off));
  await pay.sync();
  await pay.submit();
  return pay;
}

async function ledger(name: string) {
  return (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name', 'account', 'debit', 'credit', 'reverted', 'reverts'],
    filters: { referenceType: 'Payment', referenceName: name },
  })) as Row[];
}

const words = (rows: Row[]) =>
  rows
    .map(
      (r) => `${String(r.account)} Dr ${Number(r.debit)} Cr ${Number(r.credit)}`
    )
    .sort();

/** Every account's debit less credit, live rows. */
async function balances() {
  const out: Record<string, number> = {};
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { reverted: false },
  })) as Row[]) {
    const a = String(r.account);
    out[a] = (out[a] ?? 0) + Number(r.debit) - Number(r.credit);
  }
  return out;
}

const movedBy = (a: Record<string, number>, b: Record<string, number>) =>
  Object.fromEntries(
    Object.keys(b)
      .sort()
      .map((k) => [k, b[k] - (a[k] ?? 0)])
      .filter(([, v]) => v !== 0)
  );

test('setup', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
      bankName: 'First Bank',
    },
    fyo
  );
  writeOff = fyo.singles.AccountingSettings!.writeOffAccount as string;
  const [c] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
  })) as Row[];
  cash = String(c.name);
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Widget',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc.getNewDoc('Party', { name: 'Cust', role: 'Customer' }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'Supp', role: 'Supplier' }).sync();
  t.ok(cash && writeOff);
});

test('money in, money out, written off in full: cash moves once, by what moved', async (t) => {
  const inn = await settle(await invoice('SalesInvoice', 110000), 10000);
  t.deepEqual(
    words(await ledger(inn.name!)),
    [
      `${cash} Dr 100000 Cr 0`,
      `${writeOff} Dr 10000 Cr 0`,
      'Debtors Dr 0 Cr 110000',
    ].sort(),
    'in: Dr cash 100,000, Dr write-off 10,000 / Cr Debtors 110,000'
  );
  const out = await settle(await invoice('PurchaseInvoice', 110000), 10000);
  t.deepEqual(
    words(await ledger(out.name!)),
    [
      `${cash} Dr 0 Cr 100000`,
      `${writeOff} Dr 0 Cr 10000`,
      'Creditors Dr 110000 Cr 0',
    ].sort(),
    'out: Dr Creditors 110,000 / Cr cash 100,000, Cr write-off 10,000'
  );
  const whole = await settle(await invoice('SalesInvoice', 2000), 2000);
  t.deepEqual(
    words(await ledger(whole.name!)),
    [`${writeOff} Dr 2000 Cr 0`, 'Debtors Dr 0 Cr 2000'].sort(),
    'written off in full: no money moved, so no row on cash'
  );
  const plain = await settle(await invoice('SalesInvoice', 700), 0);
  t.deepEqual(
    words(await ledger(plain.name!)),
    [`${cash} Dr 700 Cr 0`, 'Debtors Dr 0 Cr 700'].sort(),
    'nothing written off: as before'
  );
});

test('every balance moves as it did the old way', async (t) => {
  for (const [kind, off] of [
    ['SalesInvoice', 10000],
    ['PurchaseInvoice', 10000],
    ['SalesInvoice', 110000],
  ] as const) {
    const a = await balances();
    await postingWriteOffsTheOldWay(async () =>
      settle(await invoice(kind, 110000), off)
    );
    const b = await balances();
    await settle(await invoice(kind, 110000), off);
    const c = await balances();
    t.deepEqual(movedBy(b, c), movedBy(a, b), `${kind}, ${off} written off`);
  }
});

test('an old payment keeps its rows, and a cancel reverses exactly those', async (t) => {
  const start = await balances();
  const inv = await invoice('SalesInvoice', 110000);
  const invoiced = await balances();
  const old = await postingWriteOffsTheOldWay(() => settle(inv, 10000));
  const posted = await ledger(old.name!);
  t.deepEqual(
    words(posted),
    [
      `${cash} Dr 110000 Cr 0`,
      `${cash} Dr 0 Cr 10000`,
      `${writeOff} Dr 10000 Cr 0`,
      'Debtors Dr 0 Cr 110000',
    ].sort(),
    'posted the old way'
  );
  await ((await fyo.doc.getDoc('Payment', old.name!)) as Payment).cancel();
  const after = await ledger(old.name!);
  t.equal(after.length, 8, 'four rows, four reversals');
  t.ok(
    after.every((r) => r.reverted),
    'none is live'
  );
  for (const p of posted) {
    const reversal = after.find((r) => String(r.reverts) === String(p.name));
    t.deepEqual(
      [reversal?.account, Number(reversal?.debit), Number(reversal?.credit)],
      [p.account, Number(p.credit), Number(p.debit)],
      `${String(p.account)}: reversed as posted, not as it would post now`
    );
  }
  t.deepEqual(await balances(), invoiced, 'and every balance is back');
  t.notDeepEqual(invoiced, start, 'the invoice itself stays');
});

test('the repair at opening knows both shapes as right', async (t) => {
  const cancelled = await settle(await invoice('SalesInvoice', 5000), 500);
  await cancelled.cancel();
  const plan = await planWriteOffRepair(fyo);
  t.deepEqual(
    [plan.repaired, plan.changes, plan.notRepaired],
    [[], [], []],
    'nothing to repair and nothing to check by hand'
  );
});

closeTestFyo(fyo, __filename);
