/**
 * Pacioli (#125, lead's decision): a credit or debit note follows the
 * discounting of the invoice it returns, not today's setting. An invoice
 * posted with a 10% line discount while discounting was on, then a credit
 * note made after discounting was switched off: the note copied the line's
 * 10% and the tax on 900, but posted the line at 1,000 and never reversed
 * the invoice's discount (Cr Debtors 1,081 against a 981 sale). Now the
 * note posts the discounted line and reverses the Discounts entry, so the
 * credit equals what was charged. Synthetic US company.
 */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const DATE = parseCalendarDate('2026-03-10');
const fyo = getTestFyo();
const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
type Kind = typeof SI | typeof PI;

async function setDiscounting(on: boolean) {
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', on);
}

/** Net debit (+) or credit (−) per account of one document's live rows. */
async function ledger(name: string): Promise<Record<string, number>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const net = fyo.pesa(r.debit as string).sub(fyo.pesa(r.credit as string));
    out[r.account] = (out[r.account] ?? 0) + net.float;
  }
  for (const k of Object.keys(out)) {
    out[k] = Math.round(out[k] * 100) / 100;
    if (out[k] === 0) delete out[k];
  }
  return out;
}

/** The same, for what `doc` would post now (getPosting), not stored. */
async function postingOf(doc: Invoice): Promise<Record<string, number>> {
  const posting = await doc.getPosting();
  const out: Record<string, number> = {};
  for (const e of posting?.entries ?? []) {
    out[e.account!] = (out[e.account!] ?? 0) + e.debit!.sub(e.credit!).float;
  }
  for (const k of Object.keys(out)) {
    out[k] = Math.round(out[k] * 100) / 100;
    if (out[k] === 0) delete out[k];
  }
  return out;
}

const balanced = (l: Record<string, number>) =>
  Math.round(Object.values(l).reduce((a, b) => a + b, 0) * 100) === 0;

async function invoice(
  schemaName: Kind,
  opts: { tax?: string; quantity?: number; discountAfterTax?: boolean } = {}
) {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'Sample Customer',
    account: schemaName === SI ? 'Debtors' : 'Creditors',
    date: DATE,
    discountAfterTax: !!opts.discountAfterTax,
    items: [
      {
        item: 'Sample Service',
        rate: fyo.pesa(1000),
        quantity: opts.quantity ?? 1,
        tax: opts.tax ?? '',
        itemDiscountPercent: 10,
      },
    ],
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

async function credit(inv: Invoice, quantity?: number) {
  const note = withReturnReason(await inv.getReturnDoc())!;
  if (quantity !== undefined) {
    await note.items![0].set('quantity', -quantity);
  }
  note.date = DATE;
  await note.runFormulas();
  await note.sync();
  await note.submit();
  return note;
}

const outstanding = async (schema: string, name: string) =>
  Number(
    (
      (await fyo.db.getAllRaw(schema, {
        fields: ['outstandingAmount'],
        filters: { name },
      })) as { outstandingAmount: unknown }[]
    )[0].outstandingAmount
  );

test('setup: a US company, 9% tax, discounting on, Discounts account', async () => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
    },
    fyo
  );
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
      name: 'SR',
      details: [{ account: 'Tax A', rate: 9 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Sample Service',
      rate: fyo.pesa(1000),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Sample Customer', role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('discountAccount', 'Discounts');
});

for (const [tax, debtors, taxRow] of [
  ['SR', 981, 81],
  ['', 900, 0],
] as const) {
  test(`#125 row "${
    tax || 'no tax'
  }": a full credit note after discounting is switched off`, async (t) => {
    await setDiscounting(true);
    const sale = await invoice(SI, { tax });
    const income = sale.items![0].account!;
    t.equal(sale.grandTotal!.float, debtors, `the sale: ${debtors}`);
    const saleLedger = await ledger(sale.name!);
    t.equal(saleLedger.Discounts, 100, 'the sale: Dr Discounts 100');

    await setDiscounting(false);
    const note = await credit(sale);
    const l = await ledger(note.name!);
    const expected: Record<string, number> = {
      [income]: 1000,
      Discounts: -100,
      Debtors: -debtors,
    };
    if (taxRow) expected['Tax A'] = taxRow;
    t.deepEqual(l, expected, 'the note reverses the sale as posted');
    t.ok(balanced(l), 'the note balances');
    t.equal(note.grandTotal!.float, -debtors, `note grand −${debtors}`);
    t.equal(await outstanding(SI, sale.name!), 0, 'the sale owes 0');
    t.equal(
      await outstanding(SI, note.name!),
      0,
      'no unallocated credit left on the note'
    );
  });
}

