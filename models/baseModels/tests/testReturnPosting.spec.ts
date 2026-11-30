/**
 * Spike 03 / WP1.1: returns post magnitudes in the reversed direction.
 *
 * Read signed (debit − credit), an invoice plus its full credit note leaves
 * the party's receivable, income and tax at 0; a partial credit note nets
 * proportionally. Covered: sales and purchase returns, a credit note against
 * a partly paid invoice and its refund, a discounted return (no Round Off),
 * and a cancelled return. No ledger row of any of these holds a negative
 * amount.
 */
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { Invoice } from '../Invoice/Invoice';
import { Payment } from '../Payment/Payment';

const DATE = parseCalendarDate('2026-06-15');
const fyo = getTestFyo();

type Line = {
  item?: string;
  rate: number;
  quantity: number;
  tax?: string;
  itemDiscountPercent?: number;
};

async function createMasters() {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Tax A',
      rootType: 'Liability',
      parentAccount: 'Duties and Taxes',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'GST 10',
      details: [{ account: 'Tax A', rate: 10 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'Rebate -5',
      details: [{ account: 'Tax A', rate: -5 }],
    })
    .sync();
  for (const name of ['Widget', 'Gadget']) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(100),
        unit: 'Unit',
        for: 'Both',
      })
      .sync();
  }
  for (const name of [
    'Acme',
    'Beta',
    'Gamma',
    'Delta',
    'Epsilon',
    'Zeta',
    'Eta',
    'Theta',
    'Iota',
  ]) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  }
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
  await settings.setAndSync('enablePartialPayment', true);
}

async function invoice(
  schemaName: ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice,
  party: string,
  lines: Line[],
  extra: Record<string, unknown> = {}
): Promise<Invoice> {
  const isSales = schemaName === ModelNameEnum.SalesInvoice;
  const doc = fyo.doc.getNewDoc(schemaName, {
    party,
    account: isSales ? 'Debtors' : 'Creditors',
    date: DATE,
    ...extra,
    items: lines.map((l) => ({
      item: l.item ?? 'Widget',
      rate: fyo.pesa(l.rate),
      quantity: l.quantity,
      tax: l.tax ?? null,
      itemDiscountPercent: l.itemDiscountPercent ?? 0,
    })),
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

/** Return of `inv`; `quantities` (by item) makes it partial. */
async function returnOf(inv: Invoice, quantities?: Record<string, number>) {
  const ret = (await inv.getReturnDoc()) as Invoice;
  ret.date = DATE;
  if (quantities) {
    for (const row of ret.items ?? []) {
      await row.set('quantity', -quantities[row.item as string]);
    }
  }
  await ret.runFormulas();
  await ret.sync();
  await ret.submit();
  return ret;
}

interface Row {
  account: string;
  party: string | null;
  debit: string;
  credit: string;
  referenceName: string;
  reverted: number;
}

async function rows(filters: Record<string, unknown> = {}): Promise<Row[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'party',
      'debit',
      'credit',
      'referenceName',
      'reverted',
    ],
    filters: filters as never,
  })) as unknown as Row[];
}

/** Σ debit − Σ credit over every row (reversals included). */
async function balance(account: string, refs: string[], party?: string) {
  let sum = fyo.pesa(0);
  for (const r of await rows({ account })) {
    if (!refs.includes(r.referenceName)) continue;
    if (party && r.party !== party) continue;
    sum = sum.add(r.debit).sub(r.credit);
  }
  return sum;
}

async function noNegatives(t: Test, refs: string[], label: string) {
  const bad = (await rows()).filter(
    (r) =>
      refs.includes(r.referenceName) &&
      (fyo.pesa(r.debit).isNegative() || fyo.pesa(r.credit).isNegative())
  );
  t.deepEqual(
    bad.map(
      (r) => `${r.referenceName} ${r.account} Dr ${r.debit} Cr ${r.credit}`
    ),
    [],
    `${label}: no negative ledger amounts`
  );
  const roundOff = (await rows({ account: 'Round Off' })).filter((r) =>
    refs.includes(r.referenceName)
  );
  t.equal(roundOff.length, 0, `${label}: no Round Off entry`);
}

