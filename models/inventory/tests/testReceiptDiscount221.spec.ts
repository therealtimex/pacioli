/**
 * Issue 221: a Vietnamese purchase invoice's discount on goods received not
 * yet invoiced (models/inventory/receiptDiscount.ts): each line to 3389 at
 * its price before the discount and as posted. A receipt of 10 at 100,000,
 * the invoice made from it. All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { receiptLineDiscounts } from 'models/inventory/receiptDiscount';
import {
  draftInvoiceFromStockTransfer,
  draftStockTransferFromInvoice,
} from 'models/inventory/stockLinks';
import { StockTransfer } from 'models/inventory/StockTransfer';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

const fyo: Fyo = getTestFyo();
const day = (d: string) => new Date(`${d}T00:00:00`);
const names: Record<string, string> = {};

async function receipt(
  date: string,
  quantity: number,
  rate: number,
  item = 'Hàng Ba'
) {
  const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'NCC Ba Ba',
    date: day(date),
  });
  await pr.append('items', {
    item,
    location: 'Kho Ba',
    quantity,
    rate,
  });
  await pr.sync();
  await pr.submit();
  return pr;
}

async function invoice(date: string, quantity: number, rate: number) {
  const pi = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'NCC Ba Ba',
    date: day(date),
  });
  await pi.append('items', { item: 'Hàng Ba', quantity, rate });
  await pi.sync();
  await pi.submit();
  return pi;
}

const amount = (m: { float: number }) => m.float;

test('setup: a Vietnam company with 3389', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Ba Ba',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Hàng Ba',
      rate: 100000,
      for: 'Both',
      trackItem: true,
      incomeAccount: (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { accountNumber: '5111' },
        })) as { name: string }[]
      )[0].name,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Hàng Năm',
      rate: 30000,
      for: 'Both',
      trackItem: true,
      incomeAccount: (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { accountNumber: '5111' },
        })) as { name: string }[]
      )[0].name,
    })
    .sync();
  await fyo.doc.getNewDoc('Location', { name: 'Kho Ba' }).sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'NCC Ba Ba',
      role: 'Supplier',
      defaultAccount: (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { accountNumber: '331' },
        })) as { name: string }[]
      )[0].name,
    })
    .sync();
  const account = fyo.singles.InventorySettings?.stockReceivedButNotBilled;
  t.equal(
    String(await fyo.getValue('Account', String(account), 'accountNumber')),
    '3389',
    'the account is 3389'
  );
  t.equal(
    String(await fyo.getValue('Item', 'Hàng Ba', 'expenseAccount')),
    String(account),
    "the item's purchase lines go to 3389"
  );
});

const fromReceipt = async (line: DocValueMap, whole: DocValueMap = {}) => {
  const r = await receipt('2026-04-03', 10, 100000);
  const d = await draftInvoiceFromStockTransfer(fyo, {
    transferType: 'PurchaseReceipt',
    transfer: r.name!,
    date: '2026-04-10',
  });
  const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
  await i.setMultiple(whole);
  await (i.items as Doc[])[0].setMultiple(line);
  await i.sync();
  await i.submit();
  return i;
};
const read = async (i: Invoice) =>
  (await receiptLineDiscounts(i)).map((x) => [
    x.item,
    x.quantity,
    amount(x.beforeDiscount),
    amount(x.posted),
    amount(x.discount),
  ]);

test('issue 221: each discount before tax, on a line to 3389', async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: '711' },
      })) as { name: string }[]
    )[0].name,
  });
  t.deepEqual(
    await read(await fromReceipt({ itemDiscountPercent: 10 })),
    [['Hàng Ba', 10, 1000000, 900000, 100000]],
    'line 10 %'
  );
  t.deepEqual(
    await read(
      await fromReceipt({
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(50000),
      })
    ),
    [['Hàng Ba', 10, 1000000, 500000, 500000]],
    'line 50,000 a unit'
  );
  t.deepEqual(
    await read(await fromReceipt({}, { discountPercent: 10 })),
    [['Hàng Ba', 10, 1000000, 900000, 100000]],
    'whole invoice 10 %'
  );
  t.deepEqual(
    await read(
      await fromReceipt({ itemDiscountPercent: 10 }, { discountAfterTax: true })
    ),
    [],
    'after tax: the line posts in full, the discount to its account'
  );
  t.deepEqual(await read(await fromReceipt({})), [], 'no discount');
  t.end();
});

test('issue 221: only lines to 3389, and a debit note negative', async (t) => {
  const svc = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: '6422' },
    })) as { name: string }[]
  )[0]?.name;
  t.ok(svc, `another account: ${svc}`);
  const i = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'NCC Ba Ba',
    date: day('2026-04-12'),
  }) as Invoice;
  await i.append('items', {
    item: 'Hàng Ba',
    quantity: 2,
    rate: 100000,
    itemDiscountPercent: 10,
  });
  await i.append('items', {
    item: 'Hàng Ba',
    quantity: 1,
    rate: 50000,
    itemDiscountPercent: 10,
    account: svc,
  });
  await i.sync();
  t.deepEqual(
    await read(i),
    [['Hàng Ba', 2, 200000, 180000, 20000]],
    'the line to another account is left out'
  );
  const sold = await fromReceipt({ itemDiscountPercent: 10 });
  const note = (await sold.getReturnDoc()) as Invoice;
  await note.set('returnReason', 'hàng lỗi');
  await (note.items as Doc[])[0].set('quantity', -4);
  await note.sync();
  t.deepEqual(
    await read(note),
    [['Hàng Ba', -4, -400000, -360000, -40000]],
    'a debit note: negative'
  );
  t.end();
});

test('issue 221: a receipt made from the invoice takes the net cost; 3389 clears', async (t) => {
  const acc = fyo.singles.InventorySettings!
    .stockReceivedButNotBilled as string;
  const balance = async () =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: { account: acc, reverted: false },
      })) as { debit: string; credit: string }[]
    ).reduce((a, r) => a + Number(r.credit) - Number(r.debit), 0);
  const start = await balance();
  const cases: [string, [number, number, DocValueMap][], DocValueMap][] = [
    ['3 at 100,000 less 10 %', [[3, 100000, { itemDiscountPercent: 10 }]], {}],
    ['7 at 100,000 less 1 %', [[7, 100000, { itemDiscountPercent: 1 }]], {}],
    ['9 at 33,333 less 7 %', [[9, 33333, { itemDiscountPercent: 7 }]], {}],
    ['2.5 at 40,001 less 3 %', [[2.5, 40001, { itemDiscountPercent: 3 }]], {}],
    [
      'two lines, 7 % off the whole invoice',
      [
        [3, 70001, {}],
        [7, 12345, {}],
      ],
      { discountPercent: 7 },
    ],
    ['no discount', [[4, 50000, {}]], {}],
  ];
  for (const [label, lines, whole] of cases) {
    const inv = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'NCC Ba Ba',
      date: day('2026-05-04'),
      ...whole,
    }) as Invoice;
    for (const [quantity, rate, extra] of lines)
      await inv.append('items', { item: 'Hàng Ba', quantity, rate, ...extra });
    await inv.sync();
    await inv.submit();
    const posted = (await receiptLineDiscounts(inv)).map((x) =>
      amount(x.posted)
    );
    const d = await draftStockTransferFromInvoice(fyo, {
      invoiceType: 'PurchaseInvoice',
      invoice: inv.name!,
      date: '2026-05-06',
      location: 'Kho Ba',
    });
    const r = (await fyo.doc.getDoc('PurchaseReceipt', d.name)) as Doc;
    await r.submit();
    const values = (
      (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['value', 'quantity'],
        filters: { referenceName: r.name! },
        orderBy: 'name',
        order: 'asc',
      })) as { value: string }[]
    ).map((x) => Number(x.value));
    if (label === 'no discount')
      t.deepEqual(values, [200000], `${label}: the rate as it was`);
    else
      t.deepEqual(
        values.slice().sort(),
        posted.slice().sort(),
        `${label}: the stock comes in at what the lines posted (${posted})`
      );
    t.equal(await balance(), start, `${label}: 3389 clears`);
  }
  t.end();
});

test('close', async (t) => {
  await fyo.close();
  t.end();
});