test('#125: a partial note (1 of 2) after switching off takes its share', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR', quantity: 2 });
  const income = sale.items![0].account!;
  t.equal(sale.grandTotal!.float, 1962, 'the sale: 2,000 less 200, +162');
  await setDiscounting(false);
  const note = await credit(sale, 1);
  const l = await ledger(note.name!);
  t.deepEqual(
    l,
    { [income]: 1000, 'Tax A': 81, Discounts: -100, Debtors: -981 },
    'one unit: Dr 1,000, Dr 81, Cr Discounts 100, Cr Debtors 981'
  );
  t.equal(await outstanding(SI, sale.name!), 981, 'the sale owes 981');
});

test('#125: a discount-after-tax invoice, returned after switching off', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR', discountAfterTax: true });
  const income = sale.items![0].account!;
  // 1,000 + 90 tax = 1,090, less 10% = 981. #122: the 109 carries 9 of
  // tax: GST 81 on 900, Dr Discounts 100.
  t.equal(sale.grandTotal!.float, 981, 'the sale: 1,090 less 109 = 981');
  t.equal((await ledger(sale.name!)).Discounts, 100, 'Dr Discounts 100');
  await setDiscounting(false);
  const note = await credit(sale);
  const l = await ledger(note.name!);
  t.deepEqual(
    l,
    { [income]: 1000, 'Tax A': 81, Discounts: -100, Debtors: -981 },
    'the note reverses the discount after tax, as posted'
  );
  t.equal(await outstanding(SI, sale.name!), 0, 'the sale owes 0');
});

test('#125: discounting still on: unchanged', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR' });
  const income = sale.items![0].account!;
  const note = await credit(sale);
  t.deepEqual(
    await ledger(note.name!),
    { [income]: 1000, 'Tax A': 81, Discounts: -100, Debtors: -981 },
    'the note as before'
  );
});

test('#125: a purchase invoice, debit note after switching off', async (t) => {
  await setDiscounting(true);
  const bill = await invoice(PI, { tax: 'SR' });
  const expense = bill.items![0].account!;
  await setDiscounting(false);
  const note = await credit(bill);
  const l = await ledger(note.name!);
  t.deepEqual(
    l,
    { [expense]: -1000, 'Tax A': -81, Discounts: 100, Creditors: 981 },
    'Dr Creditors 981, Dr Discounts 100, Cr 1,000, Cr 81'
  );
  t.equal(await outstanding(PI, bill.name!), 0, 'the bill owes 0');
});

test('#125: an invoice posted with discounting off: its note posts no discount', async (t) => {
  // Posted undiscounted while discounting was off; its note, made with
  // discounting on, follows it: it reverses 1,090 and posts no discount.
  await setDiscounting(false);
  const sale = await invoice(SI, { tax: 'SR' });
  const income = sale.items![0].account!;
  t.equal(sale.grandTotal!.float, 1090, 'the sale: undiscounted 1,090');
  await setDiscounting(true);
  const note = await credit(sale);
  t.deepEqual(
    await ledger(note.name!),
    { [income]: 1000, 'Tax A': 90, Debtors: -1090 },
    'the note reverses 1,090, no discount row'
  );
  t.equal(await outstanding(SI, sale.name!), 0, 'the sale owes 0');
});

test('#125: a stored note cancels whatever the setting says now', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR' });
  await setDiscounting(false);
  const note = await credit(sale);
  fyo.doc.removeFromCache(SI, note.name!);
  const stored = (await fyo.doc.getDoc(SI, note.name!)) as Invoice;
  t.deepEqual(
    await postingOf(stored),
    await ledger(note.name!),
    'loaded fresh, setting off: it posts what it posted'
  );
  await stored.cancel();
  t.deepEqual(await ledger(note.name!), {}, 'the note: reversed, nothing left');
  t.equal(await outstanding(SI, sale.name!), 981, 'the sale owes 981 again');
});

test('#125: a note posted before the fix keeps its amounts and cancels', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR' });
  const income = sale.items![0].account!;
  await setDiscounting(false);
  // Posted as before #125: the setting (off) decides, for the note and for
  // the sale it returns alike. (#167 piece 2, task tb1: a posted sale now loads
  // as it posted, so faking the note alone no longer reproduces the old
  // posting.)
  const model = Invoice.prototype as unknown as {
    loadPostedDiscounting(this: Invoice): Promise<void>;
  };
  const asNow = model.loadPostedDiscounting;
  model.loadPostedDiscounting = async function (this: Invoice) {
    this._postedDiscounting = undefined;
  };
  let note: Invoice;
  try {
    fyo.doc.removeFromCache(SI, sale.name!);
    sale._postedDiscounting = undefined;
    note = withReturnReason(await sale.getReturnDoc())!;
    note.date = DATE;
    // It gave back more than was paid: refused since issue 192.
    note.validateReturnLimit = async () => undefined;
    await note.runFormulas();
    await note.sync();
    await note.submit();
  } finally {
    model.loadPostedDiscounting = asNow;
  }
  t.deepEqual(
    await ledger(note.name!),
    { [income]: 1000, 'Tax A': 81, Debtors: -1081 },
    'the old posting: Cr Debtors 1,081, no discount row'
  );

  fyo.doc.removeFromCache(SI, note.name!);
  await setDiscounting(true);
  const stored = (await fyo.doc.getDoc(SI, note.name!)) as Invoice;
  t.equal(stored.grandTotal!.float, -1081, 'its stored grand total stays');
  t.deepEqual(
    await postingOf(stored),
    await ledger(note.name!),
    'loaded fresh, it posts what it posted (no discount, no Round Off row)'
  );
  await stored.cancel();
  t.deepEqual(await ledger(note.name!), {}, 'it cancels: reversed as posted');
});

