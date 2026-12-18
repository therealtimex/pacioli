/**
 * Issue 225: the core's automatic receipt or shipment (an invoice posted
 * with makeAutoStockTransfer on) moves the goods on the invoice's day, as a
 * shipment drafted from the invoice (draft_shipment_from_invoice) and the
 * till's own do. Upstream, and #224, dated it today.
 *
 * Pacioli's server never posts one: its posting gate refuses an invoice with
 * makeAutoStockTransfer on (agent-tools/postingGate.ts), checked here too.
 * The core's rule is checked with the test gate, which allows every posting.
 *
 * All names and figures are made up (shared rule 9).
 */
import { companyTodaySync } from 'models/companyTimeZone';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { getItem } from 'models/inventory/tests/helpers';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { parseCalendarDate, storedCalendarDate } from 'utils/dates';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type InvoiceType = 'SalesInvoice' | 'PurchaseInvoice';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const SHELF = 'Shelf Q';
const PARTY = 'Ashgrove Traders';
const ITEM = 'Barley sack';

async function posted(
  type: InvoiceType,
  date: string,
  quantity: number,
  on = fyo
) {
  const doc = on.doc.getNewDoc(type, {
    party: PARTY,
    date: parseCalendarDate(date),
    account: type === 'SalesInvoice' ? 'Debtors' : 'Creditors',
  }) as Invoice;
  await doc.append('items', { item: ITEM, rate: 10, quantity });
  await doc.sync();
  return doc;
}

/** The invoice's transfers: each one's day (on this server) and status. */
async function transfersOf(type: InvoiceType, name: string, on = fyo) {
  const rows = (await on.db.getAllRaw(
    type === 'SalesInvoice'
      ? ModelNameEnum.Shipment
      : ModelNameEnum.PurchaseReceipt,
    { fields: ['date', 'submitted'], filters: { backReference: name } }
  )) as Any[];
  return rows.map((r) => [storedCalendarDate(r.date as string), !!r.submitted]);
}

test('setup: stock, a shelf for automatic transfers, a party and an item', async (t) => {
  await fyo.singles.AccountingSettings?.setAndSync({ enableInventory: true });
  await fyo.doc.getNewDoc(ModelNameEnum.Location, { name: SHELF }).sync();
  await fyo.singles.Defaults?.setAndSync({
    shipmentLocation: SHELF,
    purchaseReceiptLocation: SHELF,
  });
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: PARTY, role: 'Both' })
    .sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Item, getItem(ITEM, 10)).sync();
  t.ok(await fyo.db.exists(ModelNameEnum.Item, ITEM));
});

test("an automatic shipment and receipt move the goods on the invoice's day", async (t) => {
  const today = companyTodaySync(fyo);
  t.notOk(
    ['2026-03-01', '2026-03-02', '2026-03-03'].includes(today),
    `today (${today}) is not an invoice's day`
  );

  // The goods, by hand: the core's automatic transfer takes only lines
  // whose stock on its day covers them (upstream's rule, a receipt too).
  const receipt = fyo.doc.getNewDoc(ModelNameEnum.PurchaseReceipt, {
    party: PARTY,
    date: parseCalendarDate('2026-03-01'),
  });
  await receipt.append('items', {
    item: ITEM,
    location: SHELF,
    rate: 10,
    quantity: 10,
  });
  await receipt.sync();
  await receipt.submit();

  const sold = await posted('SalesInvoice', '2026-03-02', 4);
  t.equal(sold.makeAutoStockTransfer, true, 'the sale: automatic on');
  await sold.submit();
  t.deepEqual(
    await transfersOf('SalesInvoice', sold.name!),
    [['2026-03-02', true]],
    "its shipment is dated the invoice's day, 2 March, and posted"
  );

  const bought = await posted('PurchaseInvoice', '2026-03-03', 2);
  t.equal(bought.makeAutoStockTransfer, true, 'the purchase: automatic on');
  await bought.submit();
  t.deepEqual(
    await transfersOf('PurchaseInvoice', bought.name!),
    [['2026-03-03', true]],
    "its receipt is dated the invoice's day, 3 March, and posted"
  );

  const ledger = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['date', 'quantity'],
    filters: { item: ITEM },
    orderBy: 'date',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    ledger.map((e) => [
      storedCalendarDate(e.date as string),
      Number(e.quantity),
    ]),
    [
      ['2026-03-01', 10],
      ['2026-03-02', -4],
      ['2026-03-03', 2],
    ],
    "the stock ledger moves the goods on the invoices' days"
  );
});

test("the server's gate refuses an invoice with makeAutoStockTransfer on", async (t) => {
  const server = getTestFyo({ postingGate: approvalsPostingGate });
  try {
    const options = await resolveSetupWizardOptions(server, {
      country: 'United States',
      companyName: 'Ashgrove Server Test (synthetic)',
      bankName: 'Operating checking',
      fiscalYearStart: '2026-01-01',
    } as Any);
    await setupInstance(':memory:', options, server);
    await server.singles.AccountingSettings?.setAndSync({
      enableInventory: true,
    });
    await server.doc.getNewDoc(ModelNameEnum.Location, { name: SHELF }).sync();
    await server.singles.Defaults?.setAndSync({ shipmentLocation: SHELF });
    await server.doc
      .getNewDoc(ModelNameEnum.Party, { name: PARTY, role: 'Both' })
      .sync();
    await server.doc.getNewDoc(ModelNameEnum.Item, getItem(ITEM, 10)).sync();

    const sale = await posted('SalesInvoice', '2026-03-02', 1, server);
    t.equal(
      sale.makeAutoStockTransfer,
      true,
      'automatic on, as the core sets it'
    );
    const refusal = await sale.submit().then(
      () => null,
      (e) => e as Any
    );
    t.equal(refusal?.code, 'POSTING_REFUSED', 'refused by the server gate');
    t.ok(
      String(refusal?.message).includes('makeAutoStockTransfer on'),
      'naming makeAutoStockTransfer'
    );
    t.deepEqual(
      await transfersOf('SalesInvoice', sale.name!, server),
      [],
      'no shipment'
    );
    t.equal(
      (await server.db.get(ModelNameEnum.SalesInvoice, sale.name!, 'submitted'))
        .submitted,
      false,
      'the invoice did not post'
    );
  } finally {
    await server.close();
  }
});

closeTestFyo(fyo, __filename);
