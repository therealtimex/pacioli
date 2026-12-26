/**
 * Issue 221 (verdict v26 S1): under moving average, a receipt return from a
 * receipt whose invoice took its discount before tax off the goods goes
 * back at the receipt's rate less that discount per unit, the price its
 * debit note clears: never at 0 when the receipt's own units already left,
 * and never at the full price when the invoice found them gone (h = 0).
 * Synthetic names.
 */
import { invokeAgentTool } from 'agent-tools/invoke';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { stockValueTie } from 'models/inventory/stockReads';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

const day = (d: string) => new Date(`${d}T00:00:00`);
let fyo: Fyo;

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
): Promise<Doc> {
  const doc = fyo.doc.getNewDoc(schemaName, head);
  for (const r of rows) await doc.append('items', r);
  await doc.sync();
  await doc.submit();
  return doc;
}

/** A document's ledger rows by account number, debit positive. */
async function gl(name: string): Promise<Record<string, number>> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Record<string, string>[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = String(await fyo.getValue('Account', r.account, 'accountNumber'));
    out[k] = (out[k] ?? 0) + Number(r.debit) - Number(r.credit);
  }
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

async function stock(): Promise<[number, number]> {
  const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['value', 'quantity'],
    filters: { item: 'HB' },
  })) as Record<string, string>[];
  return [
    rows.reduce((a, r) => a + Number(r.quantity), 0),
    rows.reduce((a, r) => a + Number(r.value), 0),
  ];
}

async function company(name: string) {
  fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: name,
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc
    .getNewDoc('Item', {
      name: 'HB',
      rate: 100000,
      for: 'Both',
      trackItem: true,
      incomeAccount: await accountOf('5111'),
    })
    .sync();
  await fyo.doc.getNewDoc('Location', { name: 'Kho B' }).sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'NCC B',
      role: 'Supplier',
      defaultAccount: await accountOf('331'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'KH B',
      role: 'Customer',
      defaultAccount: await accountOf('131'),
    })
    .sync();
  await (
    await fyo.doc.getDoc('InventorySettings')
  ).setAndSync('valuationMethod', 'MovingAverage');
  await fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: await accountOf('711'),
  });
}

const row = (q: number) => [
  { item: 'HB', location: 'Kho B', quantity: q, rate: 100000 },
];

/**
 * The invoice made from `receipt`, `percent` off before tax; `old` posts it
 * as before issue 221, with no split, for a correction to clear.
 */
async function invoiceOf(
  receipt: string,
  date: string,
  percent = 10,
  old = false
): Promise<Invoice> {
  const d = await draftInvoiceFromStockTransfer(fyo, {
    transferType: 'PurchaseReceipt',
    transfer: receipt,
    date,
  });
  const i = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
  await (i.items as Doc[])[0].set('itemDiscountPercent', percent);
  await i.sync();
  if (old) {
    const before = i.beforeSubmit.bind(i);
    i.beforeSubmit = async () => {
      await before();
      (i as unknown as { _receiptParts: unknown[] })._receiptParts = [];
    };
  }
  await i.submit();
  return i;
}

/** Return `quantity` of `receipt` on `on` and send its debit note the next day. */
async function sendBack(
  receipt: string,
  invoice: Invoice,
  quantity = 2,
  on = '2026-02-05'
) {
  const back = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'NCC B',
    date: day(on),
    returnAgainst: receipt,
    items: row(-quantity),
  });
  await back.sync();
  await back.submit();
  const note = withReturnReason((await invoice.getReturnDoc()) as Invoice);
  const next = new Date(day(on).getTime() + 86400000);
  await note.set('date', next);
  await (note.items as Doc[])[0].set('quantity', -quantity);
  await note.sync();
  await note.submit();
  return { back: back.name!, note: note.name! };
}

/** What `names` left on 3389 together. */
async function left3389(names: string[]): Promise<number> {
  let sum = 0;
  for (const n of names) sum += (await gl(n))['3389'] ?? 0;
  return sum;
}