async function outstanding(schemaName: string, name: string) {
  return (await fyo.getValue(schemaName, name, 'outstandingAmount')) as Money;
}

function eq(t: Test, actual: Money, expected: number, msg: string) {
  t.ok(actual.eq(expected), `${msg}: ${actual.round(2)} == ${expected}`);
}

async function ledgerOf(doc: Doc) {
  return (await rows({ referenceName: doc.name!, reverted: false }))
    .map(
      (r) =>
        `${r.account} Dr ${fyo.pesa(r.debit).round(2)} Cr ${fyo
          .pesa(r.credit)
          .round(2)}`
    )
    .sort();
}

test('setup', async () => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Returns Co',
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    fyo
  );
  await createMasters();
});

test('sales: invoice + full credit note nets to 0', async (t) => {
  const si = await invoice(ModelNameEnum.SalesInvoice, 'Acme', [
    { rate: 100, quantity: 2, tax: 'GST 10' },
  ]);
  const cn = await returnOf(si);
  eq(t, cn.grandTotal!, -220, 'credit note grand total');
  t.deepEqual(
    await ledgerOf(cn),
    [
      'Debtors Dr 0.00 Cr 220.00',
      'Sales Dr 200.00 Cr 0.00',
      'Tax A Dr 20.00 Cr 0.00',
    ],
    'credit note posts magnitudes in the reversed direction'
  );
  const refs = [si.name!, cn.name!];
  eq(t, await balance('Debtors', refs, 'Acme'), 0, 'receivable');
  eq(t, await balance('Sales', refs), 0, 'income');
  eq(t, await balance('Tax A', refs), 0, 'tax');
  await noNegatives(t, refs, 'sales full');
});

test('sales: partial credit note nets proportionally', async (t) => {
  const si = await invoice(ModelNameEnum.SalesInvoice, 'Beta', [
    { item: 'Widget', rate: 100, quantity: 4, tax: 'GST 10' },
    { item: 'Gadget', rate: 50, quantity: 2, tax: 'GST 10' },
  ]);
  eq(t, si.grandTotal!, 550, 'invoice grand total');
  const cn = await returnOf(si, { Widget: 1, Gadget: 0 });
  eq(t, cn.grandTotal!, -110, 'credit note grand total');
  const refs = [si.name!, cn.name!];
  eq(t, await balance('Debtors', refs, 'Beta'), 440, 'receivable 550 − 110');
  eq(
    t,
    await balance('Sales', refs),
    -400,
    'income 500 − 100 (credit balance)'
  );
  eq(t, await balance('Tax A', refs), -40, 'tax 50 − 10 (credit balance)');
  await noNegatives(t, refs, 'sales partial');
});

test('a return line keeps the invoice rate when its quantity or date changes', async (t) => {
  // The item master's rate differs from the invoice's: upstream re-priced a
  // return line from the master when its quantity or the return's date was
  // set, so a partial note posted 1 x 1 instead of 1 x 226.80. (Figures
  // chosen so per-document tax rounding leaves no cent: see notes.md,
  // finding 9.)
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Repriced',
      rate: fyo.pesa(1),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Kappa', role: 'Both' })
    .sync();
  const later = parseCalendarDate('2026-06-20');

  for (const schemaName of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ] as const) {
    const label =
      schemaName === ModelNameEnum.SalesInvoice ? 'sales' : 'purchase';
    const inv = await invoice(schemaName, 'Kappa', [
      { item: 'Repriced', rate: 226.8, quantity: 4, tax: 'GST 10' },
    ]);
    eq(t, inv.grandTotal!, 997.92, `${label}: invoice 4 x 226.80 + 10%`);

    // Partial, as documented for agent-dev: set the quantity, then the date.
    const partial = (await inv.getReturnDoc()) as Invoice;
    await partial.items![0].set('quantity', -1);
    await partial.set('date', later);
    await partial.runFormulas();
    await partial.sync();
    await partial.submit();
    const line = partial.items![0];
    eq(t, line.rate!, 226.8, `${label} partial: rate as on the invoice`);
    eq(t, line.amount!, -226.8, `${label} partial: amount -1 x 226.80`);
    eq(t, partial.grandTotal!, -249.48, `${label} partial: grand total`);
    eq(
      t,
      await outstanding(schemaName, inv.name!),
      748.44,
      `${label}: invoice outstanding 997.92 − 249.48`
    );

    // The rest, with the date set on the return.
    const rest = (await inv.getReturnDoc()) as Invoice;
    await rest.set('date', later);
    await rest.runFormulas();
    await rest.sync();
    await rest.submit();
    t.equal(rest.items![0].quantity, -3, `${label} rest: the 3 left`);
    eq(t, rest.items![0].rate!, 226.8, `${label} rest: rate as on the invoice`);
    eq(t, rest.grandTotal!, -748.44, `${label} rest: grand total`);
    eq(
      t,
      await outstanding(schemaName, inv.name!),
      0,
      `${label}: invoice fully returned`
    );
    const refs = [inv.name!, partial.name!, rest.name!];
    const control =
      schemaName === ModelNameEnum.SalesInvoice ? 'Debtors' : 'Creditors';
    eq(
      t,
      await balance(control, refs, 'Kappa'),
      0,
      `${label}: party nets to 0`
    );
    await noNegatives(t, refs, `${label} repriced`);
  }
});

