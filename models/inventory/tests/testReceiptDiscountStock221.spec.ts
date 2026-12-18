/**
 * Issue 221 (lead: A, as a preview with VN-Q12 open; design agreed with tz1,
 * team/task/vn12/DESIGN-221-stock.md): a Vietnamese purchase invoice made
 * from a receipt, with a discount before tax, clears 3389 at the receipt's
 * price and takes the discount off the goods: Cr 1561 for units of the
 * receipt still in stock (with a value-only stock entry on the lot's last
 * units), Cr 632 for units already gone. The lead's condition 2: the stock
 * value ties to the ledger, and the lot's FIFO units, moving average and
 * later outflows' costs are right after it.
 *
 * Each case has an item of its own. All names and figures are made up
 * (shared rule 9).
 */
import { withReceiptDiscount } from 'agent-tools/approvalReceiptDiscount';
import { invokeAgentTool } from 'agent-tools/invoke';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { stockValueTie } from 'models/inventory/stockReads';
import { lotsByRow } from 'models/inventory/valuation';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

let fyo: Fyo;
const day = (d: string) => new Date(`${d}T00:00:00`);
const ITEMS = [
  'Hàng Một',
  'Hàng Hai',
  'Hàng Ba Lùi',
  'Hàng Bốn',
  'Hàng Năm',
  'Hàng Sáu',
  'Hàng Bảy',
  'Hàng Tám',
  'Hàng Chín',
  'Hàng Mười',
  'Hàng Mười Một',
];
const accountOf = async (number: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: number },
    })) as { name: string }[]
  )[0].name;

async function post(
  schemaName: string,
  head: DocValueMap,
  rows: DocValueMap[]
) {
  const doc = fyo.doc.getNewDoc(schemaName, head);
  for (const r of rows) await doc.append('items', r);
  await doc.sync();
  await doc.submit();
  return doc;
}
const receipt = (item: string, date: string, quantity = 10, rate = 100000) =>
  post('PurchaseReceipt', { party: 'NCC Bảy', date: day(date) }, [
    { item, location: 'Kho Bảy', quantity, rate },
  ]);
const ship = (item: string, date: string, quantity: number) =>
  post('Shipment', { party: 'KH Bảy', date: day(date) }, [
    { item, location: 'Kho Bảy', quantity, rate: 150000 },
  ]);

/** The invoice made from `receiptName`, 10 % off its line before tax. */
async function invoiceOf(
  receiptName: string,
  date: string,
  line: DocValueMap = { itemDiscountPercent: 10 }
) {
  const d = await draftInvoiceFromStockTransfer(fyo, {
    transferType: 'PurchaseReceipt',
    transfer: receiptName,
    date,
  });
  const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
  await (i.items as Doc[])[0].setMultiple(line);
  await i.sync();
  await i.submit();
  return i;
}

/** A document's live ledger rows: account number → debit − credit. */
async function gl(name: string) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: string; credit: string }[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const n = String(await fyo.getValue('Account', r.account, 'accountNumber'));
    out[n] = (out[n] ?? 0) + Number(r.debit) - Number(r.credit);
  }
  return out;
}
/** What 3389 still holds of a receipt (its own rows and its documents'). */
const rnb = async (receiptName: string) => {
  const docs = new Set<string>([receiptName]);
  for (const schemaName of ['PurchaseReceipt', 'PurchaseInvoice']) {
    for (const d of (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'backReference', 'returnAgainst'],
    })) as Record<string, string>[]) {
      if (d.backReference === receiptName || d.returnAgainst === receiptName)
        docs.add(d.name);
    }
  }
  for (const d of (await fyo.db.getAllRaw('PurchaseInvoice', {
    fields: ['name', 'returnAgainst'],
  })) as Record<string, string>[]) {
    if (d.returnAgainst && docs.has(d.returnAgainst)) docs.add(d.name);
  }
  let total = 0;
  for (const name of docs) total += (await gl(name))['3389'] ?? 0;
  return total;
};
const costOf = async (shipment: Doc) => (await gl(shipment.name!))['632'];

async function ties(t: test.Test, label: string) {
  const tie = await stockValueTie(fyo, '2026-12-31');
  t.ok(
    tie.ties,
    `${label}: the stock value (${tie.stockValue.float}) ties to 1561 (${tie.ledger.float})`
  );
}
const setMethod = async (method: 'FIFO' | 'MovingAverage') => {
  const s = await fyo.doc.getDoc('InventorySettings');
  await s.setAndSync('valuationMethod', method);
};