test('moving average: a lowered lot whose units left in lot order goes back at the net price, not 0', async (t) => {
  await company('Công ty Thử Trả Một');
  const a = await post(
    'PurchaseReceipt',
    { party: 'NCC B', date: day('2026-02-01') },
    row(10)
  );
  const i = await invoiceOf(a.name!, '2026-02-02');
  t.deepEqual(
    await gl(i.name!),
    { '3389': 1000000, '1561': -100000, '331': -900000 },
    'all 10 in stock: the discount off 1561'
  );
  await post(
    'PurchaseReceipt',
    { party: 'NCC B', date: day('2026-02-03') },
    row(10)
  );
  await post('Shipment', { party: 'KH B', date: day('2026-02-04') }, [
    { item: 'HB', location: 'Kho B', quantity: 10, rate: 150000 },
  ]);
  const { back, note } = await sendBack(a.name!, i);
  t.deepEqual(
    await gl(back),
    { '3389': 180000, '1561': -180000 },
    'the 2 go back at 90,000 each, what the debit note clears'
  );
  t.deepEqual(await gl(note), { '3389': -180000, '331': 180000 });
  t.equal(
    await left3389([a.name!, i.name!, back, note]),
    0,
    'nothing of receipt A is left on 3389'
  );
  t.deepEqual(
    await stock(),
    [8, 770000],
    '8 left: A’s 900,000 + B’s 1,000,000 − 950,000 shipped − 180,000'
  );
  const again = await sendBack(a.name!, i, 2, '2026-02-08');
  t.deepEqual(
    await gl(again.back),
    { '3389': 180000, '1561': -180000 },
    'a second return after the first debit note: still 90,000 each, the note does not count as an invoice'
  );
  t.equal(
    await left3389([a.name!, i.name!, back, note, again.back, again.note]),
    0,
    'nothing of receipt A is left on 3389 after both'
  );
  t.deepEqual(await stock(), [6, 590000], '770,000 − 180,000');
  t.ok((await stockValueTie(fyo, '2026-12-31')).ties, 'stock ties to 1561');
  await fyo.close();
  t.end();
});

test('moving average: the invoice found the lot gone (h = 0), the return still goes back at the net price', async (t) => {
  await company('Công ty Thử Trả Hai');
  const a = await post(
    'PurchaseReceipt',
    { party: 'NCC B', date: day('2026-02-01') },
    row(10)
  );
  const sale = await post(
    'Shipment',
    { party: 'KH B', date: day('2026-02-01') },
    [{ item: 'HB', location: 'Kho B', quantity: 10, rate: 150000 }]
  );
  const i = await invoiceOf(a.name!, '2026-02-02');
  t.deepEqual(
    await gl(i.name!),
    { '3389': 1000000, '632': -100000, '331': -900000 },
    'all 10 gone: the discount off 632'
  );
  await post(
    'PurchaseReceipt',
    { party: 'NCC B', date: day('2026-02-03') },
    row(10)
  );
  // Issue 404: receipt A's goods had all gone when these came in. Up to
  // 0.4.67 that posted, and left 8 at 102,500 each, more than any had cost.
  const why = await sendBack(a.name!, i).then(
    () => 'posted',
    (e: Error) => e.message
  );
  t.ok(/none of them came with that receipt/.test(why), why);
  t.deepEqual(await stock(), [10, 1000000], 'nothing moved');
  await post(
    'Shipment',
    {
      party: 'KH B',
      date: day('2026-02-04'),
      returnAgainst: sale.name!,
    },
    [{ item: 'HB', location: 'Kho B', quantity: -2, rate: 150000 }]
  );
  const { back, note } = await sendBack(a.name!, i);
  t.deepEqual(
    await gl(back),
    { '3389': 180000, '1561': -180000 },
    'not the full 200,000: the discount is off the goods'
  );
  t.deepEqual(await gl(note), { '3389': -180000, '331': 180000 });
  t.equal(
    await left3389([a.name!, i.name!, back, note]),
    0,
    'nothing of receipt A is left on 3389'
  );
  t.deepEqual(await stock(), [10, 1000000], 'as they were');
  t.ok((await stockValueTie(fyo, '2026-12-31')).ties, 'stock ties to 1561');
  await fyo.close();
  t.end();
});