test('a return that completes the invoice nets it to exactly 0 (tax rounding)', async (t) => {
  // Lead decision 2. Tax rounded per note: 22.68 + 22.68 + 45.37 = 90.73,
  // but the invoice's tax is 90.74 (4 x 226.84 x 10%). The last note takes
  // the remaining amounts instead.
  for (const name of ['Lambda', 'Mu', 'Nu']) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  }

  const si = await invoice(ModelNameEnum.SalesInvoice, 'Lambda', [
    { rate: 226.84, quantity: 4, tax: 'GST 10' },
  ]);
  eq(t, si.grandTotal!, 998.1, 'invoice 907.36 + tax 90.74');
  const n1 = await returnOf(si, { Widget: 1 });
  const n2 = await returnOf(si, { Widget: 1 });
  eq(t, n1.grandTotal!, -249.52, 'first note: its own tax, 22.68');
  eq(t, n2.grandTotal!, -249.52, 'second note: its own tax, 22.68');
  const n3 = await returnOf(si);
  t.equal(n3.items![0].quantity, -2, 'the last note returns the 2 left');
  eq(t, n3.netTotal!, -453.68, 'last note: remaining net 907.36 − 453.68');
  eq(
    t,
    n3.taxes![0].amount!,
    -45.38,
    'last note: remaining tax 90.74 − 45.36 (not 45.37)'
  );
  eq(t, n3.grandTotal!, -499.06, 'last note: remaining grand');

  const refs = [si.name!, n1.name!, n2.name!, n3.name!];
  eq(t, await balance('Debtors', refs, 'Lambda'), 0, 'receivable exactly 0');
  eq(t, await balance('Sales', refs), 0, 'income exactly 0');
  eq(t, await balance('Tax A', refs), 0, 'tax exactly 0');
  eq(
    t,
    await outstanding(ModelNameEnum.SalesInvoice, si.name!),
    0,
    'invoice outstanding 0'
  );
  await noNegatives(t, refs, 'completed by three notes');

  // Purchase side, two notes.
  const pi = await invoice(ModelNameEnum.PurchaseInvoice, 'Lambda', [
    { rate: 226.84, quantity: 4, tax: 'GST 10' },
  ]);
  const d1 = await returnOf(pi, { Widget: 1 });
  const d2 = await returnOf(pi);
  const prefs = [pi.name!, d1.name!, d2.name!];
  eq(t, d2.grandTotal!, -748.58, 'last debit note: 998.10 − 249.52');
  eq(t, await balance('Creditors', prefs, 'Lambda'), 0, 'payable exactly 0');
  eq(t, await balance('Tax A', prefs), 0, 'tax exactly 0');
  await noNegatives(t, prefs, 'debit notes');
});