test('#133: a re-coded full return keeps its own taxes and leaves original tax outstanding', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR' });
  const note = withReturnReason(await sale.getReturnDoc())!;
  await note.items![0].set('tax', '');
  await note.runFormulas();
  await note.sync();
  t.equal(note.taxes!.length, 0, 'approval input has no tax rows');
  t.equal(
    note.grandTotal!.float,
    -900,
    'the note credits only its own discounted base'
  );
  await note.submit();
  t.equal(
    await outstanding(SI, sale.name!),
    81,
    'original tax remains outstanding without a refusal'
  );
  t.ok(balanced(await ledger(note.name!)), 're-coded posting balances');
  t.end();
});

test('#133: a changed line discount is retained on a full return', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR' });
  const note = withReturnReason(await sale.getReturnDoc())!;
  await note.items![0].set('itemDiscountPercent', 20);
  await note.runFormulas();
  await note.sync();
  t.equal(
    note.items![0].itemDiscountPercent,
    20,
    'entered discount survives save'
  );
  t.equal(note.grandTotal!.float, -872, '800 plus 72 tax is credited');
  await note.submit();
  t.equal(
    await outstanding(SI, sale.name!),
    109,
    'the difference remains outstanding'
  );
  t.end();
});

test('#133: an earlier re-coded return prevents copying its tax into the final note', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR', quantity: 2 });
  const first = withReturnReason(await sale.getReturnDoc())!;
  await first.items![0].set('quantity', -1);
  await first.items![0].set('tax', '');
  await first.runFormulas();
  await first.sync();
  await first.submit();
  const last = await credit(sale);
  t.equal(
    last.grandTotal!.float,
    -981,
    'final unchanged unit takes its own 81 tax'
  );
  t.equal(
    await outstanding(SI, sale.name!),
    81,
    'earlier re-coded unit leaves its 81 tax'
  );
  t.end();
});

for (const kind of [SI, PI] as const) {
  test(`#133: ${kind} duplicate source lines with different taxes do not complete across categories`, async (t) => {
    await setDiscounting(true);
    const sale = await invoice(kind, { tax: 'SR' });
    // Use a separate two-line invoice, keeping the two source allocations
    // distinct even though their item, price and dimensions are identical.
    const two = fyo.doc.getNewDoc(kind, {
      party: sale.party,
      account: sale.account,
      date: DATE,
      items: [
        {
          item: 'Sample Service',
          rate: fyo.pesa(1000),
          quantity: 1,
          tax: 'SR',
        },
        { item: 'Sample Service', rate: fyo.pesa(1000), quantity: 1, tax: '' },
      ],
    }) as Invoice;
    await two.runFormulas();
    await two.sync();
    await two.submit();
    const note = withReturnReason(await two.getReturnDoc())!;
    await note.items![0].set('tax', '');
    await note.runFormulas();
    await note.sync();
    await note.submit();
    t.equal(
      note.grandTotal!.float,
      -2000,
      'both zero-tax lines keep their own terms'
    );
    t.equal(
      await outstanding(kind, two.name!),
      90,
      'source tax stays outstanding'
    );
    t.ok(balanced(await ledger(note.name!)), 'posting balances');
    t.end();
  });
}

test('#133: equivalent percent and per-unit amount discounts compare equally', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR', quantity: 2 });
  const note = withReturnReason(await sale.getReturnDoc())!;
  // Exercise comparison independently: the pre-existing return-item amount
  // validator refuses a positive amount against a negative return amount.
  note.items![0].setItemDiscountAmount = true;
  note.items![0].itemDiscountAmount = fyo.pesa(100);
  t.deepEqual(
    await note.returnTermsDifferences(sale, [[{ line: 0, quantity: 2 }]]),
    [],
    'equivalent per-unit discount is not a changed term'
  );
  t.end();
});

