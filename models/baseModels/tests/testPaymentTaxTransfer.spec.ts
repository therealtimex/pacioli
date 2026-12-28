/**
 * A payment's tax transfer (tools #8, verifier-2 r4): when a tax row has a
 * payment account, paying the invoice moves the tax from its account to the
 * payment account. Upstream moved the unrounded sum of the invoice's tax
 * items: 3 × 33.33 at 12% posted 12.00 on the tax account and moved 11.9988,
 * leaving 0.0012 and sub-cent ledger rows. Each invoice's transfer is now
 * rounded to the company currency's minor unit, as the invoice rounds its
 * own tax rows, so the tax account ends at exactly zero.
 *
 * Core-task r7 (verifier-2 r8 P3, P4): a partial payment moves its share
 * of the tax, cumulatively rounded, so the payments that settle an invoice
 * add up to its tax; a refund of a credit note (or of a debit note) moves
 * the tax back, the direction coming from the document, not paymentType;
 * a cancelled payment keeps the transfer it posted.
 *
 * A synthetic India company (INR, 2 decimals); figures are made up.
 */
import { isPesa } from 'fyo/utils';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  setupTestFyo,
  withReturnReason,
} from 'tests/helpers';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

/** A Money as it is, or a stored value as Money. */
const m = (v: unknown): Money =>
  isPesa(v) ? (v as Money) : fyo.pesa(String(v ?? 0));

const HELD = 'Test Tax Held';
const DUE = 'Test Tax Due';

async function invoice(rate: number, quantity: number, tax = 'Test Tax 12') {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    date: '2026-05-10',
  });
  await sinv.set('party', 'Tax Customer');
  await sinv.append('items', {
    item: 'Tax Gadget',
    rate: fyo.pesa(rate),
    quantity,
    tax,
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
  // Issue 229: one row per invoice, naming it; the account's sum is the same.
  const taxes = (payment.taxes ?? []) as {
    amount: unknown;
    heldTaxOf?: string;
  }[];
  t.deepEqual(
    taxes.map((r) => [r.heldTaxOf, m(r.amount).round(4)]),
    [
      [a.name, '12.0000'],
      [b.name, '0.0100'],
    ],
    'a row per invoice, each its own posted tax'
  );
  t.equal(
    taxes.reduce((sum, r) => sum.add(m(r.amount)), fyo.pesa(0)).round(4),
    '12.0100',
    'the payment moves 12.01 (rounding the sum, 12.0048, would leave 0.01 behind)'
  );
  t.equal(
    await balance(HELD),
    '0.0000',
    'the tax account ends at exactly zero'
  );
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function purchase(rate: number, quantity: number) {
  const pinv = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
    account: 'Creditors',
    date: '2026-06-10',
  });
  await pinv.set('party', 'Tax Supplier');
  await pinv.append('items', {
    item: 'Tax Gadget',
    rate: fyo.pesa(rate),
    quantity,
    tax: 'Test Tax 12',
  });
  await pinv.sync();
  await pinv.submit();
  return pinv as Invoice;
}

async function returnOf(doc: Invoice) {
  const ret = withReturnReason(await doc.getReturnDoc()) as Invoice;
  await ret.runFormulas();
  await ret.sync();
  await ret.submit();
  return ret;
}

/** A payment of `amount` against one document, in either direction. */
async function payment(
  referenceType: string,
  referenceName: string,
  amount: string,
  paymentType: 'Receive' | 'Pay',
  party: string,
  partyAccount: string
) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party,
    date: '2026-06-20',
    paymentType,
    account: paymentType === 'Receive' ? partyAccount : 'Cash',
    paymentAccount: paymentType === 'Receive' ? 'Cash' : partyAccount,
    paymentMethod: 'Cash',
    amount: fyo.pesa(amount),
    for: [{ referenceType, referenceName, amount: fyo.pesa(amount) }],
  } as Any);
  await doc.sync();
  await doc.submit();
  return doc;
}
const receive = (name: string, amount: string) =>
  payment(
    ModelNameEnum.SalesInvoice,
    name,
    amount,
    'Receive',
    'Tax Customer',
    'Debtors'
  );