test('a return that completes the invoice nets discounts to exactly 0 too', async (t) => {
  const discountAccount = (await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'discountAccount'
  )) as string;
  const si = await invoice(
    ModelNameEnum.SalesInvoice,
    'Mu',
    [
      {
        item: 'Widget',
        rate: 33.33,
        quantity: 3,
        tax: 'GST 10',
        itemDiscountPercent: 10,
      },
      { item: 'Gadget', rate: 12.35, quantity: 3, tax: 'GST 10' },
    ],
    { discountPercent: 7.25 }
  );
  const n1 = await returnOf(si, { Widget: 1, Gadget: 1 });
  const n2 = await returnOf(si, { Widget: 1, Gadget: 1 });
  const n3 = await returnOf(si);
  const refs = [si.name!, n1.name!, n2.name!, n3.name!];
  eq(t, await balance('Debtors', refs, 'Mu'), 0, 'receivable exactly 0');
  eq(t, await balance('Sales', refs), 0, 'income exactly 0');
  eq(t, await balance('Tax A', refs), 0, 'tax exactly 0');
  eq(t, await balance(discountAccount, refs), 0, 'discount exactly 0');
  await noNegatives(t, refs, 'discounted, three notes');
});

test('over-return is refused on every path that submits', async (t) => {
  const si = await invoice(ModelNameEnum.SalesInvoice, 'Nu', [
    { rate: 100, quantity: 2, tax: 'GST 10' },
  ]);
  const rejects = async (p: Promise<unknown>, msg: string) => {
    try {
      await p;
      t.fail(`${msg}: did not throw`);
    } catch (error) {
      t.match(
        String((error as Error).message),
        /returns more than is still unreturned/,
        msg
      );
    }
  };

  const tooMany = (await si.getReturnDoc()) as Invoice;
  tooMany.date = DATE;
  await tooMany.items![0].set('quantity', -3);
  await tooMany.runFormulas();
  await tooMany.sync();
  await rejects(tooMany.submit(), 'submit of −3 against 2: refused');
  const stored = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['submitted'],
    filters: { name: tooMany.name! },
  })) as { submitted: unknown }[];
  t.equal(!!stored[0].submitted, false, 'still a draft (stored)');
  await (
    await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, tooMany.name!, {
      skipDocumentCache: true,
    })
  ).delete();

  const full = await returnOf(si);
  t.equal(full.items![0].quantity, -2, 'a full return is allowed');

  const again = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Nu',
    account: 'Debtors',
    date: DATE,
    returnAgainst: si.name,
    items: [
      { item: 'Widget', rate: fyo.pesa(100), quantity: -1, tax: 'GST 10' },
    ],
  }) as Invoice;
  await again.runFormulas();
  await again.sync();
  await rejects(again.submit(), 'a second return after a full one: refused');
  const reloaded = await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    again.name!,
    { skipDocumentCache: true }
  );
  await rejects(
    reloaded.setAndSync('submitted', true),
    'setting submitted directly: refused'
  );
  const posted = await rows({ referenceName: again.name! });
  t.equal(posted.length, 0, 'nothing posted for it');
  const ledger = await rows({ referenceName: si.name! });
  t.ok(ledger.length > 0, 'the invoice is unchanged');
});

