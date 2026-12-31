/**
 * Issue 221, condition 5 (lead 12-18): a Vietnamese purchase invoice made
 * from a receipt and posted before issue 221 left its discount before tax on
 * 3389. draft_receipt_discount_correction drafts the journal entry that
 * clears it (Dr 3389 / Cr 1561 / Cr 632, with a value-only stock entry on
 * the receipt's lot). The lead's conditions: the tool only drafts and
 * refuses what it should; one correction per invoice; the invoice can't be
 * cancelled under its correction; received-not-billed and the stock value
 * tie agree after it, with goods partly gone and with a return.
 *
 * "Posted before issue 221" is made by posting the invoice with its split
 * left empty, which is how it posted then. Each case has an item of its
 * own. All names and figures are made up (shared rule 9).
 */
import { withReceiptDiscount } from 'agent-tools/approvalReceiptDiscount';
import { invokeAgentTool } from 'agent-tools/invoke';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { setPeriodLock } from 'models/closing/periodLock';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { stockValueTie } from 'models/inventory/stockReads';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

let fyo: Fyo;
const day = (d: string) => new Date(`${d}T00:00:00`);
const ITEMS = [
  'Hàng Sửa Một',
  'Hàng Sửa Hai',
  'Hàng Sửa Ba',
  'Hàng Sửa Bốn',
  'Hàng Sửa Năm',
  'Hàng Sửa Sáu',
  'Hàng Sửa Bảy',
  'Hàng Sửa Tám',
  'Hàng Sửa Chín',
  'Hàng Sửa Mười',
  'Hàng Sửa Mười Một',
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
const receipt = (item: string, date: string, quantity = 10) =>
  post('PurchaseReceipt', { party: 'NCC Sửa', date: day(date) }, [
    { item, location: 'Kho Sửa', quantity, rate: 100000 },
  ]);
const ship = (item: string, date: string, quantity: number) =>
  post('Shipment', { party: 'KH Sửa', date: day(date) }, [
    { item, location: 'Kho Sửa', quantity, rate: 150000 },
  ]);

/** The invoice made from `receiptName`, 10 % off before tax. */
async function invoiceOf(receiptName: string, date: string, old = true) {
  const d = await draftInvoiceFromStockTransfer(fyo, {
    transferType: 'PurchaseReceipt',
    transfer: receiptName,
    date,
  });
  const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
  await (i.items as Doc[])[0].set('itemDiscountPercent', 10);
  await i.sync();
  if (old) {
    // As it posted before issue 221: no split.
    const before = i.beforeSubmit.bind(i);
    i.beforeSubmit = async () => {
      await before();
      (i as unknown as { _receiptParts: unknown[] })._receiptParts = [];
    };
  }
  await i.submit();
  return i;
}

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
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}
const costOf = async (shipment: Doc) => (await gl(shipment.name!))['632'];
const stockRows = async (name: string) =>
  (
    (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['quantity', 'value', 'lots'],
      filters: { referenceType: 'JournalEntry', referenceName: name },
    })) as Record<string, unknown>[]
  ).map((r) => [
    Number(r.quantity),
    Number(r.value),
    JSON.parse(String(r.lots)),
  ]);

type Rnb = {
  receipts: {
    receipt: string;
    open: string;
    discountsNotCleared: {
      invoice: string;
      discount: string;
      draft: string | null;
      stale: boolean;
    }[];
  }[];
  ties: boolean;
};
const report = async () =>
  (
    await invokeAgentTool(fyo, 'get_received_not_billed', {
      asOf: '2026-12-31',
    })
  ).result as Rnb;
const ofReceipt = async (name: string) =>
  (await report()).receipts.find((r) => r.receipt === name);

async function agree(t: test.Test, label: string) {
  const tie = await stockValueTie(fyo, '2026-12-31');
  t.ok(
    tie.ties,
    `${label}: the stock value (${tie.stockValue.float}) ties to 1561 (${tie.ledger.float})`
  );
  t.ok((await report()).ties, `${label}: received-not-billed ties to 3389`);
}

let key = 0;
type Split = {
  receipt: string;
  discount: string;
  inStock: string;
  sold: string;
  rows: { units: number; left: number }[];
};
const draft = async (invoice: string, date?: string) =>
  (
    await invokeAgentTool(fyo, 'draft_receipt_discount_correction', {
      idempotencyKey: `sua-221-key-${++key}`,
      agentId: 'agent-sua',
      reason: 'synthetic: issue 221 correction',
      invoice,
      ...(date ? { date } : {}),
    })
  ).result as { journalEntry: { name: string }; split: Split };
