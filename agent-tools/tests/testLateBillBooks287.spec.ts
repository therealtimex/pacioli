/**
 * Issues 287, 221 (task wo1): a supplier's bill that comes after some of its
 * goods were sold or issued. What it adds (VAT) or takes off (a discount) for
 * those is the cost of goods in S2b-DNSN, S2c-HKD and the settlement, not a
 * service bought or other spending, and the stock book of the period has the
 * whole price in what came in and what went out.
 *
 * By hand: 10 units at 100,000, 4 gone before the bill. With 10% VAT in the
 * cost each is 110,000: in 1,100,000, out 440,000, left 660,000. With 10% off,
 * 90,000: in 900,000, out 360,000, left 540,000.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Any, closeAll } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const AUGUST = { fromDate: '2026-08-01', toDate: '2026-08-31' };
const SEPTEMBER = { fromDate: '2026-09-01', toDate: '2026-09-30' };
const BILLS = {
  VAT: { line: {}, each: 110000, note: 'Thuế GTGT tính vào giá gốc' },
  discount: {
    line: { tax: null, itemDiscountPercent: 10 },
    each: 90000,
    note: 'Chiết khấu trên hóa đơn',
  },
};
const n = (v: unknown) => (v === '' ? null : Number(v));

/** The cost book's rows as kind, document, amount. */
const costs = async (g: Goods, book: string, period = AUGUST) => {
  const b = await g.read('get_accounting_book', { book, ...period });
  return {
    ties: b.checks.every((c: Any) => c.ties),
    rows: b.sections
      .filter((s: Any) => s.key.startsWith('cost|'))
      .flatMap((s: Any) =>
        s.rows
          .filter((r: Any) => r.reference)
          .map((r: Any) => [
            s.key.slice(5),
            r.reference.referenceName,
            n(r.cells.amount),
          ])
      ),
  };
};
/** The stock book's rows as document, in, out, on hand (values), note. */
const stock = async (g: Goods, period = AUGUST, book = 'VN-S2c-DNSN') => {
  const b = await g.read('get_accounting_book', { book, ...period });
  return {
    ties: b.checks.every((c: Any) => c.ties),
    sections: b.sections.map((s: Any) =>
      s.rows.map((r: Any) => [
        r.reference?.referenceName ?? r.kind,
        n(r.cells.inValue),
        n(r.cells.outValue),
        n(r.cells.balanceValue),
        ...(r.cells.note ? [r.cells.note] : []),
      ])
    ) as unknown[][][],
  };
};
const received = async (g: Goods, item: string, date = '2026-08-01') =>
  g.receive([{ item, quantity: 10, rate: 100000 }], date);

/** A bill, made by hand, for 5 of a receipt's units. */
const halfBill = async (g: Goods, r: Doc, item: string, date: string) =>
  (await g.post(
    'PurchaseInvoice',
    {
      party: 'NCC',
      date: day(date),
      account: g.acc('331'),
      backReference: r.name,
    },
    [
      {
        item,
        quantity: 5,
        rate: g.fyo.pesa(100000),
        account: g.acc('3389'),
        tax: 'VAT-10-IN',
      },
    ]
  )) as Invoice;

for (const method of METHODS)
  for (const kind of ['VAT', 'discount'] as const)
    for (const way of ['ship', 'issue'] as const)
      test(`${method}, ${kind}, ${way}: goods gone before the bill`, async (t) => {
        const { line, each, note } = BILLS[kind];
        const g = await goods(method, 2);
        const a = await g.item();
        const r = await received(g, a);
        const gone: Doc = await g[way](a, '2026-08-05', 4);
        const bill = await g.billOf(r, '2026-08-10', { [a]: line });
        const change = 10 * each - 1000000;
        const book = await costs(g, 'VN-S2b-DNSN');
        t.deepEqual(
          book.rows,
          [
            ['a', gone.name, 400000],
            ['a', bill.name, 0.4 * change],
          ],
          'both are the cost of goods'
        );
        t.ok(book.ties, 'the cost book ties');
        const { sections, ties } = await stock(g);
        t.deepEqual(sections, [
          [
            ['opening', null, null, 0],
            [r.name, 1000000, null, 1000000],
            [gone.name, null, 4 * each, 1000000 - 4 * each],
            [bill.name, change, null, 6 * each, note],
            ['total', 10 * each, 4 * each, null],
            ['priceDifference', null, 0, null],
            ['closing', null, null, 6 * each],
          ],
        ]);
        t.ok(ties, 'the stock book ties');
      });

