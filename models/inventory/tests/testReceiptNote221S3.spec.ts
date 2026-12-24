/**
 * Issue 221 S3 (team/task/vn12/DESIGN-221-s3.md, the lead's OK and
 * conditions, LEAD-OK-221-s3.md): one rule for a receipt's discount when
 * goods go back. A receipt return takes the receipt's unbilled units first,
 * at its rate, then billed ones at the rate less their discount; a debit
 * note takes back at net what went back at net, and the rest at the
 * receipt's rate, its discount going back to stock (or the cost of goods
 * sold). Each case under FIFO and moving average, against the hand figures:
 * 3389, 1561, 632 and 331 over the case's documents, and the stock value
 * tied to 1561 after every step.
 *
 * Receipt: 10 units at 100,000. The invoice: 10 % off its line before tax.
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import {
  noteBackParts,
  receiptBilling,
  replayRuns,
} from 'models/inventory/receiptBilling';
import { receiptDiscountParts } from 'models/inventory/receiptDiscount';
import type { ReceiptDiscountPart } from 'models/inventory/receiptDiscount';
import { stockValueTie } from 'models/inventory/stockReads';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { asBefore323 } from './noteBefore323';

let fyo: Fyo;
const day = (d: string) => new Date(`${d}T00:00:00`);
const ITEMS = [
  'Hàng A',
  'Hàng C',
  'Hàng R',
  'Hàng S',
  'Hàng F',
  'Hàng N',
  'Hàng N2',
  'Hàng D',
  'Hàng X',
  'Hàng Y',
  'Hàng X2',
  'Hàng Y2',
  'Hàng O',
  'Hàng X3',
  'Hàng Y3',
  'Hàng O2',
  'Hàng Z',
  'Hàng X4',
  'Hàng Y4',
  'Hàng X5',
  'Hàng Y5',
  'Hàng Z9',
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

/** The receipt's units sent back to the supplier. */
async function sendBack(
  receiptName: string,
  item: string,
  date: string,
  n: number,
  rate = 100000
) {
  const back = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'NCC Bảy',
    date: day(date),
    returnAgainst: receiptName,
    items: [{ item, location: 'Kho Bảy', quantity: -n, rate }],
  });
  await back.sync();
  await back.submit();
  return back;
}
/** The invoice's debit note for `n` units. */
async function noteOf(i: Invoice, date: string, n: number) {
  const note = withReturnReason((await i.getReturnDoc()) as Invoice);
  await note.set('date', day(date));
  await (note.items as Doc[])[0].set('quantity', -n);
  await note.sync();
  await asBefore323(note).submit();
  return note;
}
/** 3389, 1561, 632 and 331 over `docs`. */
async function totals(docs: Doc[]) {
  const out: Record<string, number> = { 3389: 0, 1561: 0, 632: 0, 331: 0 };
  for (const d of docs) {
    const g = await gl(d.name!);
    for (const k of Object.keys(out)) out[k] += g[k] ?? 0;
  }
  return out;
}
/** The invoice billing `n` of the receipt's units. */
const bill = (receiptName: string, date: string, n: number, rate = 100000) =>
  invoiceOf(receiptName, date, {
    quantity: n,
    rate: fyo.pesa(rate),
    itemDiscountPercent: 10,
  });