const refused = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return null;
  } catch (e) {
    return e as {
      message: string;
      code?: string;
      details?: Record<string, unknown>;
    };
  }
};
const entry = async (name: string) => fyo.doc.getDoc('JournalEntry', name);

for (const method of ['FIFO', 'MovingAverage'] as const) {
  test(`${method}: setup, a Vietnamese company with stock and discounting`, async () => {
    fyo = getTestFyo();
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Sửa Sai',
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
    await fyo.doc.getNewDoc('Location', { name: 'Kho Sửa' }).sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'NCC Sửa',
        role: 'Supplier',
        defaultAccount: await accountOf('331'),
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'KH Sửa',
        role: 'Customer',
        defaultAccount: await accountOf('131'),
      })
      .sync();
    await (
      await fyo.doc.getDoc('InventorySettings')
    ).setAndSync('valuationMethod', method);
    await fyo.singles.AccountingSettings!.setAndSync({
      enableDiscounting: true,
      discountAccount: await accountOf('711'),
    });
  });

  test(`${method}, issue 221: an old invoice, goods partly gone, corrected`, async (t) => {
    const item = ITEMS[0];
    const r = await receipt(item, '2026-11-01');
    await ship(item, '2026-11-05', 4);
    const i = await invoiceOf(r.name!, '2026-11-10');
    t.deepEqual(
      await gl(i.name!),
      { '3389': 900000, '331': -900000 },
      'posted the old way: 3389 at the price after the discount'
    );
    t.deepEqual(
      (await ofReceipt(r.name!))?.discountsNotCleared,
      [{ invoice: i.name, discount: '100000.00', draft: null, stale: false }],
      'the report: its discount is still on 3389'
    );
    await agree(t, 'before');

    const made = await draft(i.name!, '2026-11-20');
    const name = made.journalEntry.name;
    t.deepEqual(
      [
        made.split.discount,
        made.split.inStock,
        made.split.sold,
        made.split.rows,
      ],
      [
        '100000.00',
        '60000.00',
        '40000.00',
        [{ units: 10, left: 6 }].map((x) => ({ ...made.split.rows[0], ...x })),
      ],
      'drafted: 60,000 off the 6 still in stock, 40,000 off the 4 gone'
    );
    t.deepEqual(await gl(name), {}, 'a draft posts nothing');
    const beside = async () =>
      (await withReceiptDiscount(fyo, { schemaName: 'JournalEntry', name }))
        .receiptDiscount;
    const row = {
      item,
      location: 'Kho Sửa',
      units: 10,
      left: 6,
      discount: '100000.00',
      inStock: '60000.00',
      sold: '40000.00',
    };
    t.deepEqual(
      await beside(),
      { receipt: r.name, posted: false, corrects: i.name, rows: [row] },
      'its approval: what it corrects, and the stock change beside its rows'
    );
    t.deepEqual(
      [
        (await ofReceipt(r.name!))?.discountsNotCleared[0].draft,
        (await ofReceipt(r.name!))?.discountsNotCleared[0].stale,
      ],
      [name, false],
      'the report names the draft, which can post'
    );
    const again = await refused(() => draft(i.name!, '2026-11-21'));
    t.ok(
      again?.code === 'CONFLICT' &&
        again.details?.reason === 'ALREADY_CORRECTED' &&
        again.message.includes(name),
      `a second is refused while one is drafted: ${again?.message}`
    );
    const cancel = await refused(() => i.cancel());
    t.ok(
      cancel?.message.includes(name) && cancel.message.includes('Discard'),
      `the invoice can't be cancelled under a draft correction: ${cancel?.message}`
    );

    await (await entry(name)).submit();
    t.deepEqual(
      await gl(name),
      { '3389': 100000, '1561': -60000, '632': -40000 },
      'posted: 3389 cleared, 60,000 off stock, 40,000 off the cost of goods sold'
    );
    t.deepEqual(
      await stockRows(name),
      [[0, -60000, [{ source: `PurchaseReceipt:${r.name}`, quantity: 6 }]]],
      "and the receipt's lot lowered by 60,000 on its 6 units"
    );
    t.equal(
      await ofReceipt(r.name!),
      undefined,
      'the receipt is off the report'
    );
    await agree(t, 'corrected');
    t.equal(
      await costOf(await ship(item, '2026-11-22', 1)),
      90000,
      'one shipped after it costs 90,000'
    );
    await agree(t, 'one shipped');
    t.deepEqual(
      await beside(),
      { receipt: r.name, posted: true, corrects: i.name, rows: [row] },
      'posted: the split it posted, also after goods leave'
    );
    const posted = await refused(() => draft(i.name!, '2026-11-21'));
    t.equal(
      posted?.details?.reason,
      'ALREADY_CORRECTED',
      'and again once posted'
    );
    const cancelPosted = await refused(() => i.cancel());
    t.ok(
      cancelPosted?.message.includes('Cancel') &&
        cancelPosted.message.includes(name),
      `the invoice can't be cancelled under it: ${cancelPosted?.message}`
    );

    await (await entry(name)).cancel();
    t.deepEqual(await stockRows(name), [], 'cancelled: its stock entry goes');
    t.equal(
      (await ofReceipt(r.name!))?.discountsNotCleared[0].discount,
      '100000.00',
      'and the discount is back on 3389'
    );
    await agree(t, 'correction cancelled');

    const back = await refused(() => draft(i.name!, '2026-11-20'));
    t.ok(
      back?.details?.reason === 'BEFORE_STOCK_MOVES' &&
        back.details.movedOn === '2026-11-22' &&
        back.details.field === 'date',
      `not dated back before goods that moved since (tz1): ${back?.message}`
    );
    const second = await draft(i.name!, '2026-11-22');
    t.deepEqual(
      [second.split.inStock, second.split.sold],
      ['50000.00', '50000.00'],
      'drafted again at 11-22: 5 in stock, 5 gone'
    );
    await (await entry(second.journalEntry.name)).submit();
    await agree(t, 'corrected again');
    t.equal(
      await costOf(await ship(item, '2026-11-25', 5)),
      460000,
      'the 5 left cost 460,000: the one shipped under the first correction took its 10,000 already'
    );
    t.equal(
      (await stockValueTie(fyo, '2026-12-31')).ledger.float,
      0,
      "all 10 gone: nothing left on 1561 (this company's first goods)"
    );
    await agree(t, 'all shipped');
  });

  test(`${method}, issue 221: goods moved after the draft: posting refuses it`, async (t) => {
    const item = ITEMS[1];
    const r = await receipt(item, '2026-11-01');
    const i = await invoiceOf(r.name!, '2026-11-10');
    const made = await draft(i.name!, '2026-11-20');
    t.equal(made.split.inStock, '100000.00', 'drafted with all 10 in stock');
    await ship(item, '2026-11-15', 3);
    t.deepEqual(
      (await ofReceipt(r.name!))?.discountsNotCleared.map((d) => [
        d.draft,
        d.stale,
      ]),
      [[made.journalEntry.name, true]],
      "Product/UX S2-2: the report says the draft can't post as it stands"
    );
    t.deepEqual(
      await withReceiptDiscount(fyo, {
        schemaName: 'JournalEntry',
        name: made.journalEntry.name,
      }),
      {},
      'nor does its approval show a split other than its rows'
    );
    const je = await entry(made.journalEntry.name);
    const stale = await refused(() => je.submit());
    t.ok(
      stale?.message.includes('Discard it and draft it again'),
      `3 shipped before its day since: refused: ${stale?.message}`
    );
    t.notOk(
      (await entry(made.journalEntry.name)).submitted,
      'it stays a draft'
    );
    t.deepEqual(await gl(made.journalEntry.name), {}, 'nothing posted');
    await (await entry(made.journalEntry.name)).delete();
    const fresh = await draft(i.name!, '2026-11-20');
    t.deepEqual(
      [fresh.split.inStock, fresh.split.sold],
      ['70000.00', '30000.00'],
      'drafted again: 70,000 and 30,000'
    );
    await (await entry(fresh.journalEntry.name)).submit();
    await agree(t, 'corrected');
    t.equal(
      await costOf(await ship(item, '2026-11-20', 3)),
      270000,
      'a shipment of its day posted after it takes lowered units: 270,000'
    );
    await agree(t, 'shipped');
  });

  test(`${method}, issue 221: a customer return before the correction`, async (t) => {
    const item = ITEMS[2];
    const r = await receipt(item, '2026-11-01');
    const shipped = await ship(item, '2026-11-05', 4);
    const back = fyo.doc.getNewDoc('Shipment', {
      party: 'KH Sửa',
      date: day('2026-11-08'),
      returnAgainst: shipped.name,
      items: [{ item, location: 'Kho Sửa', quantity: -2, rate: 150000 }],
    });
    await back.sync();
    await back.submit();
    const i = await invoiceOf(r.name!, '2026-11-10');
    const made = await draft(i.name!, '2026-11-20');
    t.deepEqual(
      [made.split.inStock, made.split.sold],
      ['80000.00', '20000.00'],
      '8 in stock after the return: 80,000 and 20,000'
    );
    await (await entry(made.journalEntry.name)).submit();
    t.equal(await ofReceipt(r.name!), undefined, 'nothing left on 3389');
    await agree(t, 'corrected');
    t.equal(
      await costOf(await ship(item, '2026-11-25', 8)),
      720000,
      'the 8 cost 720,000'
    );
    await agree(t, 'all shipped');
  });

  test(`${method}, issue 221: 2 sent back with a debit note before the correction`, async (t) => {
    const item = ITEMS[3];
    const r = await receipt(item, '2026-11-01');
    const i = await invoiceOf(r.name!, '2026-11-10');
    const back = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Sửa',
      date: day('2026-11-12'),
      returnAgainst: r.name,
      items: [{ item, location: 'Kho Sửa', quantity: -2, rate: 100000 }],
    });
    await back.sync();
    await back.submit();
    const note = withReturnReason((await i.getReturnDoc()) as Invoice);
    // Its own day, not today's: the ahead leg runs a year later.
    await note.set('date', day('2026-11-12'));
    await (note.items as Doc[])[0].set('quantity', -2);
    await note.sync();
    await note.submit();
    t.deepEqual(
      [
        (await ofReceipt(r.name!))?.open,
        (await ofReceipt(r.name!))?.discountsNotCleared[0].discount,
      ],
      ['80000.00', '80000.00'],
      'the 8 kept: 80,000 on 3389, their discount'
    );
    await agree(t, 'before');
    const made = await draft(i.name!, '2026-11-20');
    t.deepEqual(
      [
        made.split.discount,
        made.split.inStock,
        made.split.sold,
        made.split.rows[0].units,
        made.split.rows[0].left,
      ],
      ['80000.00', '80000.00', '0.00', 8, 8],
      'the debit note took the 2 back: 80,000 off the 8 in stock'
    );
    await (await entry(made.journalEntry.name)).submit();
    t.deepEqual(
      await gl(made.journalEntry.name),
      { '3389': 80000, '1561': -80000 },
      'posted'
    );
    t.equal(await ofReceipt(r.name!), undefined, 'nothing left on 3389');
    await agree(t, 'corrected');
    t.equal(
      await costOf(await ship(item, '2026-11-25', 8)),
      720000,
      'the 8 cost 720,000'
    );
    await agree(t, 'all shipped');
  });

  test(`${method}, issue 221: a shipment dated back before the correction, posted after it, then returned`, async (t) => {
    const item = ITEMS[8];
    const r = await receipt(item, '2026-11-01');
    const i = await invoiceOf(r.name!, '2026-11-10');
    const made = await draft(i.name!, '2026-11-20');
    await (await entry(made.journalEntry.name)).submit();
    t.equal(made.split.inStock, '100000.00', 'all 10 in stock at its posting');
    const shipped = await ship(item, '2026-11-15', 4);
    t.equal(
      await costOf(shipped),
      400000,
      'dated before it: the 4 go at 100,000 each'
    );
    await agree(t, 'shipped');
    const back = fyo.doc.getNewDoc('Shipment', {
      party: 'KH Sửa',
      date: day('2026-11-25'),
      returnAgainst: shipped.name,
      items: [{ item, location: 'Kho Sửa', quantity: -2, rate: 150000 }],
    });
    await back.sync();
    await back.submit();
    // Issue 312: they come back at what their shipment posted. The
    // correction, posted before it, had put all of the discount on the stock
    // and nothing on the units sold, so there is none of theirs to take.
    t.deepEqual(
      await gl(back.name!),
      { '1561': 200000, '632': -200000 },
      'they come back at what they went out at, 100,000 each'
    );
    await agree(t, 'returned');
    t.equal(
      await costOf(await ship(item, '2026-11-30', 8)),
      700000,
      'the 8 cost what stock holds: 700,000'
    );
    t.equal(
      (await gl(shipped.name!))['632'] - 200000 + 700000,
      900000,
      'the cost of goods sold of all 10: 900,000, the price after the discount'
    );
    await agree(t, 'all shipped');
  });

  test(`${method}, issue 221: what the tool refuses`, async (t) => {
    const newer = await receipt(ITEMS[4], '2026-11-01');
    const split = await invoiceOf(newer.name!, '2026-11-10', false);
    t.equal(
      (await refused(() => draft(split.name!)))?.details?.reason,
      'ALREADY_SPLIT',
      'an invoice that split its discount when it posted'
    );
    const r = await receipt(ITEMS[5], '2026-11-01');
    const i = await invoiceOf(r.name!, '2026-11-10');
    await ship(ITEMS[5], '2026-11-15', 1);
    const datedBack = await refused(() => draft(i.name!, '2026-11-12'));
    t.ok(
      datedBack?.details?.reason === 'BEFORE_STOCK_MOVES' &&
        datedBack.details.movedOn === '2026-11-15',
      `dated back before a shipment already posted: ${datedBack?.message}`
    );
    const early = await refused(() => draft(i.name!, '2026-11-09'));
    t.ok(
      early?.details?.reason === 'BEFORE_INVOICE' &&
        early.details.field === 'date',
      `a date before the invoice: ${early?.message}`
    );
    const gone = await receipt(ITEMS[6], '2026-11-01');
    const cancelled = await invoiceOf(gone.name!, '2026-11-10');
    await cancelled.cancel();
    t.equal(
      (await refused(() => draft(cancelled.name!)))?.details?.reason,
      'CANCELLED',
      'a cancelled invoice'
    );
    t.equal(
      (await refused(() => draft('PINV-NONE')))?.code,
      'NOT_FOUND',
      'no such invoice'
    );
    const sent = await receipt(ITEMS[7], '2026-11-01');
    const all = await invoiceOf(sent.name!, '2026-11-10');
    const back = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Sửa',
      date: day('2026-11-12'),
      returnAgainst: sent.name,
      items: [
        { item: ITEMS[7], location: 'Kho Sửa', quantity: -10, rate: 100000 },
      ],
    });
    await back.sync();
    await back.submit();
    t.equal(
      (await refused(() => draft(all.name!, '2026-11-20')))?.details?.reason,
      'NOTHING_LEFT',
      'nothing of it left on 3389'
    );
    await setPeriodLock(fyo, {
      lockDate: '2026-11-30',
      approverId: 'human-sua',
      approverKind: 'human',
      reason: 'synthetic lock for issue 221',
    });
    t.equal(
      (await refused(() => draft(i.name!, '2026-11-25')))?.details?.reason,
      'PERIOD_LOCKED',
      'a date in a closed period'
    );
    t.end();
  });

  test(`${method}, issue 221: the invoice can't be cancelled while a receipt return that took its discount stands`, async (t) => {
    const item = ITEMS[9];
    const held = async () => {
      const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['quantity', 'value'],
        filters: { item },
      })) as Record<string, string>[];
      return [
        rows.reduce((a, r) => a + Number(r.quantity), 0),
        rows.reduce((a, r) => a + Number(r.value), 0),
      ];
    };
    const r = await receipt(item, '2026-12-01');
    const i = await invoiceOf(r.name!, '2026-12-02', false);
    const back = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Sửa',
      date: day('2026-12-02'),
      returnAgainst: r.name,
      items: [{ item, location: 'Kho Sửa', quantity: -2, rate: 100000 }],
    });
    await back.sync();
    await back.submit();
    t.deepEqual(
      await gl(back.name!),
      { '3389': 180000, '1561': -180000 },
      'the return on the invoice’s day goes back at the net price'
    );
    const no = await refused(() => i.cancel());
    t.equal(
      no?.code,
      'RETURN_STANDS',
      `refused while the return stands: ${no?.message}`
    );
    t.ok(no?.message.includes(back.name!), 'it names the return');
    t.ok(
      no?.message.includes(
        'Have any goods on this invoice been sold or used since it was posted? If so, ask your accountant before cancelling it. Cancel the return first (and its debit note, if any), then cancel the invoice.'
      ),
      'it says what to do: the return first, then the invoice'
    );
    t.deepEqual(
      [i.cancelled, await held()],
      [false, [8, 720000]],
      'nothing moved: 8 held at 720,000'
    );
    await agree(t, 'refused');
    await back.cancel();
    await i.cancel();
    t.deepEqual(
      [(await ofReceipt(r.name!))?.open, await held()],
      ['1000000.00', [10, 1000000]],
      'return first, then the invoice: the receipt as it came, 1,000,000 on 3389 and in stock'
    );
    await agree(t, 'both cancelled');
    const after = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Sửa',
      date: day('2026-12-02'),
      returnAgainst: r.name,
      items: [{ item, location: 'Kho Sửa', quantity: -2, rate: 100000 }],
    });
    await after.sync();
    await after.submit();
    t.deepEqual(
      await gl(after.name!),
      { '3389': 200000, '1561': -200000 },
      'a return after the invoice is cancelled goes back at the full price'
    );
    await agree(t, 'returned after the cancel');

    const before = await receipt(item, '2026-12-03');
    const early = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Sửa',
      date: day('2026-12-04'),
      returnAgainst: before.name,
      items: [{ item, location: 'Kho Sửa', quantity: -2, rate: 100000 }],
    });
    await early.sync();
    await early.submit();
    const later = await invoiceOf(before.name!, '2026-12-05', false);
    t.equal(
      await refused(() => later.cancel()),
      null,
      'a return dated before the invoice went back at the full price: the cancel goes ahead'
    );
    await agree(t, 'a return before the invoice');
    const plain = await receipt(item, '2026-12-06');
    const unsplit = await invoiceOf(plain.name!, '2026-12-07');
    const plainBack = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Sửa',
      date: day('2026-12-08'),
      returnAgainst: plain.name,
      items: [{ item, location: 'Kho Sửa', quantity: -2, rate: 100000 }],
    });
    await plainBack.sync();
    await plainBack.submit();
    t.deepEqual(
      [await gl(plainBack.name!), await refused(() => unsplit.cancel())],
      [{ '3389': 200000, '1561': -200000 }, null],
      'an invoice posted before issue 221 (no split): its return went back at the full price, the cancel goes ahead'
    );
    await agree(t, 'an old invoice cancelled');
    t.end();
  });

  test(`${method}, issue 221: the correction can't be cancelled while a receipt return that took its discount stands`, async (t) => {
    const item = ITEMS[10];
    const held = async () => {
      const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['quantity', 'value'],
        filters: { item },
      })) as Record<string, string>[];
      return [
        rows.reduce((a, r) => a + Number(r.quantity), 0),
        rows.reduce((a, r) => a + Number(r.value), 0),
      ];
    };
    const r = await receipt(item, '2026-12-10');
    const i = await invoiceOf(r.name!, '2026-12-11');
    const made = await draft(i.name!, '2026-12-12');
    const je = await entry(made.journalEntry.name);
    await je.submit();
    t.deepEqual(
      await gl(je.name!),
      { '3389': 100000, '1561': -100000 },
      'the correction takes 100,000 off the goods'
    );
    const back = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC Sửa',
      date: day('2026-12-13'),
      returnAgainst: r.name,
      items: [{ item, location: 'Kho Sửa', quantity: -2, rate: 100000 }],
    });
    await back.sync();
    await back.submit();
    t.deepEqual(
      await gl(back.name!),
      { '3389': 180000, '1561': -180000 },
      'the return goes back at the net price'
    );
    const no = await refused(() => je.cancel());
    t.equal(
      no?.code,
      'RETURN_STANDS',
      `refused while the return stands: ${no?.message}`
    );
    t.ok(
      no?.message.includes(back.name!) &&
        no?.message.includes(
          'Cancel the return first (and its debit note, if any), then cancel the entry.'
        ),
      'it names the return and says what to do'
    );
    t.notOk(/sold or used since/.test(no?.message ?? ''), 'only for a bill');
    t.deepEqual(
      [je.cancelled, await held()],
      [false, [8, 720000]],
      'nothing moved: 8 held at 720,000'
    );
    await agree(t, 'correction refused');
    t.equal(
      (await refused(() => i.cancel()))?.code,
      'ALREADY_CORRECTED',
      'the invoice still can’t go under its correction'
    );
    await back.cancel();
    await je.cancel();
    t.deepEqual(
      [(await ofReceipt(r.name!))?.open, await held()],
      ['100000.00', [10, 1000000]],
      'return first, then the correction: the discount back on 3389, the goods at 1,000,000'
    );
    await agree(t, 'both cancelled');
    t.end();
  });

  test(`${method}: close`, async () => {
    await fyo.close();
  });
}