for (const kind of ['VAT', 'discount'] as const)
  test(`a household, ${kind}: S2c-HKD, S2d-HKD and the settlement agree`, async (t) => {
    const { line, each } = BILLS[kind];
    const g = await goods('FIFO', 'household');
    const a = await g.item();
    const r = await received(g, a);
    await g.ship(a, '2026-08-05', 4);
    await g.billOf(r, '2026-08-10', { [a]: line });
    const book = await costs(g, 'VN-S2c-HKD');
    t.deepEqual([...new Set(book.rows.map((x: Any) => x[0]))], ['a']);
    const x = await g.read('get_household_income_settlement', { year: 2026 });
    t.equal(Number(x.codes['10a']), 4 * each, '[10a]');
    t.equal(Number(x.codes['10d']), 0, 'no service bought');
    const row = x.sectionB.rows.find((b: Any) => b.item === a);
    t.deepEqual(
      [row.in, row.out, row.closing].map(Number),
      [10 * each, 4 * each, 6 * each],
      'part B says the same'
    );
    const { sections, ties } = await stock(g, AUGUST, 'VN-S2d-HKD');
    t.deepEqual(sections[0].slice(-3), [
      ['total', 10 * each, 4 * each, null],
      ['priceDifference', null, 0, null],
      ['closing', null, null, 6 * each],
    ]);
    t.ok(ties);
  });

// Goods on the 1st, some sold on the 5th, and only then the bill is recorded.
for (const method of METHODS)
  for (const kind of ['VAT', 'discount'] as const)
    for (const [dated, sold] of [
      ['2026-08-03', 4],
      ['2026-08-05', 4],
      ['2026-08-03', 10],
    ] as const)
      test(`${method}, ${kind}: ${sold} sold, then a bill dated ${dated} is recorded`, async (t) => {
        const { line, each } = BILLS[kind];
        const g = await goods(method, 'household');
        const a = await g.item();
        const r = await received(g, a);
        await g.ship(a, '2026-08-05', sold);
        await g.billOf(r, dated, { [a]: line });
        const { sections, ties } = await stock(g, AUGUST, 'VN-S2d-HKD');
        const left = 10 - sold;
        t.deepEqual(sections[0].slice(-3), [
          ['total', 10 * each, sold * each, null],
          ['priceDifference', null, 0, null],
          ['closing', null, null, left * each],
        ]);
        t.ok(ties, 'the stock book ties');
        const x = await g.read('get_household_income_settlement', {
          year: 2026,
        });
        const row = x.sectionB.rows.find((b: Any) => b.item === a);
        t.deepEqual(
          [x.codes['10a'], row.in, row.out, row.closing].map(Number),
          [sold * each, 10 * each, sold * each, left * each],
          'the settlement: [10a], and part B in, out and left'
        );
        t.deepEqual(await g.balances('1561', '632', '3389'), {
          1561: left * each,
          632: sold * each,
          3389: 0,
        });
      });

for (const method of METHODS)
  test(`${method}: dated last month, its goods sold this month`, async (t) => {
    const g = await goods(method);
    const a = await g.item();
    const r = await received(g, a);
    await g.ship(a, '2026-09-02', 4);
    await g.billOf(r, '2026-08-30', { [a]: {} });
    // The ledger has it on August's cost of sales. It is in neither stock
    // book, as for goods that left in the month before their bill's.
    const august = await stock(g);
    t.deepEqual(august.sections[0].slice(-3), [
      ['total', 1060000, 0, null],
      ['priceDifference', null, 0, null],
      ['closing', null, null, 1060000],
    ]);
    const september = await stock(g, SEPTEMBER);
    // The book averages what it opened with, and says how far the ledger is.
    t.deepEqual(september.sections[0].slice(-3), [
      ['total', 0, 424000, null],
      ['priceDifference', null, 24000, null],
      ['closing', null, null, 636000],
    ]);
    t.ok(august.ties && september.ties, 'both tie');
  });

