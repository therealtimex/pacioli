/**
 * Pacioli (#63, lead core2-task r47): a receipt posted back-dated, before
 * outflows already posted, leaves them as posted, and later outflows cost
 * what the record leaves (FIFO). Each outflow records the lots it took
 * (`StockLedgerEntry.lots`) and is replayed by them.
 *
 * Before #63 the replay took a posted outflow's units from the head, which
 * a back-dated receipt had changed, and put the difference on one layer:
 * it went below zero, the next shipment posted a negative cost (COGS −98),
 * and the stock ledger hid it (it stored abs()).
 *
 * - FIFO: the four-step repro; the same not back-dated (unchanged); a
 *   material issue, a transfer and a manufacture record their lots (not a
 *   transfer's or a manufacture's inward side); an outflow posted before
 *   #63 (no lots) is replayed from the head with the difference spread by
 *   value, never negative; a shipment back-dated before a later-dated one
 *   takes only what that one's record leaves.
 * - Moving average: unchanged (it reads totals, not layers).
 * - The backstop: an outflow whose cost would be negative is refused,
 *   nothing posted.
 *
 * Synthetic US companies; all names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { assertOutflowsPostable } from 'models/inventory/valuation';
import { booksProblems, exemptBooksRule } from 'tests/booksSound';
import { closeTestFyo, getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const day = (d: string) => new Date(`2026-${d}T00:00:00`);

async function company(fyo: Fyo, method: string, items: string[]) {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: `Backdated ${method} Co`,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const settings = await fyo.doc.getDoc('InventorySettings');
  await settings.set('valuationMethod', method);
  await settings.sync();
  await fyo.doc
    .getNewDoc('Party', { name: 'BD Supplier', role: 'Supplier' })
    .sync();
  await fyo.doc
    .getNewDoc('Party', { name: 'BD Customer', role: 'Customer' })
    .sync();
  for (const name of items) {
    await fyo.doc
      .getNewDoc('Item', { name, rate: 1, for: 'Both', trackItem: true })
      .sync();
  }
  for (const name of ['Kho A', 'Kho B']) {
    await fyo.doc.getNewDoc('Location', { name }).sync();
  }
}

async function post(
  fyo: Fyo,
  schemaName: string,
  values: Any,
  items: Any[]
): Promise<Doc> {
  const doc = fyo.doc.getNewDoc(schemaName, values);
  for (const i of items) await doc.append('items', { ...i });
  await doc.sync();
  await doc.submit();
  return doc;
}
const receipt = (fyo: Fyo, item: string, d: string, q: number, rate: number) =>
  post(fyo, 'PurchaseReceipt', { party: 'BD Supplier', date: day(d) }, [
    { item, location: 'Kho A', quantity: q, rate: fyo.pesa(rate) },
  ]);
const ship = (fyo: Fyo, item: string, d: string, q: number) =>
  post(fyo, 'Shipment', { party: 'BD Customer', date: day(d) }, [
    { item, location: 'Kho A', quantity: q, rate: fyo.pesa(1) },
  ]);

/** The document's stock ledger rows (value, lots, location, quantity). */
const sle = async (fyo: Fyo, name: string) =>
  (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name', 'location', 'quantity', 'value', 'lots'],
    filters: { referenceName: name },
  })) as Any[];
const valueOf = async (fyo: Fyo, name: string) =>
  (await sle(fyo, name)).reduce((a, r) => a + Number(r.value), 0);
/** Stock In Hand's movement for the document (debit − credit). */
const stockMove = async (fyo: Fyo, name: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Any[]
  )
    .filter((r) => r.account === 'Stock In Hand')
    .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

/* ------------------------------------------------------------------ */
/* FIFO                                                                 */
/* ------------------------------------------------------------------ */

const fifo = getTestFyo();
test('FIFO: setup', async () => {
  await company(fifo, 'FIFO', [
    'A1',
    'A2',
    'A3',
    'A4',
    'A5',
    'A5P',
    'A6',
    'A7',
    'A8',
    'A9',
    'A10',
    'A11',
    'A15',
    'FP1',
    'FP2',
  ]);
});