test('over-return is refused per invoice line: same item at another rate', async (t) => {
  // core-verify r3 R6: Widget 2 x 10.05 and Widget 2 x 12.40. A note line of
  // 3 at 10.05 may not take the third unit from the 12.40 line.
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Xi', role: 'Both' })
    .sync();
  const si = await invoice(ModelNameEnum.SalesInvoice, 'Xi', [
    { rate: 10.05, quantity: 2, tax: 'GST 10' },
    { rate: 12.4, quantity: 2, tax: 'GST 10' },
  ]);

  const note = (await si.getReturnDoc()) as Invoice;
  note.date = DATE;
  t.deepEqual(
    note.items!.map((r) => `${r.quantity} x ${r.rate!.round(2)}`),
    ['-2 x 10.05', '-2 x 12.40'],
    'getReturnDoc: each row at its invoice line rate'
  );
  await note.items![0].set('quantity', -3);
  await note.items![1].set('quantity', 0);
  await note.runFormulas();
  await note.sync();
  try {
    await note.submit();
    t.fail('3 at 10.05 against 2 at 10.05: did not throw');
  } catch (error) {
    t.match(
      String((error as Error).message),
      /Widget 3 at 10\.05 \(unreturned at that rate: 2\)/,
      '3 at 10.05 against 2 at 10.05: refused'
    );
  }
  t.equal(
    (await rows({ referenceName: note.name! })).length,
    0,
    'nothing posted'
  );

  const fresh = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, note.name!, {
    skipDocumentCache: true,
  });
  await fresh.delete();

  // 2 at 10.05 and 1 at 12.40, then the completing note: 1 at 12.40, whose
  // line is 12.40 x -1 (the verifier's r3 repro had -14.75 here).
  const partial = (await si.getReturnDoc()) as Invoice;
  partial.date = DATE;
  await partial.items![1].set('quantity', -1);
  await partial.runFormulas();
  await partial.sync();
  await partial.submit();
  const last = (await si.getReturnDoc()) as Invoice;
  last.date = DATE;
  await last.runFormulas();
  await last.sync();
  await last.submit();
  t.deepEqual(
    last
      .items!.filter((r) => r.quantity)
      .map(
        (r) => `${r.quantity} x ${r.rate!.round(2)} = ${r.amount!.round(2)}`
      ),
    ['-1 x 12.40 = -12.40'],
    'the completing note: rate x quantity'
  );
  const refs = [si.name!, partial.name!, last.name!];
  eq(t, await balance('Debtors', refs, 'Xi'), 0, 'receivable exactly 0');
  eq(t, await balance('Sales', refs), 0, 'income exactly 0');
  eq(t, await balance('Tax A', refs), 0, 'tax exactly 0');
  await noNegatives(t, refs, 'two rates');
});

test('sales: credit note against a partly paid invoice, then refund', async (t) => {
  const si = await invoice(ModelNameEnum.SalesInvoice, 'Gamma', [
    { rate: 100, quantity: 2, tax: 'GST 10' },
  ]);
  const pay = (await si.getPayment()) as Payment;
  pay.date = DATE;
  await pay.set('paymentAccount', 'Cash');
  await pay.set('amount', fyo.pesa(100));
  await (pay.for as Doc[])[0].set('amount', fyo.pesa(100));
  await pay.sync();
  await pay.submit();
  eq(
    t,
    (await fyo.getValue(si.schemaName, si.name!, 'outstandingAmount')) as Money,
    120,
    'invoice outstanding after payment'
  );

  const cn = await returnOf(si);
  const refs = [si.name!, pay.name!, cn.name!];
  eq(
    t,
    await balance('Debtors', refs, 'Gamma'),
    -100,
    'receivable 220 − 100 − 220: we owe 100'
  );
  eq(t, await balance('Sales', refs), 0, 'income');
  eq(t, await balance('Tax A', refs), 0, 'tax');
  eq(
    t,
    await outstanding(si.schemaName, si.name!),
    0,
    'credit note applied: invoice outstanding 0'
  );
  eq(
    t,
    await outstanding(cn.schemaName, cn.name!),
    -100,
    'credit note owes the 100 paid'
  );
  eq(
    t,
    await outstanding(ModelNameEnum.Party, 'Gamma'),
    -100,
    'party outstanding = receivable −100'
  );

  // Refund the 100 against the credit note.
  const refund = (await cn.getPayment()) as Payment;
  t.ok(refund, 'credit note offers a refund payment');
  eq(t, refund.amount!, 100, 'refund offered for 100');
  refund.date = DATE;
  await refund.set('account', 'Cash');
  await refund.sync();
  await refund.submit();
  t.deepEqual(
    await ledgerOf(refund),
    ['Cash Dr 0.00 Cr 100.00', 'Debtors Dr 100.00 Cr 0.00'],
    'refund debits the receivable, credits cash'
  );
  refs.push(refund.name!);
  eq(
    t,
    await balance('Debtors', refs, 'Gamma'),
    0,
    'receivable 0 after refund'
  );
  eq(t, await balance('Cash', refs), 0, 'cash: 100 in, 100 out');
  await noNegatives(t, refs, 'partly paid');
  eq(
    t,
    await outstanding(cn.schemaName, cn.name!),
    0,
    'credit note outstanding −100 + 100 refunded'
  );
  eq(
    t,
    await outstanding(si.schemaName, si.name!),
    0,
    'invoice outstanding 120 − 120 applied'
  );
  eq(
    t,
    await outstanding(ModelNameEnum.Party, 'Gamma'),
    0,
    'party outstanding = receivable 0'
  );

  await refund.cancel();
  eq(
    t,
    await outstanding(cn.schemaName, cn.name!),
    -100,
    'refund cancelled: credit note owes 100 again'
  );
  eq(
    t,
    await outstanding(ModelNameEnum.Party, 'Gamma'),
    -100,
    'party outstanding = receivable −100'
  );
  eq(
    t,
    await balance('Debtors', refs, 'Gamma'),
    -100,
    'receivable back to −100'
  );
  await noNegatives(t, refs, 'refund cancelled');

  await cn.cancel();
  eq(
    t,
    await outstanding(si.schemaName, si.name!),
    120,
    'credit note cancelled: invoice outstanding back to 120'
  );
  eq(
    t,
    await outstanding(ModelNameEnum.Party, 'Gamma'),
    120,
    'party outstanding = receivable 120'
  );
  eq(t, await balance('Debtors', refs, 'Gamma'), 120, 'receivable 220 − 100');
  await noNegatives(t, refs, 'credit note cancelled');
});