// The same case, read over a period that has both: every unit is at its whole
// price, as finance-architect worked out.
for (const method of METHODS)
  for (const kind of ['VAT', 'discount'] as const)
    test(`${method}, ${kind}: dated last month, sold this month, the whole year`, async (t) => {
      const { line, each } = BILLS[kind];
      const g = await goods(method, 'household');
      const a = await g.item();
      const r = await received(g, a);
      await g.ship(a, '2026-09-02', 4);
      await g.billOf(r, '2026-08-30', { [a]: line });
      const { sections, ties } = await stock(
        g,
        { fromDate: '2026-01-01', toDate: '2026-12-31' },
        'VN-S2d-HKD'
      );
      t.deepEqual(sections[0].slice(-3), [
        ['total', 10 * each, 4 * each, null],
        ['priceDifference', null, 0, null],
        ['closing', null, null, 6 * each],
      ]);
      t.ok(ties, 'the stock book ties');
      const x = await g.read('get_household_income_settlement', { year: 2026 });
      const row = x.sectionB.rows.find((b: Any) => b.item === a);
      t.deepEqual(
        [x.codes['10a'], row.in, row.out, row.closing].map(Number),
        [4 * each, 10 * each, 4 * each, 6 * each],
        'and so does the settlement'
      );
    });

test('a bill of the day its goods came is after them', async (t) => {
  for (const kind of ['VAT', 'discount'] as const) {
    const { line, each } = BILLS[kind];
    const g = await goods('FIFO');
    const a = await g.item();
    const r = await received(g, a);
    const bill = await g.billOf(r, '2026-08-01', { [a]: line });
    const sold = await g.ship(a, '2026-08-01', 4);
    const { sections } = await stock(g);
    t.deepEqual(
      sections[0].slice(1, 4).map((x) => [x[0], x[3]]),
      [
        [r.name, 1000000],
        [bill.name, 10 * each],
        [sold.name, 6 * each],
      ],
      kind
    );
  }
});

for (const method of METHODS)
  test(`${method}: some left before the period, some in it`, async (t) => {
    const g = await goods(method);
    const a = await g.item();
    const r = await received(g, a);
    await g.ship(a, '2026-08-20', 3);
    const sold = await g.ship(a, '2026-09-01', 2);
    const bill = await g.billOf(r, '2026-09-05', { [a]: {} });
    const { sections, ties } = await stock(g, SEPTEMBER);
    t.deepEqual(sections, [
      [
        ['opening', null, null, 700000],
        [sold.name, null, 220000, 480000],
        // 100,000 less August's 3 units.
        [bill.name, 70000, null, 550000, 'Thuế GTGT tính vào giá gốc'],
        ['total', 70000, 220000, null],
        ['priceDifference', null, 0, null],
        ['closing', null, null, 550000],
      ],
    ]);
    t.ok(ties);
  });

test('two bills of one receipt, and a debit note', async (t) => {
  for (const method of METHODS) {
    const g = await goods(method);
    const a = await g.item();
    const r = await received(g, a);
    await g.ship(a, '2026-08-05', 7);
    const one = await halfBill(g, r, a, '2026-08-10');
    await halfBill(g, r, a, '2026-08-11');
    const end = async () => {
      const { sections, ties } = await stock(g);
      t.ok(ties, `${method}: ties`);
      return sections[0].slice(-3).map((x) => x.slice(1, 4));
    };
    // The ledger has 30,000 too much on the 3 that are left (each bill puts
    // its VAT on them), so the difference row isn't 0. Pacioli drafts one
    // bill per receipt; this pair is made by hand.
    t.deepEqual(
      (await end())[0],
      [1100000, 770000, null],
      `${method}: in two parts, as in one`
    );
    await g.noteOf(one, '2026-08-20', { [a]: 5 });
    t.deepEqual(
      (await end())[0],
      // Issue 323: 3 of the 5 are in stock and keep it until they go back.
      [1080000, 756000, null],
      `${method}: 2 of the 5, sold, without their VAT`
    );
    const book = await costs(g, 'VN-S2b-DNSN');
    t.ok(book.ties);
    t.deepEqual([...new Set(book.rows.map((x: Any) => x[0]))], ['a']);
  }
});