test('the repro: a receipt back-dated before a posted shipment; the next shipment costs 1, not −98', async (t) => {
  await receipt(fifo, 'A1', '03-01', 1, 100);
  const s1 = await ship(fifo, 'A1', '04-01', 1);
  t.equal(await valueOf(fifo, s1.name!), -100, 'S1 out at 100');
  t.ok((await sle(fifo, s1.name!))[0].lots, 'S1 records the lot it took');
  await receipt(fifo, 'A1', '02-01', 2, 1);
  const s2 = await ship(fifo, 'A1', '06-01', 1);
  t.equal(
    await valueOf(fifo, s2.name!),
    -1,
    'S2 out at 1 (the back-dated units)'
  );
  t.equal(
    round2(await stockMove(fifo, s2.name!)),
    -1,
    'its posting: Stock In Hand credited 1'
  );
  t.equal(await valueOf(fifo, s1.name!), -100, 'S1 unchanged');
  t.deepEqual(await booksProblems(fifo), [], 'the books are sound');
});

test('the same, not back-dated: unchanged (1 and 1)', async (t) => {
  await receipt(fifo, 'A2', '02-01', 2, 1);
  await receipt(fifo, 'A2', '03-01', 1, 100);
  const s1 = await ship(fifo, 'A2', '04-01', 1);
  const s2 = await ship(fifo, 'A2', '06-01', 1);
  t.deepEqual(
    [await valueOf(fifo, s1.name!), await valueOf(fifo, s2.name!)],
    [-1, -1],
    'FIFO: both from the first receipt'
  );
  t.equal(round2(await stockMove(fifo, s2.name!)), -1, 'posted as stored');
});

test('fallback (i): a material issue records its lots and is replayed by them', async (t) => {
  await receipt(fifo, 'A3', '03-01', 1, 100);
  const i1 = await post(
    fifo,
    'StockMovement',
    { movementType: 'MaterialIssue', date: day('04-01') },
    [{ item: 'A3', fromLocation: 'Kho A', quantity: 1, rate: fifo.pesa(1) }]
  );
  t.ok((await sle(fifo, i1.name!))[0].lots, 'the issue records its lot');
  await receipt(fifo, 'A3', '02-01', 2, 1);
  const i2 = await post(
    fifo,
    'StockMovement',
    { movementType: 'MaterialIssue', date: day('06-01') },
    [{ item: 'A3', fromLocation: 'Kho A', quantity: 1, rate: fifo.pesa(1) }]
  );
  t.equal(await valueOf(fifo, i2.name!), -1, 'the next issue out at 1');
  t.equal(round2(await stockMove(fifo, i2.name!)), -1, 'posted at 1');
});

test("fallback (i): a transfer records its lots on the 'from' side only", async (t) => {
  await receipt(fifo, 'A4', '03-01', 1, 100);
  const tr = await post(
    fifo,
    'StockMovement',
    { movementType: 'MaterialTransfer', date: day('04-01') },
    [
      {
        item: 'A4',
        fromLocation: 'Kho A',
        toLocation: 'Kho B',
        quantity: 1,
        rate: fifo.pesa(1),
      },
    ]
  );
  const rows = await sle(fifo, tr.name!);
  const from = rows.find((r) => r.location === 'Kho A');
  const to = rows.find((r) => r.location === 'Kho B');
  t.ok(from?.lots, "the 'from' side records its lot");
  t.notOk(to?.lots, "the 'to' side records none");
  await receipt(fifo, 'A4', '02-01', 2, 1);
  const s = await ship(fifo, 'A4', '06-01', 1);
  t.equal(await valueOf(fifo, s.name!), -1, 'a shipment from Kho A out at 1');
});

test('fallback (i): a manufacture records lots on its consumed lines only', async (t) => {
  await receipt(fifo, 'A5', '03-01', 1, 100);
  const m = await post(
    fifo,
    'StockMovement',
    { movementType: 'Manufacture', date: day('04-01') },
    [
      { item: 'A5', fromLocation: 'Kho A', quantity: 1, rate: fifo.pesa(1) },
      { item: 'A5P', toLocation: 'Kho A', quantity: 1, rate: fifo.pesa(1) },
    ]
  );
  const rows = await sle(fifo, m.name!);
  t.ok(
    rows.find((r) => Number(r.quantity) < 0)?.lots,
    'the consumed line records its lot'
  );
  t.notOk(
    rows.find((r) => Number(r.quantity) > 0)?.lots,
    'the produced line records none'
  );
  await receipt(fifo, 'A5', '02-01', 2, 1);
  const s = await ship(fifo, 'A5', '06-01', 1);
  t.equal(await valueOf(fifo, s.name!), -1, 'the part out at 1');
});