const refundSale = (name: string, amount: string) =>
  payment(
    ModelNameEnum.SalesInvoice,
    name,
    amount,
    'Pay',
    'Tax Customer',
    'Debtors'
  );
const paySupplier = (name: string, amount: string) =>
  payment(
    ModelNameEnum.PurchaseInvoice,
    name,
    amount,
    'Pay',
    'Tax Supplier',
    'Creditors'
  );
const refundPurchase = (name: string, amount: string) =>
  payment(
    ModelNameEnum.PurchaseInvoice,
    name,
    amount,
    'Receive',
    'Tax Supplier',
    'Creditors'
  );

const transfer = (p: Any) =>
  (((p as { taxes?: unknown }).taxes ?? []) as { amount: unknown }[]).map((r) =>
    m(r.amount).round(2)
  );

/** The change in an account's balance since `start`. */
async function moved(account: string, start: Money) {
  return m(await balance(account))
    .sub(start)
    .round(2);
}

test('setup: partial payments on, a supplier', async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Tax Supplier', role: 'Supplier' })
    .sync();
  t.pass('ready');
});

test('P3: two partial payments move 6.00 + 6.00 and leave the tax account at zero', async (t) => {
  const held = m(await balance(HELD));
  const due = m(await balance(DUE));
  const sinv = await invoice(33.33, 3); // 111.99, tax 12.00
  // 12 × 56 / 111.99 = 6.0005 → 6.00; then 12 − 6.00.
  const first = await receive(sinv.name!, '56');
  t.deepEqual(transfer(first), ['6.00'], 'the first moves its share, 6.00');
  const second = await receive(sinv.name!, '55.99');
  t.deepEqual(transfer(second), ['6.00'], 'the second moves the rest, 6.00');
  t.equal(
    await moved(HELD, held),
    '0.00',
    'the tax account: credited 12, debited 12'
  );
  t.equal(await moved(DUE, due), '-12.00', 'the payment account takes 12.00');
  for (const p of [first, second]) {
    const rows = await ledgerOf(p.name!);
    t.ok(
      rows.every((r) => !m(r.debit).isNegative() && !m(r.credit).isNegative()),
      `${p.name!}: no negative ledger amount`
    );
  }
});

test('420: with a whole cent still open, it is not the last payment', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'Test Tax 120',
      details: [{ account: HELD, payment_account: DUE, rate: 120 }],
    })
    .sync();
  const sinv = await invoice(100, 1, 'Test Tax 120'); // 220, tax 120
  const first = await receive(sinv.name!, '219.99');
  t.deepEqual(transfer(first), ['119.99'], 'its share, 119.9945');
  const last = await receive(sinv.name!, '0.01');
  t.deepEqual(transfer(last), ['0.01'], 'the last one takes the rest');
});

test('420: a tax below zero: no payment moves more than still waits', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'Test Tax less 12',
      details: [{ account: HELD, payment_account: DUE, rate: -12 }],
    })
    .sync();
  const sinv = await invoice(100, 1, 'Test Tax less 12'); // 88, tax -12
  const first = await receive(sinv.name!, '44');
  t.deepEqual(transfer(first), ['-6.00'], 'its share');
  // As if it had moved all of it, as Frappe Books did.
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
    fields: ['name'],
    filters: { parent: first.name! },
  })) as { name: string }[];
  await fyo.db.update(ModelNameEnum.TaxSummary, {
    name: row.name,
    amount: fyo.pesa(-12),
  });
  t.deepEqual(transfer(await receive(sinv.name!, '20')), [], 'none is left');
  t.deepEqual(transfer(await receive(sinv.name!, '24')), [], 'nor at the end');
  await fyo.db.update(ModelNameEnum.TaxSummary, {
    name: row.name,
    amount: fyo.pesa(-6),
  });
});