test('moving average: the stock check takes the net price, so a return the net price fits is not refused', async (t) => {
  await company('Công ty Thử Trả Ba');
  const a = await post(
    'PurchaseReceipt',
    { party: 'NCC B', date: day('2026-02-01') },
    row(10)
  );
  const i = await invoiceOf(a.name!, '2026-02-02', 50);
  t.deepEqual(
    await gl(i.name!),
    { '3389': 1000000, '1561': -500000, '331': -500000 },
    'half off, all 10 in stock'
  );
  await post(
    'PurchaseReceipt',
    { party: 'NCC B', date: day('2026-02-03') },
    row(10)
  );
  await post('Shipment', { party: 'KH B', date: day('2026-02-04') }, [
    { item: 'HB', location: 'Kho B', quantity: 12, rate: 150000 },
  ]);
  t.deepEqual(await stock(), [8, 600000], '1,500,000 at 75,000: 8 left');
  const { back, note } = await sendBack(a.name!, i, 7);
  t.deepEqual(
    await gl(back),
    // Issue 404: the last unit stays at 100,000, the dearest it was bought at,
    // not at 250,000; the 12 sold cost 1,050,000 = 1,500,000 − 350,000 − it.
    { '3389': 350000, '1561': -500000, '632': 150000 },
    '7 at 50,000 is 350,000, under the 600,000 held (at the receipt’s 100,000 it would be 700,000, more than held)'
  );
  t.equal(await left3389([a.name!, i.name!, back, note]), 0);
  t.deepEqual(await stock(), [1, 100000]);
  t.ok((await stockValueTie(fyo, '2026-12-31')).ties, 'stock ties to 1561');
  await fyo.close();
  t.end();
});

test('moving average: a return dated before the invoice goes back at the full price', async (t) => {
  await company('Công ty Thử Trả Bốn');
  const a = await post(
    'PurchaseReceipt',
    { party: 'NCC B', date: day('2026-02-01') },
    row(10)
  );
  const i = await invoiceOf(a.name!, '2026-02-10');
  const back = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'NCC B',
    date: day('2026-02-05'),
    returnAgainst: a.name,
    items: row(-2),
  });
  await back.sync();
  await back.submit();
  t.deepEqual(
    await gl(back.name!),
    { '3389': 200000, '1561': -200000 },
    'on 02-05 no invoice had taken a discount: 100,000 each'
  );
  t.ok((await stockValueTie(fyo, '2026-12-31')).ties, 'stock ties to 1561');
  t.ok(i.name);
  await fyo.close();
  t.end();
});

test('moving average: an old invoice cleared by its correction: the return goes back at the net price', async (t) => {
  await company('Công ty Thử Trả Năm');
  const a = await post(
    'PurchaseReceipt',
    { party: 'NCC B', date: day('2026-02-01') },
    row(10)
  );
  const i = await invoiceOf(a.name!, '2026-02-02', 10, true);
  t.equal(
    (await gl(i.name!))['1561'],
    undefined,
    'posted as before issue 221: no split'
  );
  const made = (
    await invokeAgentTool(fyo, 'draft_receipt_discount_correction', {
      idempotencyKey: 'tra-221-ma-1',
      agentId: 'agent-tra',
      reason: 'synthetic: issue 221 correction',
      invoice: i.name,
      date: '2026-02-03',
    })
  ).result as { journalEntry: { name: string } };
  await (await fyo.doc.getDoc('JournalEntry', made.journalEntry.name)).submit();
  t.deepEqual(
    await gl(made.journalEntry.name),
    { '3389': 100000, '1561': -100000 },
    'the correction takes the 100,000 off the goods'
  );
  const { back } = await sendBack(a.name!, i);
  t.deepEqual(
    await gl(back),
    { '3389': 180000, '1561': -180000 },
    'the corrected invoice counts: 90,000 each'
  );
  t.ok((await stockValueTie(fyo, '2026-12-31')).ties, 'stock ties to 1561');
  await fyo.close();
  t.end();
});
