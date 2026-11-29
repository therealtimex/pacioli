/**
 * A payment's tax transfer (tools #8, verifier-2 r4): when a tax row has a
 * payment account, paying the invoice moves the tax from its account to the
 * payment account. Upstream moved the unrounded sum of the invoice's tax
 * items: 3 × 33.33 at 12% posted 12.00 on the tax account and moved 11.9988,
 * leaving 0.0012 and sub-cent ledger rows. Each invoice's transfer is now
 * rounded to the company currency's minor unit, as the invoice rounds its
 * own tax rows, so the tax account ends at exactly zero.
 *
 * A synthetic India company (INR, 2 decimals); figures are made up.
 */
import { isPesa } from 'fyo/utils';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

/** A Money as it is, or a stored value as Money. */
const m = (v: unknown): Money =>
  isPesa(v) ? (v as Money) : fyo.pesa(String(v ?? 0));

const HELD = 'Test Tax Held';
const DUE = 'Test Tax Due';

async function invoice(rate: number, quantity: number) {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    date: '2026-05-10',
  });
  await sinv.set('party', 'Tax Customer');
  await sinv.append('items', {
    item: 'Tax Gadget',
    rate: fyo.pesa(rate),
    quantity,
    tax: 'Test Tax 12',
  });
  await sinv.sync();
  await sinv.submit();
  return sinv;
}

async function pay(invoices: { name: string; amount: unknown }[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Tax Customer',
    date: '2026-05-20',
    paymentType: 'Receive',
    account: 'Debtors',
    paymentAccount: 'Cash',
    paymentMethod: 'Cash',
    amount: invoices.reduce((a, i) => a.add(m(i.amount)), fyo.pesa(0)),
    for: invoices.map((i) => ({
      referenceType: ModelNameEnum.SalesInvoice,
      referenceName: i.name,
      amount: i.amount,
    })),
  } as any);
  await payment.sync();
  await payment.submit();
  return payment;
}

async function balance(account: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false },
  })) as { debit: string; credit: string }[];
  return rows
    .reduce((a, r) => a.add(r.debit).sub(r.credit), fyo.pesa(0))
    .round(4);
}

async function ledgerOf(name: string) {
  return (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: string; credit: string }[];
}

const wholeCents = (v: string) =>
  fyo.pesa(v).round(4) === fyo.pesa(v).round(2) + '00';

test('setup: a 12% tax whose account has a payment account', async (t) => {
  for (const name of [HELD, DUE]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        parentAccount: 'Duties and Taxes',
        rootType: 'Liability',
        isGroup: false,
      })
      .sync();
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'Test Tax 12',
      details: [{ account: HELD, payment_account: DUE, rate: 12 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Tax Gadget',
      rate: fyo.pesa(1),
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Tax Customer', role: 'Customer' })
    .sync();
  t.pass('accounts, tax template, item, customer');
});

test('one invoice: 3 × 33.33 at 12% posts 12.00 and the payment moves 12.00', async (t) => {
  const sinv = await invoice(33.33, 3);
  t.equal(m(sinv.grandTotal).round(2), '111.99', 'invoice 99.99 + tax 12.00');
  t.equal(
    await balance(HELD),
    '-12.0000',
    'the invoice credits 12.00 to the tax account'
  );

  const payment = await pay([
    { name: sinv.name!, amount: sinv.outstandingAmount },
  ]);
  const taxes = (payment.taxes ?? []) as { amount: unknown }[];
  t.deepEqual(
    taxes.map((r) => m(r.amount).round(4)),
    ['12.0000'],
    'the transfer is 12.00, not 11.9988'
  );
  t.equal(
    await balance(HELD),
    '0.0000',
    'the tax account ends at exactly zero'
  );
  t.equal(await balance(DUE), '-12.0000', 'the payment account takes 12.00');
  const rows = await ledgerOf(payment.name!);
  t.ok(
    rows.every((r) => wholeCents(r.debit) && wholeCents(r.credit)),
    `every payment ledger row is whole paise (${rows.length} rows)`
  );
});

test('two invoices in one payment: each transfer rounded, as each invoice posted', async (t) => {
  const start = m(await balance(HELD));
  const a = await invoice(33.33, 3); // tax 11.9988 → 12.00
  const b = await invoice(0.05, 1); // tax 0.006 → 0.01
  const posted = m(await balance(HELD))
    .sub(start)
    .round(4);
  t.equal(posted, '-12.0100', 'the two invoices post 12.00 + 0.01');
  const payment = await pay([
    { name: a.name!, amount: a.outstandingAmount },
    { name: b.name!, amount: b.outstandingAmount },
  ]);
  const taxes = (payment.taxes ?? []) as { amount: unknown }[];
  t.deepEqual(
    taxes.map((r) => m(r.amount).round(4)),
    ['12.0100'],
    'the payment moves 12.01 (rounding the sum, 12.0048, would leave 0.01 behind)'
  );
  t.equal(
    await balance(HELD),
    '0.0000',
    'the tax account ends at exactly zero'
  );
});

closeTestFyo(fyo, __filename);
