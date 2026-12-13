/**
 * Spike 03 / WP1.3: inherited invoice bugs (team/core-dev/notes.md).
 *
 * - Finding 2: getReturnDoc doubled the quantity of an item on two lines.
 * - Finding 3: an invoice with the discount after tax had no tax rows.
 * - Finding 6: an invoice percent discount on top of an item percent discount
 *   was taken on the item's discount, not its discounted total.
 *
 * USD company (2 decimals). Each invoice is checked on its stored totals and
 * on its ledger: balanced, no Round Off, and a full credit note nets to 0.
 */
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { Invoice } from '../Invoice/Invoice';

const DATE = parseCalendarDate('2026-06-15');
const fyo = getTestFyo();

type Line = {
  item?: string;
  rate: number;
  quantity: number;
  tax?: string;
  itemDiscountPercent?: number;
};

async function invoice(
  schemaName: ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice,
  lines: Line[],
  extra: Record<string, unknown> = {}
): Promise<Invoice> {
  const isSales = schemaName === ModelNameEnum.SalesInvoice;
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'Acme',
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

async function submitReturn(ret: Invoice) {
  ret.date = DATE;
  await ret.runFormulas();
  await ret.sync();
  await ret.submit();
  return ret;
}

async function ledger(refs: string[]) {
  return (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit', 'referenceName', 'reverted'],
    filters: { referenceName: ['in', refs], reverted: false },
  })) as { account: string; debit: string; credit: string }[];
}

async function balance(account: string, refs: string[]) {
  return (await ledger(refs))
    .filter((r) => r.account === account)
    .reduce((a, r) => a.add(r.debit).sub(r.credit), fyo.pesa(0));
}

function eq(t: Test, actual: Money, expected: number, msg: string) {
  t.equal(actual.round(2), fyo.pesa(expected).round(2), msg);
}

async function noRoundOff(t: Test, refs: string[], label: string) {
  const rows = (await ledger(refs)).filter((r) => r.account === 'Round Off');
  t.equal(rows.length, 0, `${label}: no Round Off entry`);
}

test('setup', async () => {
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
      name: 'GST 10',
      details: [{ account: 'Tax A', rate: 10 }],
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
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Acme', role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
});

test('finding 2: an item on two lines is returned once per line', async (t) => {
  const si = await invoice(ModelNameEnum.SalesInvoice, [
    { item: 'Widget', rate: 100, quantity: 2, tax: 'GST 10' },
    { item: 'Gadget', rate: 50, quantity: 1, tax: 'GST 10' },
    { item: 'Widget', rate: 100, quantity: 3, tax: 'GST 10' },
  ]);
  const ret = (withReturnReason(await si.getReturnDoc()))!;
  t.deepEqual(
    ret.items!.map((i) => `${i.item!} ${i.quantity!}`),
    ['Widget -2', 'Gadget -1', 'Widget -3'],
    'each line returns its own quantity (upstream: Widget -5 on both lines)'
  );
  await submitReturn(ret);
  const refs = [si.name!, ret.name!];
  eq(t, await balance('Debtors', refs), 0, 'receivable nets to 0');
  eq(t, await balance('Sales', refs), 0, 'income nets to 0');
  eq(t, await balance('Tax A', refs), 0, 'tax nets to 0');
  t.equal(
    await fyo.getValue(ModelNameEnum.SalesInvoice, si.name!, 'isFullyReturned'),
    true,
    'invoice fully returned'
  );
});

test('finding 2: a partial return, then the rest; same item at two prices', async (t) => {
  const si = await invoice(ModelNameEnum.SalesInvoice, [
    { item: 'Widget', rate: 100, quantity: 2 },
    { item: 'Widget', rate: 80, quantity: 3 },
  ]);

  // Return the 80-priced line in full first.
  const first = (withReturnReason(await si.getReturnDoc()))!;
  await first.items![0].set('quantity', 0);
  await submitReturn(first);
  t.deepEqual(
    first
      .items!.filter((i) => i.quantity)
      .map((i) => `${i.quantity!} @ ${i.rate!.float}`),
    ['-3 @ 80'],
    'first return: 3 @ 80'
  );

  const second = (withReturnReason(await si.getReturnDoc()))!;
  t.deepEqual(
    second.items!.map((i) => `${i.quantity!} @ ${i.rate!.float}`),
    ['-2 @ 100'],
    'what is left: 2 @ 100 (matched by item and rate)'
  );
  await submitReturn(second);
  const refs = [si.name!, first.name!, second.name!];
  eq(t, await balance('Debtors', refs), 0, 'receivable nets to 0');
  eq(t, await balance('Sales', refs), 0, 'income nets to 0');
});