test('P3: a cancelled partial payment keeps its transfer; the next one takes it up', async (t) => {
  const held = m(await balance(HELD));
  const sinv = await invoice(33.33, 3); // 111.99, tax 12.00
  // 12 × 10 / 111.99 = 1.0715 → 1.07; 12 × 40 / 111.99 = 4.2861 → 4.29.
  const a = await receive(sinv.name!, '10');
  const b = await receive(sinv.name!, '30');
  t.deepEqual(
    [transfer(a), transfer(b)],
    [['1.07'], ['3.22']],
    '1.07, then 4.29 − 1.07 = 3.22'
  );
  await b.cancel();
  // Re-run after its own posting, the formula would read 40 settled and
  // give 12 × 70 / 111.99 → 7.50 − 4.29 = 3.21.
  t.deepEqual(
    transfer(b),
    ['3.22'],
    'the cancelled payment keeps the 3.22 it posted (not recomputed)'
  );
  t.equal(
    await moved(HELD, held),
    '-10.93',
    'the cancel puts its 3.22 back on the tax account'
  );
  // Outstanding 101.99 again: 12 − round(12 × 10 / 111.99) = 12 − 1.07.
  const c = await receive(sinv.name!, '101.99');
  t.deepEqual(transfer(c), ['10.93'], 'the last moves 10.93');
  t.equal(await moved(HELD, held), '0.00', 'the tax account ends at zero');
});

test('P3: small payments: the rounding is cumulative, not per payment', async (t) => {
  const held = m(await balance(HELD));
  const sinv = await invoice(33.33, 3); // 111.99, tax 12.00
  // Settled 0.05, 0.10, 0.15: 12 × s / 111.99 = 0.0054, 0.0107, 0.0161,
  // rounded 0.01, 0.01, 0.02: the transfers 0.01, 0, 0.01. Rounding each
  // payment's own share would move 0.01 three times, and the last payment
  // 11.98, 0.01 too much in all.
  const parts = [];
  for (let i = 0; i < 3; i++) parts.push(await receive(sinv.name!, '0.05'));
  t.deepEqual(
    parts.map(transfer),
    [['0.01'], [], ['0.01']],
    '0.01, nothing, 0.01'
  );
  const rest = await receive(sinv.name!, '111.84');
  t.deepEqual(transfer(rest), ['11.98'], 'the rest moves 12 − 0.02');
  t.equal(await moved(HELD, held), '0.00', 'the tax account ends at zero');
});

test('P4: invoice, receipt, credit note, refund: both accounts back where they were', async (t) => {
  const held = m(await balance(HELD));
  const due = m(await balance(DUE));
  const sinv = (await invoice(33.33, 3)) as Invoice;
  await receive(sinv.name!, '111.99');
  t.equal(
    await moved(DUE, due),
    '-12.00',
    'the receipt moves 12.00 to the payment account'
  );
  const note = await returnOf(sinv);
  t.equal(m(note.grandTotal).round(2), '-111.99', 'a full credit note');
  t.equal(
    await moved(HELD, held),
    '12.00',
    'the note debits the tax account 12.00'
  );
  const refund = await refundSale(note.name!, '111.99');
  t.deepEqual(transfer(refund), ['-12.00'], "the note's transfer is negative");
  const rows = (await ledgerOf(refund.name!)).filter((r) =>
    [HELD, DUE].includes(r.account)
  );
  t.deepEqual(
    rows
      .map((r) => [r.account, m(r.debit).round(2), m(r.credit).round(2)])
      .sort(),
    [
      [DUE, '12.00', '0.00'],
      [HELD, '0.00', '12.00'],
    ],
    'the refund credits the tax account and debits the payment account (no negatives)'
  );
  t.equal(
    await moved(HELD, held),
    '0.00',
    'the tax account: back where it was'
  );
  t.equal(
    await moved(DUE, due),
    '0.00',
    'the payment account: back where it was'
  );
});

test('P4: a partial refund of a credit note moves its share back', async (t) => {
  const held = m(await balance(HELD));
  const due = m(await balance(DUE));
  const sinv = (await invoice(33.33, 3)) as Invoice;
  await receive(sinv.name!, '111.99');
  const note = await returnOf(sinv);
  // −12 × 50 / 111.99 = −5.3576 → −5.36; then the rest, −6.64.
  const first = await refundSale(note.name!, '50');
  t.deepEqual(transfer(first), ['-5.36'], 'the first refund moves −5.36');
  const rest = await refundSale(note.name!, '61.99');
  t.deepEqual(transfer(rest), ['-6.64'], 'the rest moves −6.64');
  t.equal(await moved(HELD, held), '0.00', 'the tax account back');
  t.equal(await moved(DUE, due), '0.00', 'the payment account back');
});