for (const method of ['FIFO', 'MovingAverage'] as const) {
  const fifo = method === 'FIFO';
  test(`${method}: setup, a Vietnamese company with stock and discounting`, async () => {
    fyo = getTestFyo();
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Bảy Bảy',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const income = await accountOf('5111');
    for (const name of ITEMS) {
      await fyo.doc
        .getNewDoc('Item', {
          name,
          rate: 100000,
          for: 'Both',
          trackItem: true,
          incomeAccount: income,
        })
        .sync();
    }
    await fyo.doc.getNewDoc('Location', { name: 'Kho Bảy' }).sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'NCC Bảy',
        role: 'Supplier',
        defaultAccount: await accountOf('331'),
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'KH Bảy',
        role: 'Customer',
        defaultAccount: await accountOf('131'),
      })
      .sync();
    await setMethod(method);
    await fyo.singles.AccountingSettings!.setAndSync({
      enableDiscounting: true,
      discountAccount: await accountOf('711'),
    });
  });

  test(`${method}, issue 221: a stock entry of no quantity keeps the units it names (lotsByRow)`, (t) => {
    const lots = JSON.stringify([
      { source: 'PurchaseReceipt:PR-1', quantity: 6 },
    ]);
    t.deepEqual(
      lotsByRow([
        { quantity: 0, lots },
        { quantity: -2, lots },
      ]),
      [
        [{ source: 'PurchaseReceipt:PR-1', quantity: 6 }],
        [{ source: 'PurchaseReceipt:PR-1', quantity: 2 }],
      ],
      'a value-only entry keeps 6; an outflow of 2 is capped at 2 as before'
    );
    t.end();
  });

  test(`${method}, issue 221, case 1: all 10 still in stock (FIFO)`, async (t) => {
    const item = ITEMS[0];
    const r = await receipt(item, '2026-04-01');
    const i = await invoiceOf(r.name!, '2026-04-10');
    t.deepEqual(
      await gl(i.name!),
      { '3389': 1000000, '331': -900000, '1561': -100000 },
      'the invoice clears 3389 at the receipt price; the discount comes off 1561'
    );
    const entries = (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['quantity', 'value', 'lots'],
      filters: { referenceName: i.name! },
    })) as { quantity: number; value: string; lots: string }[];
    t.deepEqual(
      entries.map((e) => [
        Number(e.quantity),
        Number(e.value),
        JSON.parse(e.lots),
      ]),
      [[0, -100000, [{ source: `PurchaseReceipt:${r.name!}`, quantity: 10 }]]],
      "one stock entry: no quantity, −100,000, on the receipt's 10 units"
    );
    await ties(t, 'after the invoice');
    const ledger = (
      await invokeAgentTool(fyo, 'get_stock_ledger', {
        toDate: '2026-12-31',
        item,
      })
    ).result as { entries: Record<string, unknown>[] };
    t.deepEqual(
      ledger.entries.map((e) => [
        e.quantity,
        e.valueChange,
        e.balanceValue,
        e.referenceType,
        e.what ?? null,
      ]),
      [
        [10, '1000000.00', '1000000.00', 'PurchaseReceipt', null],
        [0, '-100000.00', '900000.00', 'PurchaseInvoice', 'discountInStock'],
      ],
      "get_stock_ledger: the invoice's row of no quantity, −100,000, named"
    );
    t.equal(
      await costOf(await ship(item, '2026-04-20', 4)),
      360000,
      'the next 4 cost 360,000'
    );
    t.equal(
      await costOf(await ship(item, '2026-04-21', 6)),
      540000,
      'the last 6 cost 540,000'
    );
    await ties(t, 'all shipped');
  });

  test(`${method}, issue 221, case 2: 4 shipped before the invoice`, async (t) => {
    const item = ITEMS[1];
    const r = await receipt(item, '2026-04-01');
    t.equal(
      await costOf(await ship(item, '2026-04-05', 4)),
      400000,
      'the 4 cost the receipt price'
    );
    const i = await invoiceOf(r.name!, '2026-04-10');
    t.deepEqual(
      await gl(i.name!),
      { '3389': 1000000, '331': -900000, '1561': -60000, '632': -40000 },
      '6 still here: 60,000 off 1561; 4 gone: 40,000 off 632'
    );
    await ties(t, 'after the invoice');
    t.equal(
      await costOf(await ship(item, '2026-04-20', 6)),
      540000,
      'the 6 left cost 540,000'
    );
    await ties(t, 'all shipped');
  });

  test(`${method}, issue 221, case 3: 4 shipped dated after the invoice but posted before it`, async (t) => {
    const item = ITEMS[2];
    const r = await receipt(item, '2026-04-01');
    const early = await ship(item, '2026-04-15', 4);
    const i = await invoiceOf(r.name!, '2026-04-10');
    t.deepEqual(
      await gl(i.name!),
      { '3389': 1000000, '331': -900000, '1561': -60000, '632': -40000 },
      'as case 2: the 4 are gone when it posts'
    );
    t.equal(await costOf(early), 400000, 'the posted shipment keeps its cost');
    await ties(t, 'after the invoice');
    t.equal(
      await costOf(await ship(item, '2026-04-20', 6)),
      540000,
      'the 6 left cost 540,000 (the 4 took the unlowered head)'
    );
    await ties(t, 'all shipped');
  });

  test(`${method}, issue 221, case 6: a shipment dated before the invoice, posted after it`, async (t) => {
    const item = ITEMS[3];
    const r = await receipt(item, '2026-04-01');
    const i = await invoiceOf(r.name!, '2026-04-10');
    t.deepEqual(
      await gl(i.name!),
      { '3389': 1000000, '331': -900000, '1561': -100000 },
      'all 10 here when it posts'
    );
    t.equal(
      await costOf(await ship(item, '2026-04-05', 4)),
      400000,
      'dated before the lowering: 4 at the receipt price'
    );
    await ties(t, 'the lowering waits for what is missing');
    t.equal(
      await costOf(await ship(item, '2026-04-20', 6)),
      500000,
      'the 6 left carry the whole 100,000: 500,000'
    );
    await ties(t, 'all shipped');
  });

  test(`${method}, issue 221, case 5: two receipts, the discount on the second (FIFO)`, async (t) => {
    const item = ITEMS[4];
    await receipt(item, '2026-05-01');
    const second = await receipt(item, '2026-05-02');
    await invoiceOf(second.name!, '2026-05-10');
    await ties(t, 'after the invoice');
    // FIFO: the first receipt's 10, then the second's (lowered); moving
    // average: 1,900,000 over 20 each time.
    const [first, then] = fifo ? [1000000, 900000] : [950000, 950000];
    t.equal(
      await costOf(await ship(item, '2026-05-20', 10)),
      first,
      `the first 10 cost ${first}`
    );
    t.equal(
      await costOf(await ship(item, '2026-05-21', 10)),
      then,
      `the next 10 cost ${then}`
    );
    await ties(t, 'all shipped');
  });

  test(`${method}, issue 221, case 7: the invoice cancelled`, async (t) => {
    const item = ITEMS[5];
    const r = await receipt(item, '2026-06-01');
    const i = await invoiceOf(r.name!, '2026-06-10');
    await i.cancel();
    t.deepEqual(await gl(i.name!), {}, 'its ledger rows are reverted');
    t.equal(
      await fyo.db.count('StockLedgerEntry', {
        filters: { referenceName: i.name! },
      }),
      0,
      'its stock entry goes with it'
    );
    await ties(t, 'after the cancel');
    t.equal(
      await costOf(await ship(item, '2026-06-20', 10)),
      1000000,
      'the goods are at the receipt price again'
    );
  });

  test(`${method}, issue 221, case 4: receipts at two prices, the discount on the first`, async (t) => {
    const item = ITEMS[6];
    const a = await receipt(item, '2026-07-01');
    await receipt(item, '2026-07-02', 10, 120000);
    const i = await invoiceOf(a.name!, '2026-07-10');
    t.deepEqual(
      await gl(i.name!),
      { '3389': 1000000, '331': -900000, '1561': -100000 },
      'all 10 here: 100,000 off 1561'
    );
    await ties(t, 'after the invoice');
    const cost = fifo ? 900000 : 1050000;
    t.equal(
      await costOf(await ship(item, '2026-07-20', 10)),
      cost,
      `10 shipped cost ${cost} (FIFO: the lowered first lot; moving average: 2,100,000 over 20)`
    );
    await ties(t, 'half shipped');
  });

  test(`${method}, issue 221, case 2 then a customer return of 2 of the 4`, async (t) => {
    const item = ITEMS[7];
    const r = await receipt(item, '2026-08-01');
    const shipped = await ship(item, '2026-08-05', 4);
    await invoiceOf(r.name!, '2026-08-10');
    const back = fyo.doc.getNewDoc('Shipment', {
      party: 'KH Bảy',
      date: day('2026-08-12'),
      returnAgainst: shipped.name,
      items: [{ item, location: 'Kho Bảy', quantity: -2, rate: 150000 }],
    });
    await back.sync();
    await back.submit();
    t.deepEqual(
      await gl(back.name!),
      { '1561': 180000, '632': -180000 },
      "the 2 come back at 90,000 each: 632 already took their 10,000 off (the invoice's 40,000 for the 4 gone)"
    );
    await ties(t, 'after the return');
    // The 6 lowered at 90,000 and the 2 back at 90,000: 8 × 90,000.
    t.equal(
      await costOf(await ship(item, '2026-08-20', 8)),
      720000,
      'the 8 now there cost 720,000'
    );
    await ties(t, 'all shipped');
  });

  test(`${method}, issue 221: a shipment posted after the invoice, then returned`, async (t) => {
    const item = ITEMS[8];
    const r = await receipt(item, '2026-09-01');
    await invoiceOf(r.name!, '2026-09-10');
    const shipped = await ship(item, '2026-09-15', 4);
    t.equal(await costOf(shipped), 360000, 'it takes lowered units: 360,000');
    const back = fyo.doc.getNewDoc('Shipment', {
      party: 'KH Bảy',
      date: day('2026-09-16'),
      returnAgainst: shipped.name,
      items: [{ item, location: 'Kho Bảy', quantity: -2, rate: 150000 }],
    });
    await back.sync();
    await back.submit();
    t.deepEqual(
      await gl(back.name!),
      { '1561': 180000, '632': -180000 },
      'they come back at its cost: nothing more off'
    );
    await ties(t, 'after the return');
  });

  test(`${method}, issue 221: 2 sent back after the invoice, with the debit note`, async (t) => {
    const item = ITEMS[9];
    const r = await receipt(item, '2026-10-01');
    await ship(item, '2026-10-05', 4);
    const i = await invoiceOf(r.name!, '2026-10-10');
    const back = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Bảy',
      date: day('2026-10-12'),
      returnAgainst: r.name,
      items: [{ item, location: 'Kho Bảy', quantity: -2, rate: 100000 }],
    });
    await back.sync();
    await back.submit();
    t.deepEqual(
      await gl(back.name!),
      { '3389': 180000, '1561': -180000 },
      'the 2 go back at what they are worth now, 90,000 each'
    );
    const note = withReturnReason((await i.getReturnDoc()) as Invoice);
    // Its own day, not today's: the ahead leg runs a year later.
    await note.set('date', day('2026-10-12'));
    await (note.items as Doc[])[0].set('quantity', -2);
    await note.sync();
    await note.submit();
    t.deepEqual(
      await gl(note.name!),
      { '3389': -180000, '331': 180000 },
      'the debit note takes back what the invoice cleared for them'
    );
    t.equal(await rnb(r.name!), 0, 'nothing of the receipt is left on 3389');
    await ties(t, 'after the return');
    t.equal(
      await costOf(await ship(item, '2026-10-20', 4)),
      360000,
      'the 4 left cost 360,000'
    );
  });

  test(`${method}, issue 221: what the approval signs and reads`, async (t) => {
    const item = ITEMS[10];
    const r = await receipt(item, '2026-11-01');
    await ship(item, '2026-11-05', 4);
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-11-10',
    });
    const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    await (i.items as Doc[])[0].set('itemDiscountPercent', 10);
    await i.sync();
    const preview: Record<string, number> = {};
    for (const e of (await i.getPosting())!.entries) {
      const n = String(
        await fyo.getValue('Account', e.account!, 'accountNumber')
      );
      preview[n] = (preview[n] ?? 0) + e.debit!.float - e.credit!.float;
    }
    t.deepEqual(
      preview,
      { '3389': 1000000, '331': -900000, '1561': -60000, '632': -40000 },
      'the draft posting (what the approval signs) holds the 1561 and 632 parts'
    );
    const read = async () =>
      (
        await withReceiptDiscount(fyo, {
          schemaName: 'PurchaseInvoice',
          name: i.name!,
        })
      ).receiptDiscount;
    t.deepEqual(
      await read(),
      {
        receipt: r.name,
        posted: false,
        rows: [
          {
            item,
            location: 'Kho Bảy',
            units: 10,
            left: 6,
            discount: '100000.00',
            inStock: '60000.00',
            sold: '40000.00',
          },
        ],
      },
      'beside it, how they were split'
    );
    await i.submit();
    const after = await read();
    t.deepEqual(
      [
        after?.posted,
        after?.rows[0].left,
        after?.rows[0].inStock,
        after?.rows[0].sold,
      ],
      [true, 6, '60000.00', '40000.00'],
      'posted: the split it posted'
    );
    await ship(item, '2026-11-20', 6);
    t.deepEqual(
      (await read())?.rows[0].inStock,
      '60000.00',
      'and it stays so after the goods leave'
    );
    t.deepEqual(
      await withReceiptDiscount(fyo, {
        schemaName: 'PurchaseReceipt',
        name: r.name!,
      }),
      {},
      'nothing beside another document'
    );
  });

  test(`${method}: close`, async () => {
    await fyo.close();
  });
}