test('finding 3: discount after tax: tax on the discounted price (#122)', async (t) => {
  for (const schemaName of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ] as const) {
    const label =
      schemaName === ModelNameEnum.SalesInvoice ? 'sales' : 'purchase';
    const inv = await invoice(
      schemaName,
      [{ rate: 100, quantity: 2, tax: 'GST 10', itemDiscountPercent: 10 }],
      { discountAfterTax: true }
    );

    t.equal(inv.taxes!.length, 1, `${label}: one tax row (upstream: none)`);
    // #122: the 20.00 the line's discount takes off 220.00 carries 2.00 of
    // tax: tax 10% of 180.00, the customer still pays 198.00.
    eq(
      t,
      inv.taxes![0].amount!,
      18,
      `${label}: tax 10% of 180.00 (was 20.00 on the undiscounted 200.00)`
    );
    eq(t, inv.netTotal!, 200, `${label}: net 200.00`);
    // The 10% discount is taken off the tax-inclusive 220.00.
    eq(t, inv.getTotalDiscount(), 22, `${label}: discount 10% of 220.00`);
    eq(t, inv.grandTotal!, 198, `${label}: grand = 200 + 18 - (22 - 2)`);

    const ret = await submitReturn((withReturnReason(await inv.getReturnDoc()))!);
    eq(t, ret.grandTotal!, -198, `${label}: credit/debit note grand total`);
    const refs = [inv.name!, ret.name!];
    const party =
      schemaName === ModelNameEnum.SalesInvoice ? 'Debtors' : 'Creditors';
    for (const account of [party, 'Tax A', 'Discounts']) {
      eq(t, await balance(account, refs), 0, `${label}: ${account} nets to 0`);
    }
    await noRoundOff(t, refs, label);
  }
});

test('finding 6: invoice % discount is taken on the discounted total', async (t) => {
  const si = await invoice(
    ModelNameEnum.SalesInvoice,
    [{ rate: 100, quantity: 2, tax: 'GST 10', itemDiscountPercent: 10 }],
    { discountPercent: 10 }
  );
  eq(
    t,
    si.items![0].itemDiscountedTotal!,
    180,
    'item discounted total 180.00 (upstream: 20.00)'
  );
  eq(t, si.getItemDiscountAmount(), 20, 'item discount 20.00');
  eq(
    t,
    si.getInvoiceDiscountAmount(),
    18,
    'invoice discount 10% of 180.00 (upstream: 2.00)'
  );
  eq(t, si.getTotalDiscount(), 38, 'total discount 38.00');
  // #122: tax is on the line after both discounts (162.00): the
  // invoice-level discount reduces it too (was 18.00 on 180.00).
  eq(t, si.taxes![0].amount!, 16.2, 'tax 10% of 162.00');
  eq(t, si.grandTotal!, 178.2, 'grand = 200 - 38 + 16.20');

  const refs = [si.name!];
  eq(t, await balance('Debtors', refs), 178.2, 'receivable 178.20');
  eq(t, await balance('Discounts', refs), 38, 'discounts 38.00');
  await noRoundOff(t, refs, 'invoice');

  const ret = await submitReturn((withReturnReason(await si.getReturnDoc()))!);
  eq(
    t,
    ret.getTotalDiscount(),
    -38,
    'credit note discount −38.00 (upstream: −2.00)'
  );
  eq(t, ret.grandTotal!, -178.2, 'credit note grand total −178.20');
  refs.push(ret.name!);
  for (const account of ['Debtors', 'Sales', 'Tax A', 'Discounts']) {
    eq(
      t,
      await balance(account, refs),
      0,
      `with its credit note: ${account} nets to 0`
    );
  }
  await noRoundOff(t, refs, 'credit note');
});

test('cleanup', async () => {
  await fyo.close();
});