test('an outflow posted before #63 (no lots): from the head, the difference spread by value, never negative', async (t) => {
  await receipt(fifo, 'A6', '03-01', 1, 100);
  const s1 = await ship(fifo, 'A6', '04-01', 1);
  // As it was stored before #63: no lots.
  for (const r of await sle(fifo, s1.name!)) {
    await fifo.db.update('StockLedgerEntry', { name: r.name, lots: null });
  }
  await receipt(fifo, 'A6', '02-01', 2, 1);
  const s2 = await ship(fifo, 'A6', '06-01', 1);
  // Head: the back-dated layer (2 @ 1) gives S1 one unit worth 1 for its
  // stored 100; −99 spread by value over what's left (1.00 and 100.00):
  // −0.98 and −98.02, so S2 takes the head's 0.02.
  t.equal(await valueOf(fifo, s2.name!), -0.02, 'S2 out at 0.02: not negative');
  t.equal(round2(await stockMove(fifo, s2.name!)), -0.02, 'posted as stored');
  t.deepEqual(await booksProblems(fifo), [], 'the books are sound');
});

test("a shipment back-dated before a later-dated one takes only what that one's record leaves", async (t) => {
  await receipt(fifo, 'A7', '03-15', 4, 10);
  await receipt(fifo, 'A7', '07-04', 3, 20);
  await ship(fifo, 'A7', '11-03', 1); // 10, from the first receipt
  const s3 = await ship(fifo, 'A7', '12-08', 1); // 10, its lot recorded
  // Back-dated before s3: of the first receipt's 3 left, s3 holds 1.
  const s4 = await ship(fifo, 'A7', '11-22', 3);
  t.equal(await valueOf(fifo, s4.name!), -40, 'S4: 2 × 10 and 1 × 20');
  t.equal(await valueOf(fifo, s3.name!), -10, 'S3 unchanged');
  const s5 = await ship(fifo, 'A7', '12-30', 1);
  t.equal(await valueOf(fifo, s5.name!), -20, 'then the second receipt: 20');
  t.deepEqual(await booksProblems(fifo), [], 'the books are sound');
});

test('two lines of one item in a document: the rounding stays as before #63 (3.33, then 3.34)', async (t) => {
  // 3 units worth 10.00; another layer behind them.
  await receipt(fifo, 'A8', '01-10', 3, 3.3333);
  await receipt(fifo, 'A8', '01-20', 1, 100);
  const s = await post(
    fifo,
    'Shipment',
    { party: 'BD Customer', date: day('02-01') },
    [
      { item: 'A8', location: 'Kho A', quantity: 1, rate: fifo.pesa(1) },
      { item: 'A8', location: 'Kho A', quantity: 1, rate: fifo.pesa(1) },
    ]
  );
  const values = (await sle(fifo, s.name!))
    .map((r) => Number(r.value))
    .sort((a, b) => b - a);
  // The first line's residue (10/3 − 3.33) stays on the layer it took
  // from, so the second line takes half of 6.67: 3.335, rounded 3.34.
  t.deepEqual(values, [-3.33, -3.34], 'the lines out at 3.33 and 3.34');
});