test('sales: credit note on an unpaid invoice settles it; on a paid one it is refunded', async (t) => {
  const si = await invoice(ModelNameEnum.SalesInvoice, 'Theta', [
    { rate: 100, quantity: 1, tax: 'GST 10' },
  ]);
  const cn = await returnOf(si);
  eq(
    t,
    await outstanding(si.schemaName, si.name!),
    0,
    'unpaid invoice: outstanding 0'
  );
  eq(
    t,
    await outstanding(cn.schemaName, cn.name!),
    0,
    'nothing owed on the credit note'
  );
  t.equal(await cn.getPayment(), null, 'no refund offered');
  eq(
    t,
    await outstanding(ModelNameEnum.Party, 'Theta'),
    0,
    'party outstanding 0'
  );

  const paid = await invoice(ModelNameEnum.SalesInvoice, 'Iota', [
    { rate: 100, quantity: 1, tax: 'GST 10' },
  ]);
  const pay = (await paid.getPayment()) as Payment;
  pay.date = DATE;
  await pay.set('paymentAccount', 'Cash');
  await pay.sync();
  await pay.submit();
  const cn2 = await returnOf(paid);
  eq(
    t,
    await outstanding(cn2.schemaName, cn2.name!),
    -110,
    'paid invoice: credit note owes 110'
  );
  const refund = (await cn2.getPayment()) as Payment;
  refund.date = DATE;
  await refund.set('account', 'Cash');
  eq(t, refund.amount!, 110, 'refund offered for 110');
  await refund.sync();
  await refund.submit();
  const refs = [paid.name!, pay.name!, cn2.name!, refund.name!];
  eq(t, await outstanding(cn2.schemaName, cn2.name!), 0, 'refunded');
  eq(t, await balance('Debtors', refs, 'Iota'), 0, 'receivable 0');
  eq(t, await balance('Cash', refs), 0, 'cash 0');
  eq(
    t,
    await outstanding(ModelNameEnum.Party, 'Iota'),
    0,
    'party outstanding 0'
  );
  await noNegatives(t, refs, 'paid + refund');
});

test('purchase: invoice + full debit note nets to 0; partial nets proportionally', async (t) => {
  const pi = await invoice(ModelNameEnum.PurchaseInvoice, 'Delta', [
    { rate: 100, quantity: 2, tax: 'GST 10' },
  ]);
  const expense = pi.items![0].account as string;
  const dn = await returnOf(pi);
  t.deepEqual(
    await ledgerOf(dn),
    [
      `${expense} Dr 0.00 Cr 200.00`,
      'Creditors Dr 220.00 Cr 0.00',
      'Tax A Dr 0.00 Cr 20.00',
    ].sort(),
    'debit note posts magnitudes in the reversed direction'
  );
  let refs = [pi.name!, dn.name!];
  eq(t, await balance('Creditors', refs, 'Delta'), 0, 'payable');
  eq(t, await balance(expense, refs), 0, 'expense');
  eq(t, await balance('Tax A', refs), 0, 'tax');
  await noNegatives(t, refs, 'purchase full');

  const pi2 = await invoice(ModelNameEnum.PurchaseInvoice, 'Delta', [
    { rate: 100, quantity: 3, tax: 'GST 10' },
  ]);
  const dn2 = await returnOf(pi2, { Widget: 1 });
  refs = [pi2.name!, dn2.name!];
  eq(
    t,
    await balance('Creditors', refs, 'Delta'),
    -220,
    'payable 330 − 110 (credit balance)'
  );
  eq(t, await balance(expense, refs), 200, 'expense 300 − 100');
  eq(t, await balance('Tax A', refs), 20, 'tax 30 − 10');
  await noNegatives(t, refs, 'purchase partial');
});