test('#133: after-tax discounted return retains its line discount when recoded', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR', discountAfterTax: true });
  const note = withReturnReason(await sale.getReturnDoc())!;
  await note.items![0].set('tax', '');
  await note.runFormulas();
  await note.sync();
  t.equal(
    note.grandTotal!.float,
    -900,
    '10 percent discount on the tax-free credit'
  );
  t.equal(note.items![0].itemDiscountPercent, 10, 'input discount is retained');
  fyo.doc.removeFromCache(SI, note.name!);
  const fresh = (await fyo.doc.getDoc(SI, note.name!)) as Invoice;
  t.equal(fresh.grandTotal!.float, -900, 'saved and reloaded credit is 900');
  await fresh.submit();
  t.equal(
    await outstanding(SI, sale.name!),
    81,
    'the original discounted GST remains outstanding'
  );
  t.equal(
    (await ledger(fresh.name!)).Discounts,
    -100,
    'posted discount is 100'
  );
  await fresh.cancel();
  t.equal(
    await outstanding(SI, sale.name!),
    981,
    'cancellation restores the original amount owed'
  );
  t.end();
});

test('#133: clearing an after-tax line discount is an edit, not normalization; since issue 192 it is refused', async (t) => {
  await setDiscounting(true);
  const sale = await invoice(SI, { tax: 'SR', discountAfterTax: true });
  const note = withReturnReason(await sale.getReturnDoc())!;
  await note.items![0].set('itemDiscountPercent', 0);
  await note.runFormulas();
  try {
    await note.sync();
    t.fail('not saved');
  } catch (err) {
    t.match(
      (err as Error).message,
      /gives back .*1,090\.00, but .*981\.00 was paid for these goods/,
      'more than was paid: not saved'
    );
  }
  t.equal(
    note.items![0].itemDiscountPercent,
    0,
    'cleared discount remains cleared'
  );
  t.equal(
    note.discountAmount!.float,
    0,
    'no completion discount left in the input'
  );
  t.equal(
    note.grandTotal!.float,
    -1090,
    'the note computes its own undiscounted credit'
  );
  t.end();
});

test('#133: after-tax discount follows a different taxable template', async (t) => {
  await setDiscounting(true);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'Low Tax',
      details: [{ account: 'Tax A', rate: 5 }],
    })
    .sync();
  const sale = await invoice(SI, { tax: 'SR', discountAfterTax: true });
  const note = withReturnReason(await sale.getReturnDoc())!;
  await note.items![0].set('tax', 'Low Tax');
  await note.runFormulas();
  await note.sync();
  t.equal(note.grandTotal!.float, -945, '1050 less 10 percent credits 945');
  t.equal(
    note.taxes![0].amount!.float,
    -45,
    'new template charges 45 on the discounted base'
  );
  await note.submit();
  t.equal(
    await outstanding(SI, sale.name!),
    36,
    'the selected terms leave 36 outstanding'
  );
  t.ok(balanced(await ledger(note.name!)), 'posting balances');
  t.end();
});

for (const kind of [SI, PI] as const) {
  test(`#133: ${kind} after-tax partial and final returns reverse rounding residues exactly`, async (t) => {
    await setDiscounting(true);
    const sale = fyo.doc.getNewDoc(kind, {
      party: 'Sample Customer',
      account: kind === SI ? 'Debtors' : 'Creditors',
      date: DATE,
      discountAfterTax: true,
      items: [
        {
          item: 'Sample Service',
          rate: fyo.pesa('0.05'),
          quantity: 3,
          tax: 'SR',
          itemDiscountPercent: 10,
        },
      ],
    }) as Invoice;
    await sale.runFormulas();
    await sale.sync();
    await sale.submit();
    const first = await credit(sale, 1);
    const last = await credit(sale);
    const sum: Record<string, number> = {};
    for (const doc of [sale, first, last]) {
      for (const [account, amount] of Object.entries(await ledger(doc.name!))) {
        sum[account] = (sum[account] ?? 0) + amount;
      }
    }
    t.ok(
      Object.values(sum).every((amount) => Math.abs(amount) < 0.000001),
      'all accounts net to zero, including rounding residues'
    );
    t.equal(
      await outstanding(kind, sale.name!),
      0,
      'nothing remains outstanding'
    );
    t.equal(
      last.items![0].itemDiscountPercent,
      10,
      'completion preserves entered line percent'
    );
    fyo.doc.removeFromCache(kind, last.name!);
    const fresh = (await fyo.doc.getDoc(kind, last.name!)) as Invoice;
    t.deepEqual(
      await postingOf(fresh),
      await ledger(last.name!),
      'reloaded final note posts the exact stored remainder'
    );
    t.end();
  });
}

test('cleanup', async () => {
  await fyo.close();
});