test('lead r52 (c): a shipment back-dated before a later-dated one that holds the stock there by its record is refused, naming it and the way out', async (t) => {
  await receipt(fifo, 'A9', '06-08', 3, 20);
  const later = await ship(fifo, 'A9', '11-28', 3); // records all 3
  await receipt(fifo, 'A9', '10-25', 1, 77);
  await receipt(fifo, 'A9', '10-30', 3, 66);
  const count = async () =>
    (await fifo.db.getAllRaw('StockLedgerEntry', { fields: ['name'] })).length +
    (await fifo.db.getAllRaw('AccountingLedgerEntry', { fields: ['name'] }))
      .length;
  const before = await count();
  // As at 24 October only the 8 June units are there, all held by the
  // 28 November shipment's record.
  let message = 'posted';
  try {
    await ship(fifo, 'A9', '10-24', 2);
  } catch (e) {
    message = String((e as Error).message);
  }
  t.ok(
    message.includes('2 of A9 out of Kho A on 2026-10-24') &&
      message.includes(later.name!) &&
      message.includes('2 short'),
    `refused, naming the item, location, date, the later shipment and what's short: ${message}`
  );
  t.ok(
    message.includes('Date it on or after 2026-10-30') &&
      message.includes(`cancel and re-post Shipment ${later.name!}`),
    'and the way out: the date later receipts cover it, or re-posting the later one'
  );
  t.equal(await count(), before, 'no stock ledger or ledger row written');
  t.equal(
    await valueOf(fifo, later.name!),
    -60,
    'the later shipment unchanged'
  );
  const dated = await ship(fifo, 'A9', '10-30', 2);
  t.equal(
    await valueOf(fifo, dated.name!),
    -143,
    'dated 30 October instead: 1 × 77 + 1 × 66'
  );
  t.deepEqual(await booksProblems(fifo), [], 'the books are sound');
});

test('lead r52: a later outflow posted before #63 (no lots) holds nothing: the back-dated one takes the stock', async (t) => {
  await receipt(fifo, 'A10', '06-08', 3, 20);
  const later = await ship(fifo, 'A10', '11-28', 3);
  for (const r of await sle(fifo, later.name!)) {
    await fifo.db.update('StockLedgerEntry', { name: r.name, lots: null });
  }
  await receipt(fifo, 'A10', '10-30', 3, 66);
  const back = await ship(fifo, 'A10', '10-24', 2);
  t.equal(await valueOf(fifo, back.name!), -40, 'out at 2 × 20, not refused');
  t.deepEqual(await booksProblems(fifo), [], 'the books are sound');
});

test("a held record whose layer moved since (an older outflow's fallback C): its difference is spread too, not put on one layer", async (t) => {
  await receipt(fifo, 'A11', '01-02', 1, 100);
  await receipt(fifo, 'A11', '01-03', 1, 1);
  await receipt(fifo, 'A11', '01-04', 1, 10);
  const s1 = await ship(fifo, 'A11', '02-01', 1); // 100
  await ship(fifo, 'A11', '03-01', 1); // 1, records the 01-03 lot
  // S1 as posted before #63 (no lots), then a receipt back-dated to 01-01.
  for (const r of await sle(fifo, s1.name!)) {
    await fifo.db.update('StockLedgerEntry', { name: r.name, lots: null });
  }
  await receipt(fifo, 'A11', '01-01', 1, 50);
  // Replay: S1 (no lots) takes the head, 01-01's 50, for its stored 100;
  // −50 spread by value over 100 / 1 / 10: 54.95 / 0.55 / 5.50. S2 then
  // takes its lot (0.55 now) for its stored 1: −0.45, spread over 54.95 and
  // 5.50: 54.54 and 5.46. The next unit takes the head: 54.54.
  const s3 = await ship(fifo, 'A11', '04-01', 1);
  t.equal(await valueOf(fifo, s3.name!), -54.54, 'out at 54.54');
  t.deepEqual(await booksProblems(fifo), [], 'the books are sound');
});

test("verifier-2 r63 note 1: two 1-unit lines from one lot aren't one line's copies: each holds its own unit", async (t) => {
  await receipt(fifo, 'A15', '03-01', 3, 10);
  await receipt(fifo, 'A15', '03-02', 3, 20);
  // Two lines of 1 from the first receipt: two rows, each [{PREC, 1}].
  const a = await post(
    fifo,
    'Shipment',
    { party: 'BD Customer', date: day('04-01') },
    [
      { item: 'A15', location: 'Kho A', quantity: 1, rate: fifo.pesa(1) },
      { item: 'A15', location: 'Kho A', quantity: 1, rate: fifo.pesa(1) },
    ]
  );
  t.equal(await valueOf(fifo, a.name!), -20, 'A: 1 + 1 of the 10-layer');
  // Back-dated: 2 of the 10-layer held by A, 1 unheld; then the 20-layer.
  const b = await ship(fifo, 'A15', '03-10', 2);
  t.equal(
    await valueOf(fifo, b.name!),
    -30,
    'B: 1 × 10 + 1 × 20, a held unit not taken twice'
  );
  t.deepEqual(await booksProblems(fifo), [], 'the books are sound');
});