test('sold last month and brought back, then sold again this month', async (t) => {
  const g = await goods('FIFO');
  const a = await g.item();
  const r = await received(g, a);
  const sold = await g.ship(a, '2026-08-20', 3);
  await g.post(
    'Shipment',
    { party: 'KH', date: day('2026-08-25'), returnAgainst: sold.name },
    [{ item: a, location: g.location, quantity: -3, rate: 150000 }]
  );
  await g.ship(a, '2026-09-02', 2);
  await g.billOf(r, '2026-09-05', { [a]: {} });
  const { sections, ties } = await stock(g, SEPTEMBER);
  t.deepEqual(
    sections[0].slice(-3).map((x) => x.slice(1, 4)),
    [
      [100000, 220000, null],
      [null, 0, null],
      [null, null, 880000],
    ],
    'the 2 that are gone left this month'
  );
  t.ok(ties);
});

test('a second bill of the receipt is for the units after the first’s', async (t) => {
  const g = await goods('FIFO');
  const a = await g.item();
  const r = await received(g, a);
  await g.ship(a, '2026-08-20', 3);
  await g.ship(a, '2026-09-01', 4);
  await halfBill(g, r, a, '2026-09-05');
  const two = await halfBill(g, r, a, '2026-09-06');
  const { sections, ties } = await stock(g, SEPTEMBER);
  // Each puts 30,000 on the 3 that are left, and 20,000 on 2 that are gone:
  // the first's went in August, and of the second's, one in September.
  t.deepEqual(
    sections[0].filter((x) => x[1] !== null).map((x) => x[1]),
    [30000, 40000, 70000]
  );
  // Its note is for the 3 in stock, which keep their VAT until they go back
  // (issue 323), and the first 2 that are gone (issue 348): those left in
  // August, so this month's goods keep theirs.
  await g.noteOf(two, '2026-09-07', { [a]: 5 });
  const after = (await stock(g, SEPTEMBER)).sections[0];
  t.deepEqual(
    after.filter((x) => x[1] !== null).map((x) => x[1]),
    [30000, 40000, 70000]
  );
  const [difference, closing] = after.slice(-2);
  t.deepEqual(
    [difference[2], closing[3], (await g.balances('1561'))['1561']],
    [0, 330000, 330000],
    'it closes at what the ledger has'
  );
  t.ok(ties);
});

/** The same order each time for the same `seed`. */
const random = (seed: number) => () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 2147483648;
};
test('in any order within the period, every unit is at its whole price', async (t) => {
  for (const method of METHODS)
    for (const kind of ['VAT', 'discount'] as const) {
      const { line, each } = BILLS[kind];
      const next = random(method.length * 7 + kind.length);
      for (let run = 0; run < 4; run++) {
        const g = await goods(method);
        const a = await g.item();
        const r = await received(g, a);
        const sales: { doc: Doc; left: number }[] = [];
        let onHand = 10;
        let came = 10;
        let went = 0;
        const steps: string[] = [];
        const billAt = 1 + Math.floor(next() * 5);
        for (let i = 0; i < 7; i++) {
          const date = `2026-08-${String(5 + i).padStart(2, '0')}`;
          if (i === billAt) {
            // Every other one is dated before what was recorded so far.
            const dated = run % 2 ? '2026-08-02' : date;
            await g.billOf(r, dated, { [a]: line });
            steps.push(`bill of ${dated}`);
            continue;
          }
          const x = next();
          const open = sales.find((s) => s.left > 0);
          if (x < 0.3 && open) {
            const q = 1 + Math.floor(next() * open.left);
            await g.post(
              'Shipment',
              { party: 'KH', date: day(date), returnAgainst: open.doc.name },
              [{ item: a, location: g.location, quantity: -q, rate: 150000 }]
            );
            open.left -= q;
            onHand += q;
            came += q;
            steps.push(`back ${q}`);
          } else if (onHand) {
            const q = 1 + Math.floor(next() * Math.min(4, onHand));
            const doc = x < 0.7 ? await g.ship(a, date, q) : null;
            if (doc) sales.push({ doc, left: q });
            else await g.issue(a, date, q);
            onHand -= q;
            went += q;
            steps.push(`${doc ? 'sold' : 'issued'} ${q}`);
          }
        }
        const { sections, ties } = await stock(g);
        t.ok(ties, `${method}, ${kind}: ${steps.join(', ')}`);
        const end = sections[0].slice(-3).map((x) => x.slice(1, 4));
        // What came back before the bill came in at the price without it.
        const early = (came - 10) * each - (Number(end[0][0]) - 10 * each);
        if (!early)
          t.deepEqual(end, [
            [came * each, went * each, null],
            [null, 0, null],
            [null, null, onHand * each],
          ]);
        const book = await costs(g, 'VN-S2b-DNSN');
        t.ok(book.ties);
        t.ok(
          book.rows.every((x: Any) => x[0] === 'a'),
          'all of it the cost of goods'
        );
      }
    }
});

