/**
 * Pacioli (lead core2-task r9 item 4): goods received not yet invoiced
 * (Vietnam 3389) by receipt at a date, and the receipts whose invoice was at
 * another price (models/inventory/receivedNotBilled.ts). Read-only.
 *
 * - R1: 10 at 100,000 received 3 March, invoiced from it at 110,000 on 20
 *   March: open −100,000 (the variance), a price difference listed.
 * - R2: 5 at 50,000 received 5 March, not invoiced: open 250,000.
 * - I3 → R3: invoiced first at 20,000 (4), received from it 12 March: open
 *   0, not listed.
 * - I4: a purchase invoice for the item with no receipt: unattributed.
 * - R5 (another item): 2 at 30,000, half returned: open 30,000.
 * - At 10 March, R1 is open 1,000,000 with no invoice yet, and R3 (12
 *   March) is listed at −80,000: I3 billed it on 4 March.
 *
 * The receipts' open amounts plus the unattributed equal 3389's balance.
 * All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { receivedNotBilled } from 'models/inventory/receivedNotBilled';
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

test('the documents', async (t) => {
  const r1 = await receipt('2026-03-03', 10, 100000);
  const r2 = await receipt('2026-03-05', 5, 50000);
  const i3 = await invoice('2026-03-04', 4, 20000);
  const fromI3 = await draftStockTransferFromInvoice(fyo, {
    invoiceType: 'PurchaseInvoice',
    invoice: i3.name!,
    date: '2026-03-12',
    location: 'Kho Ba',
  });
  const r3 = (await fyo.doc.getDoc('PurchaseReceipt', fromI3.name)) as Doc;
  await r3.submit();
  const fromR1 = await draftInvoiceFromStockTransfer(fyo, {
    transferType: 'PurchaseReceipt',
    transfer: r1.name!,
    date: '2026-03-20',
  });
  const i1 = (await fyo.doc.getDoc('PurchaseInvoice', fromR1.name)) as Doc;
  await (i1.items as Doc[])[0].set('rate', fyo.pesa(110000));
  await i1.sync();
  await i1.submit();
  const i4 = await invoice('2026-03-21', 1, 70000);
  // R5 is the only receipt of its item: a return goes out at the stock's
  // cost by the valuation method (FIFO), which is then R5's rate.
  const r5 = (await receipt(
    '2026-03-22',
    2,
    30000,
    'Hàng Năm'
  )) as StockTransfer;
  const ret = (await r5.getReturnDoc()) as StockTransfer;
  // Dated in March (a return is dated now).
  await ret.set('date', day('2026-03-25'));
  await (ret.items as Doc[])[0].set('quantity', -1);
  await ret.sync();
  await ret.submit();
  Object.assign(names, {
    r1: r1.name!,
    r2: r2.name!,
    r3: r3.name!,
    i1: i1.name!,
    i3: i3.name!,
    i4: i4.name!,
    r5: r5.name!,
  });
  t.pass(JSON.stringify(names));
});

test('at the month end: open by receipt, the price difference, the unattributed; it ties', async (t) => {
  const r = await receivedNotBilled(fyo, '2026-03-31');
  t.deepEqual(
    r.receipts.map((x) => [
      x.receipt,
      x.invoices,
      amount(x.received),
      amount(x.billed),
      amount(x.open),
    ]),
    [
      [names.r1, [names.i1], 1000000, 1100000, -100000],
      [names.r2, [], 250000, 0, 250000],
      [names.r5, [], 30000, 0, 30000],
    ],
    'R1 −100,000 (invoiced at 110,000), R2 250,000, R5 30,000 (half returned); R3 not listed'
  );
  t.deepEqual(
    r.receipts[0].priceDifferences.map((d) => [
      d.item,
      amount(d.receiptRate),
      amount(d.invoiceRate),
      d.invoice,
      d.quantity,
      amount(d.difference),
    ]),
    [['Hàng Ba', 100000, 110000, names.i1, 10, 100000]],
    "R1's price difference"
  );
  t.deepEqual(
    r.unattributed.map((u) => [
      u.referenceType,
      u.referenceName,
      amount(u.amount),
    ]),
    [['PurchaseInvoice', names.i4, -70000]],
    'I4 (no receipt) is unattributed'
  );
  t.deepEqual(
    [amount(r.balance), r.ties],
    [-100000 + 250000 + 30000 - 70000, true],
    'the balance is their sum'
  );
});

test('at 10 March: R1 open in full, nothing invoiced yet', async (t) => {
  const r = await receivedNotBilled(fyo, '2026-03-10');
  t.deepEqual(
    r.receipts.map((x) => [
      x.receipt,
      x.invoices,
      amount(x.open),
      x.priceDifferences.length,
    ]),
    [
      [names.r1, [], 1000000, 0],
      [names.r2, [], 250000, 0],
      [names.r3, [names.i3], -80000, 0],
    ],
    'R1 1,000,000, R2 250,000, and R3 (12 March) −80,000: I3 billed it on 4 March'
  );
  t.deepEqual(
    r.unattributed.map((u) => [u.referenceName, amount(u.amount)]),
    [],
    "I3 is R3's (made from it), even before R3"
  );
  t.ok(r.ties, `ties (${amount(r.balance)})`);
});

test('read-only: nothing changed', async (t) => {
  const before = await fyo.db.count('AccountingLedgerEntry');
  await receivedNotBilled(fyo, '2026-03-31');
  t.equal(await fyo.db.count('AccountingLedgerEntry'), before, 'no entry');
});

test('cleanup', async () => {
  await fyo.close();
});