test('lead r54, the FIFO controls: P1 costs 50 (the first receipt); P2 is refused (c)', async (t) => {
  await receipt(fifo, 'FP1', '01-10', 10, 10);
  await receipt(fifo, 'FP1', '01-20', 10, 30);
  await ship(fifo, 'FP1', '03-01', 5);
  const back = await ship(fifo, 'FP1', '02-01', 5);
  t.equal(
    await valueOf(fifo, back.name!),
    -50,
    'P1: 5 of the first receipt, 50'
  );
  await receipt(fifo, 'FP2', '01-10', 10, 10);
  await receipt(fifo, 'FP2', '04-01', 10, 20);
  const later = await ship(fifo, 'FP2', '05-01', 10);
  let message = 'posted';
  try {
    await ship(fifo, 'FP2', '03-01', 5);
  } catch (e) {
    message = String((e as Error).message);
  }
  t.ok(
    message.includes(later.name!) &&
      message.includes('Date it on or after 2026-04-01'),
    `P2: refused, naming ${later.name} and 1 April (${message.slice(0, 80)})`
  );
});

test('lead r56: assertOutflowsPostable throws as posting would, writes nothing, and is a no-op off stock documents', async (t) => {
  const count = async (f: Fyo) =>
    (await f.db.getAllRaw('StockLedgerEntry', { fields: ['name'] })).length +
    (await f.db.getAllRaw('AccountingLedgerEntry', { fields: ['name'] }))
      .length;
  // FIFO: P2's back-dated shipment, saved as a draft (a preview never refuses).
  const draft = fifo.doc.getNewDoc('Shipment', {
    party: 'BD Customer',
    date: day('03-01'),
  });
  await draft.append('items', {
    item: 'FP2',
    location: 'Kho A',
    quantity: 5,
    rate: fifo.pesa(1),
  });
  await draft.sync();
  const before = [
    await count(fifo),
    JSON.stringify(draft.getValidDict(false, true)),
  ];
  let message = 'passed';
  try {
    await assertOutflowsPostable(draft);
  } catch (e) {
    message = String((e as Error).message);
  }
  t.ok(
    /already used by later outflows/.test(message),
    `FIFO, (c): it throws (${message.slice(0, 60)})`
  );
  t.deepEqual(
    [await count(fifo), JSON.stringify(draft.getValidDict(false, true))],
    before,
    'no ledger or stock row written; the draft unchanged'
  );
  t.notOk(draft.submitted, 'still a draft');
  // Not a stock document: nothing to do.
  const je = fifo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: day('03-01'),
  });
  t.equal(
    await assertOutflowsPostable(je).then(
      () => 'passed',
      (e) => String(e)
    ),
    'passed',
    'a journal entry: a no-op'
  );
});

/* verifier-2 r62: serial numbers, one stock ledger row per unit. */
const serialItem = async (name: string, count: number) => {
  await fifo.doc
    .getNewDoc('Item', {
      name,
      rate: 1,
      for: 'Both',
      trackItem: true,
      hasSerialNumber: true,
    })
    .sync();
  const serials = Array.from({ length: count }, (_, i) => `${name}-${i + 1}`);
  for (const sn of serials) {
    await fifo.doc.getNewDoc('SerialNumber', { name: sn, item: name }).sync();
  }
  return serials;
};
const serialLine = (item: string, serials: string[], rate: number) => ({
  item,
  location: 'Kho A',
  quantity: serials.length,
  rate: fifo.pesa(rate),
  serialNumber: serials.join('\n'),
});
const serialReceipt = (
  item: string,
  d: string,
  serials: string[],
  rate: number
) =>
  post(fifo, 'PurchaseReceipt', { party: 'BD Supplier', date: day(d) }, [
    serialLine(item, serials, rate),
  ]);
const serialShip = (item: string, d: string, serials: string[]) =>
  post(fifo, 'Shipment', { party: 'BD Customer', date: day(d) }, [
    serialLine(item, serials, 1),
  ]);