for (const method of ['FIFO', 'MovingAverage'] as const) {
  test(`${method}: setup`, async () => {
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

  test(`${method} A: 2 billed units sent back, then their debit note`, async (t) => {
    const item = ITEMS[0];
    const r = await receipt(item, '2026-03-01');
    const i = await bill(r.name!, '2026-03-05', 5);
    const back = await sendBack(r.name!, item, '2026-03-06', 2);
    t.deepEqual(
      await gl(back.name!),
      { 3389: 200000, 1561: -200000 },
      '5 unbilled: the 2 go back as unbilled, at 100,000'
    );
    await ties(t, 'A after the return');
    const note = await noteOf(i, '2026-03-07', 2);
    t.deepEqual(
      await gl(note.name!),
      { 331: 180000, 3389: -200000, 1561: 20000 },
      'none went back at net: 3389 at 100,000 each, their 20,000 back on the lot'
    );
    t.deepEqual(
      await totals([r, i, back, note]),
      { 3389: -500000, 1561: 770000, 632: 0, 331: -270000 },
      '5 unbilled on 3389; 3 at 90,000 and 5 at 100,000 in stock'
    );
    await ties(t, 'A after the note');
  });

  test(`${method} C: 2 unbilled units sent back, no note`, async (t) => {
    const item = ITEMS[1];
    const r = await receipt(item, '2026-04-01');
    const i = await bill(r.name!, '2026-04-05', 5);
    const back = await sendBack(r.name!, item, '2026-04-06', 2);
    t.deepEqual(
      await totals([r, i, back]),
      { 3389: -300000, 1561: 750000, 632: 0, 331: -450000 },
      '3 unbilled on 3389; 5 at 90,000 and 3 at 100,000 in stock'
    );
    await ties(t, 'C');
  });

  test(`${method} R: 2 sent back before the invoice, which bills all 10, then a note for 2`, async (t) => {
    const item = ITEMS[2];
    const r = await receipt(item, '2026-05-01');
    const back = await sendBack(r.name!, item, '2026-05-02', 2);
    const i = await bill(r.name!, '2026-05-05', 10);
    t.deepEqual(
      await gl(i.name!),
      { 331: -900000, 3389: 980000, 1561: -80000 },
      'the 8 held: 80,000 off stock; the 2 gone: their 20,000 stays on 3389'
    );
    await ties(t, 'R after the invoice');
    const note = await noteOf(i, '2026-05-06', 2);
    t.deepEqual(
      await gl(note.name!),
      { 331: 180000, 3389: -180000 },
      'both went back before they were billed: taken back at net'
    );
    t.deepEqual(
      await totals([r, back, i, note]),
      { 3389: 0, 1561: 720000, 632: 0, 331: -720000 },
      'nothing on 3389; 8 at 90,000'
    );
    await ties(t, 'R after the note');
  });

  test(`${method} S: a note for 2 after all 10 were sold`, async (t) => {
    const item = ITEMS[3];
    const r = await receipt(item, '2026-06-01');
    const i = await bill(r.name!, '2026-06-05', 5);
    const s = await ship(item, '2026-06-06', 10);
    const note = await noteOf(i, '2026-06-07', 2);
    t.deepEqual(
      await gl(note.name!),
      { 331: 180000, 3389: -200000, 632: 20000 },
      'the lot holds none: 3389 at 100,000 each, their 20,000 to the cost of sales'
    );
    t.deepEqual(
      await totals([r, i, s, note]),
      { 3389: -700000, 1561: 0, 632: 970000, 331: -270000 },
      '7 unbilled on 3389; sales cost 7 at 100,000 and 3 at 90,000'
    );
    await ties(t, 'S');
  });

  test(`${method} F: all 10 billed, all 10 sent back, the note for 10 (8b303d5d)`, async (t) => {
    const item = ITEMS[4];
    const r = await receipt(item, '2026-07-01');
    const i = await bill(r.name!, '2026-07-05', 10);
    const back = await sendBack(r.name!, item, '2026-07-06', 10);
    t.deepEqual(
      await gl(back.name!),
      { 3389: 900000, 1561: -900000 },
      'none unbilled: all 10 at 90,000'
    );
    const note = await noteOf(i, '2026-07-07', 10);
    t.deepEqual(
      await gl(note.name!),
      { 331: 900000, 3389: -900000 },
      'all went back at net: taken back at net'
    );
    t.deepEqual(
      await totals([r, i, back, note]),
      { 3389: 0, 1561: 0, 632: 0, 331: 0 },
      'nothing left anywhere'
    );
    await ties(t, 'F');
  });

  test(`${method} N: all 10 billed, a note for 2 still in stock, then those 2 sent back`, async (t) => {
    const item = ITEMS[5];
    const r = await receipt(item, '2026-08-01');
    const i = await bill(r.name!, '2026-08-05', 10);
    const note = await noteOf(i, '2026-08-06', 2);
    t.deepEqual(
      await gl(note.name!),
      { 331: 180000, 3389: -200000, 1561: 20000 },
      "the note: 2 at the receipt's rate, their 20,000 back onto stock"
    );
    const back = await sendBack(r.name!, item, '2026-08-07', 2);
    t.deepEqual(
      await gl(back.name!),
      { 3389: 200000, 1561: -200000 },
      'the note made them not invoiced again: back at 100,000'
    );
    t.deepEqual(
      await totals([r, i, note, back]),
      { 3389: 0, 1561: 720000, 632: 0, 331: -720000 },
      '8 left at 90,000; nothing on 3389'
    );
    await ties(t, 'N');
  });

  test(`${method} N2: all 10 billed, two notes for 2 each, then two returns of 2`, async (t) => {
    const item = ITEMS[6];
    const r = await receipt(item, '2026-08-10');
    const i = await bill(r.name!, '2026-08-11', 10);
    const n1 = await noteOf(i, '2026-08-12', 2);
    const n2 = await noteOf(i, '2026-08-13', 2);
    const b1 = await sendBack(r.name!, item, '2026-08-14', 2);
    const b2 = await sendBack(r.name!, item, '2026-08-15', 2);
    for (const [b, what] of [
      [b1, 'the first return'],
      [b2, 'the second'],
    ] as const)
      t.deepEqual(
        await gl(b.name!),
        { 3389: 200000, 1561: -200000 },
        `${what}: 2 the notes made not invoiced, at 100,000`
      );
    t.deepEqual(
      await totals([r, i, n1, n2, b1, b2]),
      { 3389: 0, 1561: 540000, 632: 0, 331: -540000 },
      '6 left at 90,000; nothing on 3389'
    );
    await ties(t, 'N2');
  });

  test(`${method} D: the invoice and a return on the same day (verifier v38 S4-1)`, async (t) => {
    // Read as a calendar day: in Asia/Ho_Chi_Minh, toISOString puts a
    // date's midnight on the day before, and the invoice's discount would
    // not count yet.
    const item = ITEMS[7];
    const r = await receipt(item, '2026-09-01');
    await bill(r.name!, '2026-09-05', 10);
    const back = await sendBack(r.name!, item, '2026-09-05', 2);
    t.deepEqual(
      await gl(back.name!),
      { 3389: 180000, 1561: -180000 },
      'all billed that day: back at 90,000'
    );
    await ties(t, 'D');
  });

  test(`${method} XY: one receipt of two items, one invoice, a note of both (verifier v38 S2-1)`, async (t) => {
    const [x, y] = [ITEMS[8], ITEMS[9]];
    const r = await post(
      'PurchaseReceipt',
      { party: 'NCC Bảy', date: day('2026-10-01') },
      [
        { item: x, location: 'Kho Bảy', quantity: 10, rate: 100000 },
        { item: y, location: 'Kho Bảy', quantity: 10, rate: 100000 },
      ]
    );
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-10-02',
    });
    const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    for (const l of i.items as Doc[]) await l.set('itemDiscountPercent', 10);
    await i.sync();
    await i.submit();
    const backX = await sendBack(r.name!, x, '2026-10-03', 1);
    t.deepEqual(
      await gl(backX.name!),
      { 3389: 90000, 1561: -90000 },
      'a return of 1 X: billed, at 90,000'
    );
    const note = withReturnReason((await i.getReturnDoc()) as Invoice);
    await note.set('date', day('2026-10-04'));
    for (const l of note.items as Doc[]) await l.set('quantity', -2);
    await note.sync();
    await asBefore323(note).submit();
    t.deepEqual(
      await gl(note.name!),
      { 331: 360000, 3389: -390000, 1561: 30000 },
      'the note: X 1 at net + 1 at the rate, Y 2 at the rate'
    );
    const state = await receiptBilling(fyo, r.name!, '2026-12-31');
    t.deepEqual(
      [x, y].map((k) => {
        const s = state.get(`${k}\u0000`)!;
        return [s.unbilled, s.atNet];
      }),
      [
        [1, 0],
        [2, 0],
      ],
      'the replay: X 1 not invoiced, none waiting; Y 2 not invoiced'
    );
    const backY = await sendBack(r.name!, y, '2026-10-05', 2);
    t.deepEqual(
      await gl(backY.name!),
      { 3389: 200000, 1561: -200000 },
      '38a: a return of 2 Y, both not invoiced: 200,000'
    );
    const note2 = withReturnReason((await i.getReturnDoc()) as Invoice);
    await note2.set('date', day('2026-10-06'));
    const lines = note2.items as Doc[];
    const yAt = lines.findIndex((l) => l.item === y);
    await note2.remove('items', yAt);
    await (note2.items as Doc[])[0].set('quantity', -1);
    await note2.sync();
    await asBefore323(note2).submit();
    t.deepEqual(
      await gl(note2.name!),
      { 331: 90000, 3389: -100000, 1561: 10000 },
      "38b: a second note of 1 X: at the receipt's rate"
    );
    t.equal(
      (await totals([r, i, backX, note, backY, note2]))['3389'],
      -200000,
      '3389: X 2 not invoiced (10 − 1 back − (10 − 3 noted)), Y none (10 − 2 − (10 − 2))'
    );
    await ties(t, 'XY');
  });

  test(`${method} XY2: an invoice of two items, one billed beyond what is held, one part sold: its posted split per item (verifier v38 S2-1)`, async (t) => {
    const [x, y] = [ITEMS[10], ITEMS[11]];
    const r = await post(
      'PurchaseReceipt',
      { party: 'NCC Bảy', date: day('2026-11-01') },
      [
        { item: x, location: 'Kho Bảy', quantity: 10, rate: 100000 },
        { item: y, location: 'Kho Bảy', quantity: 10, rate: 100000 },
      ]
    );
    await ship(y, '2026-11-02', 4);
    const back = await sendBack(r.name!, x, '2026-11-03', 2);
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-11-04',
    });
    const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    for (const l of i.items as Doc[]) {
      await l.set('quantity', 10);
      await l.set('itemDiscountPercent', 10);
    }
    await i.sync();
    const split = async () =>
      (await receiptDiscountParts(i)).map((p) => [
        p.item,
        p.inStock.float,
        p.sold.float,
        p.back.float,
      ]);
    const want = [
      [x, 80000, 0, 20000],
      [y, 60000, 40000, 0],
    ];
    t.deepEqual(
      await split(),
      want,
      'drafted: X 2 billed beyond what is held (20,000 stays on 3389), 8 in stock; Y 6 in stock, 4 sold'
    );
    await i.submit();
    t.deepEqual(
      await gl(i.name!),
      { 331: -1800000, 3389: 1980000, 1561: -140000, 632: -40000 },
      'posted: 3389 cleared at the rate but X’s 2 gone back'
    );
    t.deepEqual(
      await split(),
      want,
      'read back from what it posted: the same, per item (not 632 handed out in line order)'
    );
    t.equal(
      (await totals([r, back, i]))['3389'],
      180000,
      '3389: billed 2 X more than kept (+200,000), less their 20,000 discount waiting: a note for 2 at net (180,000) clears it'
    );
    await ties(t, 'XY2');
  });

  test(`${method} O: an invoice posted before S3, billed beyond what was held, is read as it posted`, async (t) => {
    // Before S3 the discount on units already sent back went to the cost
    // of goods sold with the rest (no `back`): posted so here, then read.
    const item = ITEMS[12];
    const r = await receipt(item, '2026-12-01');
    await sendBack(r.name!, item, '2026-12-02', 2);
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-12-03',
    });
    const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    await (i.items as Doc[])[0].setMultiple({
      quantity: 10,
      itemDiscountPercent: 10,
    });
    await i.sync();
    const before = i.beforeSubmit.bind(i);
    i.beforeSubmit = async () => {
      await before();
      for (const p of (i as unknown as { _receiptParts: ReceiptDiscountPart[] })
        ._receiptParts) {
        p.sold = p.sold.add(p.back);
        p.back = fyo.pesa(0);
      }
    };
    await i.submit();
    t.deepEqual(
      await gl(i.name!),
      { 331: -900000, 3389: 1000000, 1561: -80000, 632: -20000 },
      'posted the old way: the 2 gone back taken off the cost of goods sold'
    );
    t.deepEqual(
      (await receiptDiscountParts(i)).map((p) => [
        p.inStock.float,
        p.sold.float,
        p.back.float,
      ]),
      [[80000, 20000, 0]],
      'read as it posted: 20,000 sold, none back'
    );
  });

  test(`${method} 39b: a return dated before a posted two-item note but posted after it doesn't change how the note is read (verifier v39 S3-1)`, async (t) => {
    const [x, y] = [ITEMS[13], ITEMS[14]];
    const r = await post(
      'PurchaseReceipt',
      { party: 'NCC Bảy', date: day('2026-05-01') },
      [
        { item: x, location: 'Kho Bảy', quantity: 10, rate: 100000 },
        { item: y, location: 'Kho Bảy', quantity: 10, rate: 100000 },
      ]
    );
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-05-02',
    });
    const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    for (const l of i.items as Doc[])
      await l.setMultiple({ quantity: 10, itemDiscountPercent: 10 });
    await i.sync();
    await i.submit();
    const backX = await sendBack(r.name!, x, '2026-05-06', 1);
    const note = withReturnReason((await i.getReturnDoc()) as Invoice);
    await note.set('date', day('2026-05-08'));
    for (const l of note.items as Doc[]) await l.set('quantity', -2);
    await note.sync();
    await asBefore323(note).submit();
    t.deepEqual(
      await gl(note.name!),
      { 331: 360000, 3389: -390000, 1561: 30000 },
      'the note: X 1 at net, 1 at the rate; Y 2 at the rate'
    );
    const late = await sendBack(r.name!, y, '2026-05-07', 1);
    t.equal(
      (await gl(late.name!))['3389'],
      90000,
      'the late 05-07 return of 1 Y goes at net'
    );
    const state = async () => {
      const s = await receiptBilling(fyo, r.name!, '2026-12-31');
      return [x, y].map((k) => {
        const v = s.get(`${k}\u0000`);
        return [v?.unbilled, v?.atNet];
      });
    };
    t.deepEqual(
      await state(),
      [
        [1, 0],
        [2, 1],
      ],
      'replay: X 1 unbilled / 0 at net; Y 2 / 1 (the late return waits for a note)'
    );
    t.deepEqual(
      (await noteBackParts(note))
        .map((p) => [p.index, p.atNet, p.rated])
        .filter((p, k, all) => all.findIndex((q) => q[0] === p[0]) === k),
      [
        [0, 1, 1],
        [1, 0, 2],
      ],
      'the approval page reads the posted note as it posted: X 1 at net / 1 at the rate, Y 0 / 2'
    );
    const n2 = withReturnReason((await i.getReturnDoc()) as Invoice);
    await n2.set('date', day('2026-05-09'));
    await n2.remove(
      'items',
      (n2.items as Doc[]).findIndex((l) => l.item === y)
    );
    await (n2.items as Doc[])[0].set('quantity', -1);
    await n2.sync();
    await asBefore323(n2).submit();
    t.deepEqual(
      await gl(n2.name!),
      { 331: 90000, 3389: -100000, 1561: 10000 },
      'a 05-09 note of 1 X: X has none at net left, so at the rate'
    );
    const n3 = withReturnReason((await i.getReturnDoc()) as Invoice);
    await n3.set('date', day('2026-05-10'));
    await n3.remove(
      'items',
      (n3.items as Doc[]).findIndex((l) => l.item === x)
    );
    await (n3.items as Doc[])[0].set('quantity', -1);
    await n3.sync();
    await asBefore323(n3).submit();
    t.deepEqual(
      await gl(n3.name!),
      { 331: 90000, 3389: -90000 },
      "a 05-10 note of 1 Y clears the late return's unit at net"
    );
    t.equal(
      (await totals([r, i, backX, note, late, n2, n3]))['3389'],
      -400000,
      '3389: X and Y each kept 9 and are billed 7 net: 2 each received and not invoiced at 100,000, none waiting'
    );
    await ties(t, '39b');
  });

  test(`${method} Z2: a note posted before S3 (all at net, nothing on stock) is read as it posted`, async (t) => {
    const item = ITEMS[15];
    const r = await receipt(item, '2026-06-01');
    const i = await bill(r.name!, '2026-06-02', 10);
    await sendBack(r.name!, item, '2026-06-03', 2);
    // Before S3 a note posted its lines at net and nothing to stock or
    // sales: posted so here (its parts emptied), as case O does.
    const old = withReturnReason((await i.getReturnDoc()) as Invoice);
    await old.set('date', day('2026-06-04'));
    await (old.items as Doc[])[0].set('quantity', -4);
    await old.sync();
    const before = old.beforeSubmit.bind(old);
    old.beforeSubmit = async () => {
      await before();
      (old as unknown as { _noteParts: unknown[] })._noteParts = [];
    };
    await old.submit();
    t.deepEqual(
      await gl(old.name!),
      { 331: 360000, 3389: -360000 },
      'posted the old way: 4 at net'
    );
    const v = (await receiptBilling(fyo, r.name!, '2026-12-31')).get(
      `${item}\u0000`
    );
    t.deepEqual(
      [v?.unbilled, v?.atNet],
      [0, 0],
      'read as it posted: all 4 at net (not the rule: 2 at net, 2 at the rate)'
    );
    const back = await sendBack(r.name!, item, '2026-06-05', 1);
    t.equal(
      (await gl(back.name!))['3389'],
      90000,
      'so a later return of 1 is billed: at net'
    );
  });

  test(`${method} Z6: an invoice line over two places, units gone back from the second: its posted split per place`, async (t) => {
    const item = ITEMS[16];
    if (!(await fyo.db.exists('Location', 'Kho Tám')))
      await fyo.doc.getNewDoc('Location', { name: 'Kho Tám' }).sync();
    const r = await post(
      'PurchaseReceipt',
      { party: 'NCC Bảy', date: day('2026-07-01') },
      [
        { item, location: 'Kho Bảy', quantity: 10, rate: 100000 },
        { item, location: 'Kho Tám', quantity: 10, rate: 100000 },
      ]
    );
    const back = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Bảy',
      date: day('2026-07-02'),
      returnAgainst: r.name,
      items: [{ item, location: 'Kho Tám', quantity: -2, rate: 100000 }],
    });
    await back.sync();
    await back.submit();
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-07-03',
    });
    const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    for (const l of i.items as Doc[])
      await l.setMultiple({ quantity: 10, itemDiscountPercent: 10 });
    await i.sync();
    const split = async () =>
      (await receiptDiscountParts(i)).map((p) => [
        p.index,
        p.location,
        p.inStock.float,
        p.sold.float,
        p.back.float,
      ]);
    const drafted = await split();
    t.equal(
      drafted.reduce((a, p) => a + Number(p[4]), 0),
      20000,
      'drafted: the 2 gone back from Kho Tám leave 20,000 on 3389'
    );
    await i.submit();
    t.deepEqual(await split(), drafted, 'read back per place as drafted');
    await ties(t, 'Z6');
  });

  test(`${method} V3: a note's cost-of-goods-sold part over two lines is split as its draft saw, whatever posts after it dated before it`, async (t) => {
    const [x, y] = [ITEMS[17], ITEMS[18]];
    const r = await post(
      'PurchaseReceipt',
      { party: 'NCC Bảy', date: day('2026-08-01') },
      [
        { item: x, location: 'Kho Bảy', quantity: 10, rate: 100000 },
        { item: y, location: 'Kho Bảy', quantity: 10, rate: 100000 },
      ]
    );
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-08-02',
    });
    const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    for (const l of i.items as Doc[])
      await l.setMultiple({ quantity: 10, itemDiscountPercent: 10 });
    await i.sync();
    await i.submit();
    await sendBack(r.name!, x, '2026-08-03', 2);
    await ship(x, '2026-08-06', 7);
    await ship(y, '2026-08-06', 10);
    const note = withReturnReason((await i.getReturnDoc()) as Invoice);
    await note.set('date', day('2026-08-08'));
    await (note.items as Doc[])[0].set('quantity', -4);
    await (note.items as Doc[])[1].set('quantity', -3);
    await note.sync();
    await asBefore323(note).submit();
    t.deepEqual(
      await gl(note.name!),
      { 331: 630000, 3389: -680000, 1561: 10000, 632: 40000 },
      'the note: X 2 at net, 2 at the rate (1 in stock, 1 sold); Y 3 at the rate, all sold'
    );
    const read = async () =>
      (await noteBackParts(note))
        .map((p) => [p.index, p.atNet, p.rated])
        .filter((p, k, all) => all.findIndex((q) => q[0] === p[0]) === k);
    const want = [
      [0, 2, 2],
      [1, 0, 3],
    ];
    t.deepEqual(await read(), want, 'read as it posted');
    const late = await sendBack(r.name!, x, '2026-08-04', 1);
    t.equal(
      (await gl(late.name!))['3389'],
      90000,
      'a return of 1 X dated 08-04, posted after the note, at net'
    );
    t.deepEqual(
      await read(),
      want,
      "read the same after it: the 632 part's lines from what the note's draft saw"
    );
  });

  test(`${method} 40a: 20 notes of two items, all sold: each note's split worked out once, replays linear in the notes (verifier v40)`, async (t) => {
    const [x, y] = [ITEMS[19], ITEMS[20]];
    const r = await post(
      'PurchaseReceipt',
      { party: 'NCC Bảy', date: day('2026-09-01') },
      [
        { item: x, location: 'Kho Bảy', quantity: 20, rate: 100000 },
        { item: y, location: 'Kho Bảy', quantity: 20, rate: 100000 },
      ]
    );
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-09-02',
    });
    const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    for (const l of i.items as Doc[])
      await l.setMultiple({ quantity: 20, itemDiscountPercent: 10 });
    await i.sync();
    await i.submit();
    await ship(x, '2026-09-03', 20);
    await ship(y, '2026-09-03', 20);
    const docs: Doc[] = [r, i];
    let slowest = 0;
    let replays = 0;
    let wrong = 0;
    for (let n = 1; n <= 20; n++) {
      const note = withReturnReason((await i.getReturnDoc()) as Invoice);
      await note.set('date', day(`2026-09-${String(3 + n).padStart(2, '0')}`));
      for (const l of note.items as Doc[]) await l.set('quantity', -1);
      await note.sync();
      replayRuns.count = 0;
      const start = Date.now();
      await asBefore323(note).submit();
      slowest = Math.max(slowest, Date.now() - start);
      replays = Math.max(replays, replayRuns.count);
      docs.push(note);
      const g = await gl(note.name!);
      if (g['3389'] !== -200000 || g['632'] !== 20000) wrong++;
    }
    t.equal(wrong, 0, 'each note: 3389 −200,000 (2 at the rate), 632 +20,000');
    t.ok(replays <= 2, `posting a note replays the receipt ${replays} times`);
    replayRuns.count = 0;
    const start = Date.now();
    const v = await receiptBilling(fyo, r.name!, '2026-12-31');
    const took = Date.now() - start;
    t.ok(
      replayRuns.count <= 21,
      `one reading replays at most once per note, plus itself: ${replayRuns.count} for 20 notes`
    );
    t.deepEqual(
      [x, y].map((k) => [
        v.get(`${k}\u0000`)?.unbilled,
        v.get(`${k}\u0000`)?.atNet,
      ]),
      [
        [20, 0],
        [20, 0],
      ],
      'all 20 of each noted at the rate'
    );
    t.ok(
      slowest < 5000 && took < 5000,
      `the 20th note posts and the receipt reads in seconds (slowest post ${slowest} ms, read ${took} ms)`
    );
    t.equal(
      (await totals(docs))['3389'],
      -4000000,
      '3389: 40 received, none invoiced net'
    );
    await ties(t, '40a');
  });

  test(`${method} Y9: one invoice line over two places, billed beyond what was held, some sold: read back per place as drafted (verifier v40 S4-1)`, async (t) => {
    const item = ITEMS[21];
    if (!(await fyo.db.exists('Location', 'Kho Tám')))
      await fyo.doc.getNewDoc('Location', { name: 'Kho Tám' }).sync();
    const r = await post(
      'PurchaseReceipt',
      { party: 'NCC Bảy', date: day('2026-10-01') },
      [
        { item, location: 'Kho Bảy', quantity: 10, rate: 100000 },
        { item, location: 'Kho Tám', quantity: 10, rate: 100000 },
      ]
    );
    const back = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Bảy',
      date: day('2026-10-02'),
      returnAgainst: r.name,
      items: [{ item, location: 'Kho Tám', quantity: -2, rate: 100000 }],
    });
    await back.sync();
    await back.submit();
    await ship(item, '2026-10-03', 4);
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-10-04',
    });
    const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    while ((i.items as Doc[]).length > 1) await i.remove('items', 1);
    await (i.items as Doc[])[0].setMultiple({
      quantity: 20,
      itemDiscountPercent: 10,
    });
    await i.sync();
    const split = async () =>
      (await receiptDiscountParts(i)).map((p) => [
        p.index,
        p.location,
        p.inStock.float,
        p.sold.float,
        p.back.float,
      ]);
    const drafted = await split();
    t.ok(
      new Set(drafted.map((p) => p[1])).size === 2 &&
        drafted.reduce((a, p) => a + Number(p[4]), 0) === 20000,
      `drafted over both places, 20,000 back for the 2 gone back: ${JSON.stringify(
        drafted
      )}`
    );
    await i.submit();
    t.deepEqual(await split(), drafted, 'read back per place as drafted');
    await ties(t, 'Y9');
  });

  for (const shuffled of [false, true])
    test(`${method}: random orders of receipts of two items, partial invoices, returns, notes and shipments (the lead's condition 3), ${
      shuffled
        ? 'dated at random against posting order (lead v39): what each posted invoice and note did reads the same after every step, and the stock ties'
        : 'in date order'
    }`, async (t) => {
      // A seeded generator: the same orders on every run.
      const rng = (seed: number) => () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
      };
      const income = await accountOf('5111');
      let refused = 0;
      let backDated = 0;
      for (let seed = 1; seed <= 24; seed++) {
        const r1 = rng(
          seed * 7919 + (method === 'FIFO' ? 0 : 1) + (shuffled ? 104729 : 0)
        );
        const pick = (n: number) => 1 + Math.floor(r1() * n);
        // Two items per receipt (verifier v38: a receipt of several items
        // invoiced together is the commonest purchase).
        const tag = `${shuffled ? 'x' : ''}${seed}`;
        const items = [`Hàng ngẫu nhiên ${tag}`, `Hàng ngẫu nhiên ${tag}b`];
        for (const name of items)
          await fyo.doc
            .getNewDoc('Item', {
              name,
              rate: 100000,
              for: 'Both',
              trackItem: true,
              incomeAccount: income,
            })
            .sync();
        const month = String(1 + (seed % 12)).padStart(2, '0');
        // In date order, each document on or after everything posted. Lead
        // v39, shuffled: any day of the month, so documents post out of date
        // order. Both receipts on the 1st. Out of date order the replay and
        // 3389 can go wrong (a document's draft sees only what is dated on
        // or before it: the known limit in the changelog), so there the
        // test checks what this round guarantees: a posted document is read
        // as it posted, whatever posts after it.
        let maxDay = 1;
        let dayNow = 1;
        const at = (d: number) => `2026-${month}-${String(d).padStart(2, '0')}`;
        const next = () => {
          dayNow = shuffled
            ? 2 + Math.floor(r1() * 26)
            : maxDay + Math.floor(r1() * 3);
          return at(dayNow);
        };
        // Two receipts of both items, 10 each: A at 100,000 on the 1st, B at
        // 120,000 at a random step. One invoice each (all a receipt may
        // have), for part of each item or all, at a random step; 10 % off
        // each line before tax, so 10,000 and 12,000 a unit. Notes take
        // either item or both; returns and shipments one item.
        type Per = {
          held: number;
          returned: number;
          billed: number;
          noted: number;
        };
        type R = {
          doc: Doc;
          rate: number;
          off: number;
          invoice?: Invoice;
          per: Per[];
        };
        const make = async (date: string, rate: number): Promise<R> => ({
          doc: await post(
            'PurchaseReceipt',
            { party: 'NCC Bảy', date: day(date) },
            items.map((item) => ({
              item,
              location: 'Kho Bảy',
              quantity: 10,
              rate,
            }))
          ),
          rate,
          off: rate / 10,
          per: items.map(() => ({
            held: 10,
            returned: 0,
            billed: 0,
            noted: 0,
          })),
        });
        const name = (x: R) => (rs.indexOf(x) ? 'B' : 'A');
        /** Drops the doc's lines whose item `qs` gives 0; sets the rest. */
        const lines = async (
          doc: Invoice,
          qs: number[],
          set: (l: Doc, q: number) => Promise<unknown>
        ) => {
          const rows = doc.items as Doc[];
          for (let i = rows.length - 1; i >= 0; i--)
            if (!qs[items.indexOf(rows[i].item as string)])
              await doc.remove('items', i);
          for (const l of doc.items as Doc[])
            await set(l, qs[items.indexOf(l.item as string)]);
        };
        const reads: { doc: Invoice; first: string }[] = [];
        const readOf = async (doc: Invoice) =>
          JSON.stringify(
            doc.isReturn
              ? (await noteBackParts(doc))
                  .map((p) => [p.index, p.atNet, p.rated])
                  .filter(
                    (p, k, all) => all.findIndex((q) => q[0] === p[0]) === k
                  )
              : (await receiptDiscountParts(doc)).map((p) => [
                  p.index,
                  p.inStock.float,
                  p.sold.float,
                  p.back.float,
                ])
          );
        const rs: R[] = [await make(`2026-${month}-01`, 100000)];
        const docs: Doc[] = [rs[0].doc];
        const steps: string[] = [];
        const bAt = Math.floor(r1() * 5);
        const invoiceAt = [Math.floor(r1() * 6), 2 + Math.floor(r1() * 8)];
        const some = (max: number[]) => {
          // 0..max per item, not all 0.
          for (;;) {
            const qs = max.map((m) => Math.floor(r1() * (m + 1)));
            if (qs.some((q) => q > 0)) return qs;
          }
        };
        for (let step = 0; step < 12; step++) {
          const roll = r1();
          let did = '';
          const j = Math.floor(r1() * 2);
          const item = items[j];
          const unbilled = rs.filter((x) => !x.invoice);
          const open = rs.filter((x) => x.per.some((q) => q.billed > q.noted));
          const withUnits = rs.filter((x) => x.per[j].held > 0);
          const heldJ = rs.reduce((a, x) => a + x.per[j].held, 0);
          if (step === bAt && rs.length < 2) {
            rs.push(await make(`2026-${month}-01`, 120000));
            docs.push(rs[1].doc);
            did = 'receipt B';
            dayNow = 1;
          } else if (invoiceAt.includes(step) && unbilled.length) {
            const x = unbilled[Math.floor(r1() * unbilled.length)];
            const qs = some([10, 10]);
            const drafted = await draftInvoiceFromStockTransfer(fyo, {
              transferType: 'PurchaseReceipt',
              transfer: x.doc.name!,
              date: next(),
            });
            const inv = (await fyo.doc.getDoc(
              'PurchaseInvoice',
              drafted.name
            )) as Invoice;
            await lines(inv, qs, (l, q) =>
              l.setMultiple({
                quantity: q,
                rate: fyo.pesa(x.rate),
                itemDiscountPercent: 10,
              })
            );
            await inv.sync();
            await inv.submit();
            x.invoice = inv;
            reads.push({ doc: inv, first: await readOf(inv) });
            qs.forEach((q, k) => (x.per[k].billed = q));
            docs.push(inv);
            did = `invoice ${qs.join('+')} of ${name(x)}`;
          } else if (roll < 0.35 && withUnits.length) {
            const x = withUnits[Math.floor(r1() * withUnits.length)];
            const n = pick(x.per[j].held);
            try {
              docs.push(await sendBack(x.doc.name!, item, next(), n, x.rate));
              x.per[j].held -= n;
              x.per[j].returned += n;
              did = `return ${n} ${j ? 'Q' : 'P'} of ${name(x)}`;
            } catch (e) {
              // Moving average: a return can't take more value than the stock
              // holds (a rule before issue 221); with B at 120,000 and goods
              // out at the average, that can be so. Anything else counts.
              const worth = (
                (await fyo.db.getAllRaw('StockLedgerEntry', {
                  fields: ['value'],
                  filters: { item },
                })) as { value: string }[]
              ).reduce((a, r) => a + Number(r.value), 0);
              // The amount it would take: unbilled units first at the
              // receipt's rate, then billed ones at net (the rule).
              const u =
                (await receiptBilling(fyo, x.doc.name!, '2026-12-31')).get(
                  `${item}\u0000`
                )?.unbilled ?? 0;
              const billedBack = Math.max(0, n - u);
              const expected = x.rate * n - x.off * billedBack;
              const stated = Number(
                (/₫ ([\d.]+)/.exec(String(e))?.[1] ?? '').replace(/\./g, '')
              );
              const fair =
                method === 'MovingAverage' &&
                stated === expected &&
                expected > worth;
              if (!fair && !shuffled) refused++;
              did = `return ${n} refused${
                fair ? ' (more than held)' : ''
              } (${stated} for ${worth}): ${String(e).slice(0, 80)}`;
            }
          } else if (roll < 0.65 && open.length) {
            const x = open[Math.floor(r1() * open.length)];
            const qs = some(x.per.map((q) => q.billed - q.noted));
            const note = withReturnReason(
              (await x.invoice!.getReturnDoc()) as Invoice
            );
            await note.set('date', day(next()));
            await lines(note, qs, (l, q) => l.set('quantity', -q));
            await note.sync();
            await asBefore323(note).submit();
            docs.push(note);
            reads.push({ doc: note, first: await readOf(note) });
            qs.forEach((q, k) => (x.per[k].noted += q));
            did = `note ${qs.join('+')} of ${name(x)}`;
          } else if (heldJ > 0) {
            // Goods go out first in, first out of the lots: A's, then B's.
            let n = pick(heldJ);
            try {
              docs.push(await ship(item, next(), n));
            } catch (e) {
              // Dated back, a shipment can be refused (a rule before issue
              // 221: it would leave stock worth less than nothing).
              if (!shuffled) throw e;
              steps.push(
                `ship ${n} refused @${dayNow}: ${String(e).slice(0, 60)}`
              );
              continue;
            }
            did = `ship ${n} ${j ? 'Q' : 'P'}`;
            for (const x of rs) {
              const take = Math.min(n, x.per[j].held);
              x.per[j].held -= take;
              n -= take;
            }
          } else continue;
          if (dayNow < maxDay && !did.startsWith('receipt')) backDated++;
          maxDay = Math.max(maxDay, dayNow);
          steps.push(`${did} @${dayNow}`);
          // Per receipt and item: what's received and not billed at its
          // rate, less the discount of billed units gone back at net and
          // waiting for their note (at least those billed beyond what was
          // held, at most what went back and what is billed and not noted).
          let want = 0;
          let bounds = '';
          let readBack = '';
          for (const x of rs) {
            const state = await receiptBilling(fyo, x.doc.name!, '2026-12-31');
            x.per.forEach((q, k) => {
              const waiting = state.get(`${items[k]}\u0000`)?.atNet ?? 0;
              want +=
                -x.rate * (10 - q.returned - (q.billed - q.noted)) -
                x.off * waiting;
              const low = Math.max(0, q.billed - q.noted - (10 - q.returned));
              const high = Math.min(q.returned, q.billed - q.noted);
              if (waiting < low || waiting > high)
                bounds += ` ${name(
                  x
                )}/${k}: waiting ${waiting} not in ${low}..${high}`;
            });
          }
          // What a posted invoice or note did, as read back, never changes
          // as later documents post (the approval page, the replay).
          for (const r of reads) {
            const now = await readOf(r.doc);
            if (now !== r.first)
              readBack += ` ${r.doc.name} read ${now}, posted ${r.first}`;
          }
          const got = (await totals(docs))['3389'];
          const tie = await stockValueTie(fyo, '2026-12-31');
          if (
            shuffled
              ? !tie.ties || readBack
              : got !== want || !tie.ties || bounds || readBack
          ) {
            t.fail(
              `seed ${seed} after ${steps.join(
                ', '
              )}: 3389 ${got}, want ${want};${bounds}${readBack} tie ${
                tie.stockValue.float
              } vs ${tie.ledger.float}`
            );
            break;
          }
        }
        t.pass(`seed ${seed}: ${steps.join(', ')}`);
      }
      t.equal(refused, 0, 'no return refused');
      if (shuffled)
        t.ok(
          backDated >= 24,
          `${backDated} documents posted dated before one posted earlier`
        );
    });

  test(`${method}: close`, async () => {
    await fyo.close();
  });
}