test('discounted return posts its discount as a discount, not Round Off', async (t) => {
  const si = await invoice(
    ModelNameEnum.SalesInvoice,
    'Epsilon',
    [{ rate: 100, quantity: 2, tax: 'GST 10', itemDiscountPercent: 10 }],
    { setDiscountAmount: true, discountAmount: fyo.pesa(5) }
  );
  const disc = si.getTotalDiscount();
  t.ok(disc.isPositive(), `invoice discount ${disc.round(2)}`);
  const cn = await returnOf(si);
  const cnLedger = await ledgerOf(cn);
  t.ok(
    cnLedger.some((l) => l.startsWith('Discounts Dr 0.00 Cr ')),
    `credit note credits Discounts: ${cnLedger.join('; ')}`
  );
  const refs = [si.name!, cn.name!];
  eq(t, await balance('Debtors', refs, 'Epsilon'), 0, 'receivable');
  eq(t, await balance('Sales', refs), 0, 'income');
  eq(t, await balance('Tax A', refs), 0, 'tax');
  eq(t, await balance('Discounts', refs), 0, 'discount');
  await noNegatives(t, refs, 'discounted');

  const pi = await invoice(
    ModelNameEnum.PurchaseInvoice,
    'Epsilon',
    [{ rate: 100, quantity: 2, tax: 'GST 10', itemDiscountPercent: 10 }],
    { setDiscountAmount: true, discountAmount: fyo.pesa(5) }
  );
  const dn = await returnOf(pi);
  const prefs = [pi.name!, dn.name!];
  eq(t, await balance('Creditors', prefs, 'Epsilon'), 0, 'purchase: payable');
  eq(t, await balance('Discounts', prefs), 0, 'purchase: discount');
  await noNegatives(t, prefs, 'purchase discounted');
});

test('cancelled return: books back to the invoice alone', async (t) => {
  const si = await invoice(ModelNameEnum.SalesInvoice, 'Zeta', [
    { rate: 100, quantity: 2, tax: 'GST 10' },
  ]);
  const cn = await returnOf(si);
  await cn.cancel();
  t.equal(
    await fyo.getValue(cn.schemaName, cn.name!, 'cancelled'),
    true,
    'cancelled'
  );
  const refs = [si.name!, cn.name!];
  eq(t, await balance('Debtors', refs, 'Zeta'), 220, 'receivable = invoice');
  eq(t, await balance('Sales', refs), -200, 'income = invoice');
  eq(t, await balance('Tax A', refs), -20, 'tax = invoice');
  eq(
    t,
    await balance('Debtors', [cn.name!]),
    0,
    'credit note and its reversal net to 0'
  );
  await noNegatives(t, refs, 'cancelled');
});

test('return with a negative tax rate: no negative amounts', async (t) => {
  const si = await invoice(ModelNameEnum.SalesInvoice, 'Eta', [
    { rate: 100, quantity: 2, tax: 'Rebate -5' },
  ]);
  eq(t, si.grandTotal!, 190, 'invoice 200 − 10');
  const cn = await returnOf(si);
  t.deepEqual(
    await ledgerOf(cn),
    [
      'Debtors Dr 0.00 Cr 190.00',
      'Sales Dr 200.00 Cr 0.00',
      'Tax A Dr 0.00 Cr 10.00',
    ],
    'the rebate row moves to the other side as a magnitude'
  );
  const refs = [si.name!, cn.name!];
  eq(t, await balance('Debtors', refs, 'Eta'), 0, 'receivable');
  eq(t, await balance('Tax A', refs), 0, 'tax');
  await noNegatives(t, [cn.name!], 'negative rate');
});