const lotsTotal = (rows: Any[]) =>
  rows.map((r) =>
    (JSON.parse(String(r.lots ?? '[]')) as { quantity: number }[]).reduce(
      (a, l) => a + l.quantity,
      0
    )
  );

test("verifier-2 r62 case a: a serial shipment's rows each record their own unit; a back-dated one over the unheld units posts", async (t) => {
  const sn = await serialItem('A12', 6);
  await serialReceipt('A12', '03-01', sn, 10);
  const later = await serialShip('A12', '04-01', sn.slice(0, 3));
  const rows = await sle(fifo, later.name!);
  t.deepEqual(
    lotsTotal(rows),
    [1, 1, 1],
    "each of its 3 rows records 1 unit's lot"
  );
  const back = await serialShip('A12', '03-10', sn.slice(3, 5));
  t.equal(
    await valueOf(fifo, back.name!),
    -20,
    '3 unheld at 03-10: posts at 2 × 10, not refused'
  );
  t.deepEqual(await booksProblems(fifo), [], 'the books are sound');
});

test('verifier-2 r62 case b: a back-dated serial shipment costs from the first receipt (FIFO), 2 × 10', async (t) => {
  const sn = await serialItem('A13', 12);
  await serialReceipt('A13', '05-01', sn.slice(0, 6), 10);
  await serialReceipt('A13', '05-02', sn.slice(6), 20);
  await serialShip('A13', '06-01', sn.slice(0, 3));
  const back = await serialShip('A13', '05-10', sn.slice(3, 5));
  t.equal(await valueOf(fifo, back.name!), -20, '2 × 10, not 2 × 20');
  t.deepEqual(
    lotsTotal(await sle(fifo, back.name!)),
    [1, 1],
    'its own rows: 1 unit each'
  );
});

test("verifier-2 r62: rows stored before (each with the whole line's lots) are read as their own units", async (t) => {
  const sn = await serialItem('A14', 12);
  await serialReceipt('A14', '05-01', sn.slice(0, 6), 10);
  await serialReceipt('A14', '05-02', sn.slice(6), 20);
  const later = await serialShip('A14', '06-01', sn.slice(0, 3));
  // As stored before: every row the whole line's lots.
  const rows = await sle(fifo, later.name!);
  const whole = JSON.stringify(
    rows
      .flatMap((r) => JSON.parse(String(r.lots)) as Any[])
      .reduce((a: Any[], l: Any) => {
        const t = a.find((x) => x.source === l.source);
        if (t) t.quantity += l.quantity;
        else a.push({ ...l });
        return a;
      }, [])
  );
  for (const r of rows) {
    await fifo.db.update('StockLedgerEntry', { name: r.name, lots: whole });
  }
  t.deepEqual(
    lotsTotal(await sle(fifo, later.name!)),
    [3, 3, 3],
    "each row now holds the line's 3"
  );
  const back = await serialShip('A14', '05-10', sn.slice(3, 5));
  t.equal(
    await valueOf(fifo, back.name!),
    -20,
    'still 2 × 10: the 3 held are counted once'
  );
  t.deepEqual(await booksProblems(fifo), [], 'the books are sound');
});

closeTestFyo(fifo, `${__filename}-fifo`);

/* ------------------------------------------------------------------ */
/* Moving average                                                       */
/* ------------------------------------------------------------------ */

const ma = getTestFyo();
test('moving average: setup', async () => {
  await company(ma, 'MovingAverage', ['M1', 'MP1', 'MP2']);
});

test('moving average: the repro is unchanged (it reads totals): 1.00', async (t) => {
  await receipt(ma, 'M1', '03-01', 1, 100);
  const s1 = await ship(ma, 'M1', '04-01', 1);
  t.equal(await valueOf(ma, s1.name!), -100, 'S1 out at 100');
  await receipt(ma, 'M1', '02-01', 2, 1);
  const s2 = await ship(ma, 'M1', '06-01', 1);
  t.equal(await valueOf(ma, s2.name!), -1, 'S2 out at the average left, 1.00');
  t.deepEqual(await booksProblems(ma), [], 'the books are sound');
});