test('an entry that corrects an older bill’s discount', async (t) => {
  for (const method of METHODS) {
    const g = await goods(method);
    const a = await g.item();
    const r = await received(g, a);
    const d = await draftInvoiceFromStockTransfer(g.fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-08-10',
    });
    await g.ship(a, '2026-08-05', 3);
    await g.ship(a, '2026-09-02', 4);
    const bill = (await g.fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    await (bill.items as Doc[])[0].setMultiple({
      tax: null,
      itemDiscountPercent: 10,
    });
    await bill.sync();
    // As it posted before issue 221: its discount stays on 3389.
    const before = bill.beforeSubmit.bind(bill);
    bill.beforeSubmit = async () => {
      await before();
      (bill as unknown as { _receiptParts: unknown[] })._receiptParts = [];
    };
    await bill.submit();
    const drafted = await g.write('draft_receipt_discount_correction', {
      invoice: bill.name,
      date: '2026-09-10',
    });
    const entry = await g.fyo.doc.getDoc(
      'JournalEntry',
      drafted.journalEntry.name
    );
    await entry.submit();
    const { sections, ties } = await stock(g, SEPTEMBER);
    // 100,000 less the 30,000 of August's 3 units.
    t.deepEqual(
      sections[0].slice(-4),
      [
        [entry.name, -70000, null, 270000, 'Chiết khấu trên hóa đơn'],
        ['total', -70000, 360000, null],
        ['priceDifference', null, 0, null],
        ['closing', null, null, 270000],
      ],
      method
    );
    t.ok(ties);
    const book = await costs(g, 'VN-S2b-DNSN', SEPTEMBER);
    t.deepEqual(book.rows[book.rows.length - 1], ['a', entry.name, -70000]);
    t.ok(book.ties);
  }
});

test('all of them gone, and those of another store', async (t) => {
  const g = await goods('FIFO');
  const a = await g.item();
  const r = await received(g, a);
  await g.move(a, '2026-08-02', 4);
  await g.ship(a, '2026-08-03', 6);
  await g.ship(a, '2026-08-04', 4, 'Kho 2');
  await g.billOf(r, '2026-08-10', { [a]: {} });
  const { sections, ties } = await stock(g);
  t.deepEqual(
    sections.map((s) => s[s.length - 1][3]),
    [0, 0],
    'nothing left, at nothing'
  );
  const second = sections.find((s) => s.some((x) => x[1] === 40000));
  t.deepEqual(
    second?.slice(-3)[0].slice(1, 3),
    [440000, 440000],
    'the store they left from has their VAT'
  );
  t.ok(ties);
});

test('a line of the bill’s own on a cost account stays what it is', async (t) => {
  const g = await goods('FIFO');
  const a = await g.item();
  const r = await received(g, a);
  await g.ship(a, '2026-08-05', 4);
  const d = await draftInvoiceFromStockTransfer(g.fyo, {
    transferType: 'PurchaseReceipt',
    transfer: r.name!,
    date: '2026-08-10',
  });
  const bill = await g.fyo.doc.getDoc('PurchaseInvoice', d.name);
  for (const l of bill.items as Doc[]) await l.set('tax', 'VAT-10-IN');
  await g.fyo.doc
    .getNewDoc('Item', {
      name: 'Vận chuyển',
      rate: 50000,
      for: 'Purchases',
      incomeAccount: g.acc('5111'),
    })
    .sync();
  await bill.append('items', {
    item: 'Vận chuyển',
    quantity: 1,
    rate: g.fyo.pesa(50000),
    account: g.acc('632'),
    tax: 'VAT-10-IN',
  });
  await bill.sync();
  await bill.submit();
  const { rows, ties } = await costs(g, 'VN-S2b-DNSN');
  t.deepEqual(rows.slice(1), [
    ['a', bill.name, 40000],
    ['d', bill.name, 55000],
  ]);
  t.ok(ties);
});

test('close', closeAll);