test('a return that redeems loyalty points is refused (not supported yet)', async (t) => {
  const si = await invoice(ModelNameEnum.SalesInvoice, 'Acme', [
    { rate: 100, quantity: 1 },
  ]);
  const ret = (await si.getReturnDoc()) as Invoice;
  ret.date = DATE;
  await ret.runFormulas();
  await ret.sync();
  ret.redeemLoyaltyPoints = true;
  const before = (await rows()).length;
  let error: unknown = null;
  try {
    await ret.submit();
  } catch (e) {
    error = e;
  }
  t.ok(
    /loyalty points are not supported/.test(String((error as Error)?.message)),
    'refused'
  );
  t.equal((await rows()).length, before, 'nothing posted');
});

test("stock: receipt, shipment and their returns; the receipt's return is what its lot has left", async (t) => {
  const inv = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  t.ok(
    inv.stockInHand && inv.stockReceivedButNotBilled && inv.costOfGoodsSold,
    'inventory accounts set'
  );
  await fyo.doc.getNewDoc(ModelNameEnum.Location, { name: 'Store' }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Pen',
      rate: fyo.pesa(50),
      unit: 'Unit',
      for: 'Both',
      trackItem: true,
    })
    .sync();

  const transfer = async (
    schemaName: string,
    quantity: number,
    day: string
  ) => {
    const doc = fyo.doc.getNewDoc(schemaName, {
      party: 'Acme',
      date: parseCalendarDate(day),
      items: [{ item: 'Pen', location: 'Store', quantity, rate: fyo.pesa(50) }],
    }) as Doc & { getReturnDoc(): Promise<Doc> };
    await doc.sync();
    await doc.submit();
    return doc;
  };

  const prec = await transfer(ModelNameEnum.PurchaseReceipt, 4, '2026-06-15');
  const shpm = await transfer(ModelNameEnum.Shipment, 2, '2026-06-16');
  const shpmReturn = await shpm.getReturnDoc();
  shpmReturn.date = parseCalendarDate('2026-06-17');
  await shpmReturn.sync();
  await shpmReturn.submit();
  // core2 r10 item 1: a purchase return comes out of its receipt's lot. The
  // shipment took 2 of the receipt's 4, and the 2 the customer sent back are
  // the shipment return's layer, so the receipt has 2 left to return.
  const returnOfPrec = async (quantity: number) => {
    const ret = await prec.getReturnDoc();
    ret.date = parseCalendarDate('2026-06-18');
    await (ret.items as Doc[])[0].set('quantity', -quantity);
    await ret.sync();
    await ret.submit();
    return ret;
  };
  let refused = '';
  try {
    await returnOfPrec(4);
  } catch (e) {
    refused = String((e as Error).message);
  }
  t.ok(
    /PREC-\d+ has 2 of Pen left to return \(4 returned\).* 2 that customers returned are in stock, but units a customer returned can't yet be sent back against the original receipt\./.test(
      refused
    ),
    `all 4 refused: ${refused}`
  );
  const precReturn = await returnOfPrec(2);

  t.deepEqual(
    await ledgerOf(shpmReturn),
    [
      `${inv.costOfGoodsSold as string} Dr 0.00 Cr 100.00`,
      `${inv.stockInHand as string} Dr 100.00 Cr 0.00`,
    ].sort(),
    'shipment return: stock back in, cost of goods sold reversed'
  );
  t.deepEqual(
    await ledgerOf(precReturn),
    [
      `${inv.stockInHand as string} Dr 0.00 Cr 100.00`,
      `${inv.stockReceivedButNotBilled as string} Dr 100.00 Cr 0.00`,
    ].sort(),
    'purchase receipt return: stock out, received-not-billed reversed'
  );
  const refs = [prec.name!, shpm.name!, shpmReturn.name!, precReturn.name!];
  // What's left: the 2 the customer sent back, in stock and not yet billed.
  for (const [account, left] of [
    [inv.stockInHand, 100],
    [inv.costOfGoodsSold, 0],
    [inv.stockReceivedButNotBilled, -100],
  ] as [string, number][]) {
    eq(t, await balance(account, refs), left, account);
  }
  await noNegatives(t, refs, 'stock');
});

test('cleanup', async () => {
  await fyo.close();
});