test('lead r54 P1: moving average has no unit identity: a back-dated shipment costs the average at its date (100), nothing held', async (t) => {
  await receipt(ma, 'MP1', '01-10', 10, 10);
  await receipt(ma, 'MP1', '01-20', 10, 30);
  await ship(ma, 'MP1', '03-01', 5);
  const back = await ship(ma, 'MP1', '02-01', 5);
  t.equal(
    await valueOf(ma, back.name!),
    -100,
    'the average at 1 Feb, 20: 5 × 20 = 100'
  );
  const left = (
    (await ma.db.getAllRaw('StockLedgerEntry', {
      fields: ['quantity', 'value'],
      filters: { item: 'MP1' },
    })) as Any[]
  ).reduce(
    (a, r) => [a[0] + Number(r.quantity), a[1] + Number(r.value)],
    [0, 0]
  );
  t.deepEqual(left, [10, 200], 'the 10 left are worth 200');
  t.deepEqual(await booksProblems(ma), [], 'the books are sound');
});

test('lead r54 P2: under moving average a back-dated shipment over stock a later one took posts (50); (c) is FIFO only', async (t) => {
  await receipt(ma, 'MP2', '01-10', 10, 10);
  await receipt(ma, 'MP2', '04-01', 10, 20);
  await ship(ma, 'MP2', '05-01', 10);
  const back = await ship(ma, 'MP2', '03-01', 5);
  t.equal(
    await valueOf(ma, back.name!),
    -50,
    'the average at 1 Mar, 10: 50, posted'
  );
  t.deepEqual(await booksProblems(ma), [], 'the books are sound');
});

test('lead r56: assertOutflowsPostable under moving average: nothing held, it passes', async (t) => {
  // P2's item: the 1 May shipment took all of 10 January's lot by its
  // record; a draft back-dated to 15 February would be (c) under FIFO.
  const maDraft = ma.doc.getNewDoc('Shipment', {
    party: 'BD Customer',
    date: day('02-15'),
  });
  await maDraft.append('items', {
    item: 'MP2',
    location: 'Kho A',
    quantity: 2,
    rate: ma.pesa(1),
  });
  await maDraft.sync();
  t.equal(
    await assertOutflowsPostable(maDraft).then(
      () => 'passed',
      (e) => String(e)
    ),
    'passed',
    'moving average: it passes (the gate)'
  );
});

closeTestFyo(ma, `${__filename}-ma`);

/* ------------------------------------------------------------------ */
/* The backstop                                                         */
/* ------------------------------------------------------------------ */

const bad = getTestFyo();
exemptBooksRule(
  bad,
  'R5',
  "the backstop pin edits a shipment's stored stock value to −50 on purpose"
);
test('backstop: setup', async () => {
  await company(bad, 'FIFO', ['B1']);
});

test('backstop: an outflow whose cost would be negative is refused, nothing posted', async (t) => {
  await receipt(bad, 'B1', '02-01', 2, 1);
  const s1 = await ship(bad, 'B1', '04-01', 1);
  // A stock ledger whose stored value is wrong (here edited): the layer
  // left is worth −48.
  for (const r of await sle(bad, s1.name!)) {
    await bad.db.update('StockLedgerEntry', { name: r.name, value: -50 });
  }
  const count = async (schema: string) =>
    (await bad.db.getAllRaw(schema, { fields: ['name'] })).length;
  const before = [
    await count('StockLedgerEntry'),
    await count('AccountingLedgerEntry'),
  ];
  const s2 = bad.doc.getNewDoc('Shipment', {
    party: 'BD Customer',
    date: day('06-01'),
  });
  await s2.append('items', {
    item: 'B1',
    location: 'Kho A',
    quantity: 1,
    rate: bad.pesa(1),
  });
  let message = 'posted';
  try {
    // Refused when its values are worked out: at save already.
    await s2.sync();
    await s2.submit();
  } catch (e) {
    message = String((e as Error).message);
  }
  t.ok(/less than nothing/.test(message), `refused: ${message.slice(0, 120)}`);
  t.ok(
    message.includes('B1') && message.includes('Kho A'),
    'naming the item and the location'
  );
  t.notOk(s2.submitted, 'not submitted');
  t.deepEqual(
    [await count('StockLedgerEntry'), await count('AccountingLedgerEntry')],
    before,
    'no stock ledger or ledger row written'
  );
});

closeTestFyo(bad, `${__filename}-backstop`);