test('purchase mirror: paid in two parts, a debit note, refunded by the supplier', async (t) => {
  const held = m(await balance(HELD));
  const due = m(await balance(DUE));
  const pinv = await purchase(33.33, 3); // 111.99, tax 12.00 debited
  t.equal(
    await moved(HELD, held),
    '12.00',
    'the purchase debits the tax account'
  );
  const a = await paySupplier(pinv.name!, '56');
  const b = await paySupplier(pinv.name!, '55.99');
  t.deepEqual(
    [transfer(a), transfer(b)],
    [['6.00'], ['6.00']],
    '6.00 and 6.00'
  );
  t.equal(await moved(HELD, held), '0.00', 'the tax account back to zero');
  t.equal(await moved(DUE, due), '12.00', 'the payment account debited 12.00');
  const note = await returnOf(pinv);
  t.equal(
    await moved(HELD, held),
    '-12.00',
    'the debit note credits the tax account'
  );
  const refund = await refundPurchase(note.name!, '111.99');
  t.deepEqual(transfer(refund), ['-12.00'], "the debit note's transfer");
  const rows = (await ledgerOf(refund.name!)).filter((r) =>
    [HELD, DUE].includes(r.account)
  );
  t.deepEqual(
    rows
      .map((r) => [r.account, m(r.debit).round(2), m(r.credit).round(2)])
      .sort(),
    [
      [DUE, '0.00', '12.00'],
      [HELD, '12.00', '0.00'],
    ],
    'the refund debits the tax account and credits the payment account'
  );
  t.equal(await moved(HELD, held), '0.00', 'the tax account back where it was');
  t.equal(
    await moved(DUE, due),
    '0.00',
    'the payment account back where it was'
  );
});

test('a foreign invoice: a payment is refused, so no transfer is made in the wrong currency', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Tax Overseas',
      role: 'Customer',
      currency: 'USD',
    })
    .sync();
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    date: '2026-06-10',
  });
  await sinv.set('party', 'Tax Overseas');
  await sinv.set('currency', 'USD');
  await sinv.set('exchangeRate', 80);
  await sinv.append('items', {
    item: 'Tax Gadget',
    rate: fyo.pesa(10),
    quantity: 1,
    tax: 'Test Tax 12',
  });
  await sinv.sync();
  await sinv.submit();
  t.equal(sinv.currency, 'USD', 'a USD invoice');
  let message = '';
  try {
    await payment(
      ModelNameEnum.SalesInvoice,
      sinv.name!,
      String(m(sinv.baseGrandTotal).round(2)),
      'Receive',
      'Tax Overseas',
      'Debtors'
    );
  } catch (e) {
    message = String((e as Error).message);
  }
  t.ok(
    /journal entry/.test(message) && message.includes('USD'),
    `refused: ${message.slice(0, 80)}…`
  );
});

test('issue 229: a journal entry settles an invoice whose tax has a payment account, and moves it', async (t) => {
  const held = m(await balance(HELD));
  const due = m(await balance(DUE));
  const sinv = await invoice(33.33, 3);
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-06-25',
    accounts: [
      { account: 'Cash', debit: fyo.pesa(111.99), credit: fyo.pesa(0) },
      {
        account: 'Debtors',
        party: 'Tax Customer',
        debit: fyo.pesa(0),
        credit: fyo.pesa(111.99),
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: sinv.name,
      },
    ],
  } as Any);
  await je.sync();
  await je.submit();
  t.equal(
    await moved(HELD, held),
    '0.00',
    'the entry moves the tax off the holding account (it was refused, JOURNAL_REFERENCE_PAYMENT_ACCOUNT_TAX)'
  );
  t.equal(await moved(DUE, due), '-12.00', 'onto the payment account');
});

closeTestFyo(fyo, __filename);
