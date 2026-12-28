/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 421: VAT that can't be deducted, on a bill for goods that came and for
 * goods still to come. Once they are all in, nothing is left on 3389, and the
 * goods and the cost of those sold have the whole bill.
 */
import { receiptDiscountParts } from 'models/inventory/receiptDiscount';
import { BY_PRICE_NEED } from 'models/needVersion';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
const K = 1000;
/** Units, price in thousands, discount in percent. */
type Line = [number, number, number?];
type Before = 'sell' | 'move' | 'issue';

const say = async (g: Any, name: string) =>
  (
    await receiptDiscountParts(
      await g.fyo.doc.getDoc(PI, name, { skipDocumentCache: true })
    )
  )
    .map((p) => [
      p.index,
      p.units,
      p.discount.float,
      p.inStock.float,
      p.sold.float,
      p.back.float,
    ])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

const net = async (g: Any, number: string): Promise<number> => {
  let n = 0;
  for (const r of (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
  })) as Any[])
    if (r.account === g.acc(number)) n += Number(r.debit) - Number(r.credit);
  return Math.round(n * 100) / 100;
};

/** What Month end says of amounts on 3389; nothing when the books are right. */
const atMonthEnd = async (g: Any, unsure: string[] = []) => {
  const c = await g.read('get_period_close_check', {
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
  });
  const lines = c.wrongAmounts?.lines as Any[] | undefined;
  const isUnsure = (l: Any) =>
    l.state === 'cantTell' &&
    l.receipts.every((name: string) => unsure.includes(name));
  if (lines?.every(isUnsure)) delete c.wrongAmounts;
  return ['wrongAmounts', 'openAfterReturns', 'openAfterBills']
    .filter((k) => c[k])
    .map((k) => `${k} ${JSON.stringify(c[k]).slice(0, 700)}`);
};

/** Came, billed, before the bill, 3389 once the bill has posted. */
const CASES: [string, Line[], Line[], [Before, number][]?][] = [
  [
    'one more line',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [5, 80],
      [3, 60],
      [9, 100],
    ],
  ],
  [
    'its line comes first',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [9, 100],
      [3, 60],
      [5, 80],
    ],
  ],
  [
    'more units on a line',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [14, 80],
      [3, 60],
    ],
  ],
  [
    'one price came',
    [[5, 80]],
    [
      [5, 80],
      [8, 100],
    ],
  ],
  [
    'a discount on the goods that came',
    [[5, 80]],
    [
      [5, 80, 10],
      [8, 100],
    ],
  ],
  [
    'a discount on the goods to come',
    [[5, 80]],
    [
      [8, 100, 10],
      [5, 80],
    ],
  ],
  [
    'a discount on all',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [5, 80, 5],
      [9, 100, 5],
      [3, 60, 5],
    ],
  ],
  [
    'the receipt has the VAT in its prices',
    [
      [5, 88],
      [3, 66],
    ],
    [
      [5, 80],
      [3, 60],
      [9, 100],
    ],
  ],
  [
    'the same, and the rest has a price of the receipt',
    [
      [5, 88],
      [3, 66],
    ],
    [
      [5, 80],
      [3, 60],
      [9, 88],
    ],
  ],
  [
    'free goods on the bill, more at two lines of one price, some sold',
    [
      [5, 100],
      [7, 80],
      [3, 0],
    ],
    [
      [3, 0],
      [10, 80],
      [7, 80],
      [5, 100],
    ],
    [['sell', 8]],
  ],
  [
    'two receipt lines at one price',
    [
      [2, 80],
      [8, 80],
    ],
    [
      [15, 80],
      [1, 100],
    ],
  ],
  [
    'two bill lines at one price',
    [
      [4, 72],
      [3, 45],
    ],
    [
      [4, 72],
      [2, 45],
      [8, 100],
      [3, 45],
    ],
  ],
  [
    'some sold',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [5, 80],
      [3, 60],
      [9, 100],
    ],
    [['sell', 6]],
  ],
  [
    'all sold',
    [[5, 80]],
    [
      [9, 100],
      [5, 80],
    ],
    [['sell', 5]],
  ],
  [
    'some moved',
    [[5, 80]],
    [
      [5, 80],
      [9, 100],
    ],
    [['move', 2]],
  ],
  [
    'some used',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [5, 80],
      [3, 60],
      [9, 100],
    ],
    [['issue', 4]],
  ],
];

for (const kind of ['household', 2] as const)
  for (const method of METHODS)
    test(`issue 421: goods still to come, ${kind}, ${method}`, async (t) => {
      const g: Any = await goods(method, kind as Any);
      let total = 0;
      for (const [name, came, billed, before = []] of CASES) {
        const item = await g.item();
        const receipt = await g.receive(
          came.map(([quantity, price]) => ({
            item,
            quantity,
            rate: price * K,
            location: g.location,
          })),
          '2026-11-02'
        );
        for (const [i, [what, units]] of before.entries())
          await { sell: g.ship, move: g.move, issue: g.issue }[what](
            item,
            `2026-11-0${3 + i}`,
            units
          );
        const draft = g.fyo.doc.getNewDoc(PI, {
          party: 'NCC',
          account: g.acc('331'),
          date: day('2026-11-10'),
          backReference: receipt.name,
        });
        for (const [quantity, price, off] of billed)
          await draft.append('items', {
            item,
            account: g.acc('3389'),
            tax: VAT,
            quantity,
            rate: g.fyo.pesa(price * K),
            ...(off ? { itemDiscountPercent: off } : {}),
          });
        await draft.sync();
        const shown = await say(g, draft.name);
        const bill = await g.fyo.doc.getDoc(PI, draft.name);
        await bill.submit();
        t.deepEqual(await say(g, draft.name), shown, `${name}: as its draft`);
        const rest = await (
          await g.fyo.doc.getDoc(PI, draft.name)
        ).getStockTransfer();
        await rest.set('date', day('2026-11-12'));
        for (const l of rest.items) await l.set('location', g.location);
        await rest.sync();
        await rest.submit();
        t.equal(await net(g, '3389'), 0, `${name}: nothing left on 3389`);
        t.deepEqual(await say(g, draft.name), shown, `${name}: reads the same`);
        total += billed.reduce(
          (a, [q, p, off = 0]) => a + q * p * K * (1 - off / 100) * 1.1,
          0
        );
        const all = (await net(g, '331')) + total;
        t.ok(Math.abs(all) < 1, `${name}: the supplier has the whole bill`);
      }
      t.deepEqual(await atMonthEnd(g), [], 'Month end names nothing');
      await g.ties(t, `${kind} ${method}`);
      await closeAll();
      t.end();
    });

/** Units of a line that the supplier takes off the bill, and when. */
const NOTES: [
  string,
  Line[],
  Line[],
  number,
  number,
  'before' | 'after',
  'FIFO'?
][] = [
  [
    'some never come',
    [[5, 80]],
    [
      [5, 80],
      [9, 100],
    ],
    2,
    4,
    'before',
  ],
  [
    'none of the rest comes',
    [[5, 80]],
    [
      [9, 100],
      [5, 80],
    ],
    1,
    9,
    'before',
  ],
  ['some never come, one line', [[5, 80]], [[14, 80]], 1, 4, 'before'],
  [
    'of those that came',
    [[5, 80]],
    [
      [5, 80],
      [9, 100],
    ],
    1,
    2,
    'after',
  ],
  [
    'of the rest, once in',
    [[5, 80]],
    [
      [5, 80],
      [9, 100],
    ],
    2,
    4,
    'after',
  ],
  // First in, first out: at average cost, goods that go back before the rest
  // is in can leave a small amount (docs/known-limits.md).
  [
    'some of a line that has more to come go back',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [14, 80],
      [3, 60],
    ],
    1,
    2,
    'before',
    'FIFO',
  ],
];

for (const method of METHODS)
  test(`issue 421: a debit note, ${method}`, async (t) => {
    const g: Any = await goods(method, 'household');
    let before = 0;
    const unsure: string[] = [];
    for (const [name, came, billed, line, units, when, only] of NOTES) {
      if (only && only !== method) continue;
      const item = await g.item();
      const receipt = await g.receive(
        came.map(([quantity, price]) => ({
          item,
          quantity,
          rate: price * K,
          location: g.location,
        })),
        '2026-11-02'
      );
      const bill = await g.post(
        PI,
        {
          party: 'NCC',
          date: day('2026-11-10'),
          account: g.acc('331'),
          backReference: receipt.name,
        },
        billed.map(([quantity, price]) => ({
          item,
          account: g.acc('3389'),
          tax: VAT,
          quantity,
          rate: price * K,
        }))
      );
      const posted = await say(g, bill.name);
      const isToCome =
        when === 'before' &&
        !(came.some(([, p]) => p === billed[line - 1][1]) && billed.length > 1);
      // Once the rest is in, on 15 November.
      const date = when === 'before' ? '2026-11-13' : '2026-11-17';
      const note = async () => {
        const x = await g.write('create_draft_credit_note', {
          invoiceType: PI,
          invoice: bill.name,
          date,
          returnReason: 'x',
          lines: [{ item, line, quantity: units }],
        });
        await (await g.fyo.doc.getDoc(PI, x.name)).submit();
        if (isToCome) return;
        const back = await g.write('draft_stock_return_for_note', {
          invoiceType: PI,
          note: x.name,
          date,
        });
        for (const y of back.drafts)
          await (await g.fyo.doc.getDoc(P, y.name)).submit();
      };
      const rest = async () => {
        const left = await (
          await g.fyo.doc.getDoc(PI, bill.name)
        ).getStockTransfer();
        if (!left) return;
        await left.set('date', day('2026-11-15'));
        for (const l of left.items) await l.set('location', g.location);
        // Those that the supplier took off never come: the person says so.
        if (isToCome) {
          const last = left.items[left.items.length - 1];
          if (last.quantity === units) return;
          await last.set('quantity', last.quantity - units);
        }
        await left.sync();
        await left.submit();
      };
      try {
        if (when === 'before') await note();
        await rest();
        if (when === 'after') await note();
      } catch (e) {
        t.fail(`${name}: ${String((e as Error).message)}`);
      }
      const open = (await net(g, '3389')) - before;
      before += open;
      t.deepEqual(
        await say(g, bill.name),
        posted,
        `${name}: the bill reads the same after it`
      );
      t.equal(open, 0, `${name}: nothing left on 3389`);
      // With one price it can't tell after a debit note, as before issue 421.
      // Nor where goods went back before the rest is in.
      if (billed.length === 1 || only) unsure.push(receipt.name);
      const said = await atMonthEnd(g, unsure);
      t.deepEqual(said, [], `${name}: Month end names nothing`);
    }
    await g.ties(t, method);
    await closeAll();
    t.end();
  });

/** The rest comes with several deliveries, each of so many. */
const DELIVERIES: [string, Line[], Line[], number[]][] = [
  [
    'two deliveries',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [5, 80],
      [3, 60],
      [9, 100],
    ],
    [4, 5],
  ],
  [
    'two deliveries, some at a price that came as well',
    [
      [5, 80],
      [3, 88],
    ],
    [
      [5, 80],
      [3, 88],
      [6, 80],
      [4, 100],
    ],
    [4, 6],
  ],
];

for (const method of METHODS)
  test(`issue 421: several deliveries, ${method}`, async (t) => {
    const g: Any = await goods(method, 'household');
    for (const [name, came, billed, deliveries] of DELIVERIES) {
      const item = await g.item();
      const receipt = await g.receive(
        came.map(([quantity, price]) => ({
          item,
          quantity,
          rate: price * K,
          location: g.location,
        })),
        '2026-11-02'
      );
      const bill = await g.post(
        PI,
        {
          party: 'NCC',
          date: day('2026-11-10'),
          account: g.acc('331'),
          backReference: receipt.name,
        },
        billed.map(([quantity, price]) => ({
          item,
          account: g.acc('3389'),
          tax: VAT,
          quantity,
          rate: price * K,
        }))
      );
      for (const [i, units] of deliveries.entries()) {
        const rest = await (
          await g.fyo.doc.getDoc(PI, bill.name)
        ).getStockTransfer();
        await rest.set('date', day(`2026-11-1${5 + i}`));
        let left = units;
        for (const l of [...rest.items]) {
          const take = Math.min(left, l.quantity);
          left -= take;
          if (!take) await rest.remove('items', rest.items.indexOf(l));
          else {
            await l.set('quantity', take);
            await l.set('location', g.location);
          }
        }
        await rest.sync();
        await rest.submit();
      }
      t.equal(await net(g, '3389'), 0, `${name}: nothing left on 3389`);
    }
    t.deepEqual(await atMonthEnd(g), [], 'Month end names nothing');
    await g.ties(t, method);
    await closeAll();
    t.end();
  });

/** Goods that came for free aren't on the bill (issue 422 asks about them). */
const LEFT_OUT: [string, Line[], Line[], 'sell' | number | null][] = [
  ['one line', [], [[14, 80]], null],
  [
    'the ones that came, then the rest',
    [],
    [
      [5, 80],
      [9, 80],
    ],
    null,
  ],
  [
    'the rest, then the ones that came',
    [],
    [
      [9, 80],
      [5, 80],
    ],
    null,
  ],
  [
    'the rest at another price',
    [],
    [
      [5, 80],
      [9, 100],
    ],
    null,
  ],
  [
    'two prices came, all sold',
    [[3, 60]],
    [
      [5, 80],
      [3, 60],
      [9, 80],
    ],
    'sell',
  ],
  ['all sold', [], [[14, 80]], 'sell'],
  ['no more units than came, the free ones counted', [], [[6, 80]], null],
  // First in, first out: each line is placed on units of its own.
  [
    'one price of two, more of it to come',
    [[8, 72.5]],
    [
      [5, 80],
      [18, 72.5],
    ],
    null,
  ],
  [
    'the rest first, at a price that came',
    [
      [8, 60],
      [2, 33.335],
    ],
    [
      [3, 33.335],
      [8, 60],
      [5, 80],
      [2, 33.335],
    ],
    null,
  ],
  [
    'part of them sold',
    [
      [9, 60],
      [1, 100],
    ],
    [
      [1, 60],
      [1, 100],
      [5, 80],
      [9, 60],
    ],
    12,
  ],
];

for (const method of METHODS)
  test(`issue 421: free goods left off the bill, ${method}`, async (t) => {
    const g: Any = await goods(method, 'household');
    for (const [name, more, billed, before] of LEFT_OUT) {
      const item = await g.item();
      const came: Line[] = [[5, 80], ...more, [2, 0]];
      const receipt = await g.receive(
        came.map(([quantity, price]) => ({
          item,
          quantity,
          rate: price * K,
          location: g.location,
        })),
        '2026-11-02'
      );
      const units = (its: Line[]) => its.reduce((a, [n]) => a + n, 0);
      const worth = (its: Line[]) =>
        its.reduce((a, [n, p]) => a + n * p * K * 1.1, 0);
      if (before)
        await g.ship(
          item,
          '2026-11-05',
          before === 'sell' ? units(came) : before
        );
      const start = await net(g, '3389');
      const draft = g.fyo.doc.getNewDoc(PI, {
        party: 'NCC',
        account: g.acc('331'),
        date: day('2026-11-10'),
        backReference: receipt.name,
      });
      for (const [quantity, price] of billed)
        await draft.append('items', {
          item,
          account: g.acc('3389'),
          tax: VAT,
          quantity,
          rate: g.fyo.pesa(price * K),
        });
      await draft.sync();
      const shown = await say(g, draft.name);
      await (await g.fyo.doc.getDoc(PI, draft.name)).submit();
      const open = (await net(g, '3389')) - start;
      // What was there for the goods that came goes; the rest's waits.
      const toCome = Math.round(worth(billed) - worth(came));
      t.equal(
        open,
        toCome + Math.round(worth(came) / 1.1),
        `${name}: only the rest is left on 3389`
      );
      t.deepEqual(await say(g, draft.name), shown, `${name}: as its draft`);
    }
    await g.ties(t, method);
    await closeAll();
    t.end();
  });

/**
 * What came and went back before the bill, the bill, what waits on 3389 after
 * it, and the VAT in stock by line, or in all where two lines have one price.
 */
const WENT_BACK: [
  string,
  Line[],
  Line,
  Line[],
  number,
  [number, number][] | number
][] = [
  [
    'some of a price',
    [
      [5, 80],
      [3, 60],
    ],
    [2, 60],
    [
      [5, 80],
      [1, 60],
      [9, 100],
    ],
    990,
    [
      [0, -40],
      [1, -6],
    ],
  ],
  [
    'what is still to come first on the bill',
    [
      [2, 100],
      [9, 72.5],
    ],
    [7, 72.5],
    [
      [6, 60],
      [4, 45],
      [2, 100],
      [2, 72.5],
    ],
    594,
    [
      [2, -20],
      [3, -14.5],
    ],
  ],
  [
    'more at the prices that came',
    [
      [3, 60],
      [6, 100],
    ],
    [4, 100],
    [
      [2, 100],
      [3, 60],
      [10, 100],
      [3, 60],
    ],
    1298,
    -38,
  ],
];

test('issue 421: goods went back before the bill', async (t) => {
  for (const method of METHODS)
    for (const [name, came, back, billed, waits, vat] of WENT_BACK) {
      const at = `${method}, ${name}`;
      const g: Any = await goods(method, 'household');
      const item = await g.item();
      const row = ([quantity, price]: Line) => ({
        item,
        quantity,
        rate: price * K,
        location: g.location,
      });
      const receipt = await g.receive(came.map(row), '2026-11-02');
      await g.post(
        P,
        {
          party: 'NCC',
          date: day('2026-11-05'),
          returnAgainst: receipt.name,
        },
        [row([-back[0], back[1]])]
      );
      const bill = await g.post(
        PI,
        {
          party: 'NCC',
          date: day('2026-11-10'),
          account: g.acc('331'),
          backReference: receipt.name,
        },
        billed.map(([quantity, price]) => ({
          item,
          account: g.acc('3389'),
          tax: VAT,
          quantity,
          rate: price * K,
        }))
      );
      t.equal(await net(g, '3389'), waits * K, `${at}: only the rest waits`);
      const parts = (await say(g, bill.name)).filter((x) => x[3]);
      if (typeof vat === 'number')
        t.equal(
          parts.reduce((a, x) => a + x[3], 0),
          vat * K,
          `${at}: the VAT of the goods still there`
        );
      else
        t.deepEqual(
          parts.map((x) => [x[0], x[3]]),
          vat.map(([index, amount]) => [index, amount * K]),
          `${at}: the VAT of the goods still there, by line`
        );
      await g.ties(t, at);
      await closeAll();
    }
  t.end();
});

/** A goods receipt and a bill of it. */
const cameAndBilled = async (g: Any, item: string, came: Line[]) => {
  const receipt = await g.receive(
    came.map(([quantity, price]) => ({
      item,
      quantity,
      rate: price * K,
      location: g.location,
    })),
    '2026-11-02'
  );
  const bill = (billed: Line[], date: string) =>
    g.post(
      PI,
      {
        party: 'NCC',
        date: day(date),
        account: g.acc('331'),
        backReference: receipt.name,
      },
      billed.map(([quantity, price]) => ({
        item,
        account: g.acc('3389'),
        tax: VAT,
        quantity,
        rate: price * K,
      }))
    );
  return { receipt, bill };
};

test('issue 421: beside other papers of the goods receipt', async (t) => {
  for (const method of METHODS) {
    const g: Any = await goods(method, 'household');

    let item = await g.item();
    const one = await cameAndBilled(g, item, [
      [5, 80],
      [3, 60],
    ]);
    const first = await one.bill([[2, 80]], '2026-11-08');
    const posted = await say(g, first.name);
    await one.bill([[6, 80]], '2026-11-10');
    t.deepEqual(
      await say(g, first.name),
      posted,
      `${method}: a bill reads the same after another one`
    );

    // What a unit of one line costs is the price of another one.
    item = await g.item();
    const two = await cameAndBilled(g, item, [[5, 80]]);
    const bill = await two.bill(
      [
        [5, 80],
        [4, 88],
        [9, 80],
      ],
      '2026-11-10'
    );
    await g.post(
      P,
      { party: 'NCC', date: day('2026-11-15'), backReference: bill.name },
      [{ item, quantity: 9, rate: 88 * K, location: g.location }]
    );
    const rest = await (
      await g.fyo.doc.getDoc(PI, bill.name, { skipDocumentCache: true })
    ).getStockTransfer();
    t.deepEqual(
      rest.items.map((l: Any) => [l.quantity, l.rate.float]),
      [[4, 96.8 * K]],
      `${method}: 9 at what a unit costs came, 4 are left`
    );
    await closeAll();
  }
  t.end();
});

test('issue 421: each price in a storage place of its own', async (t) => {
  for (const method of METHODS) {
    const g: Any = await goods(method, 'household');
    const item = await g.item();
    const receipt = await g.receive(
      [
        { item, quantity: 2, rate: 80 * K, location: g.location },
        { item, quantity: 1, rate: 60 * K, location: 'Kho 2' },
      ],
      '2026-11-02'
    );
    const bill = await g.post(
      PI,
      {
        party: 'NCC',
        date: day('2026-11-10'),
        account: g.acc('331'),
        backReference: receipt.name,
      },
      [
        [9, 60],
        [2, 80],
      ].map(([quantity, price]) => ({
        item,
        account: g.acc('3389'),
        tax: VAT,
        quantity,
        rate: price * K,
      }))
    );
    // 8 at 60,000 are still to come, with their VAT.
    t.equal(await net(g, '3389'), 528 * K, `${method}: only the rest waits`);
    t.deepEqual(
      (await say(g, bill.name)).map((x) => [x[0], x[3]]).filter((x) => x[1]),
      [
        [0, -6 * K],
        [1, -16 * K],
      ],
      `${method}: the VAT of what came, by line`
    );
    await g.ties(t, method);
    await closeAll();
  }
  t.end();
});

test('issue 421: a debit note for units to come, others went back', async (t) => {
  for (const method of METHODS) {
    const g: Any = await goods(method, 'household');
    const item = await g.item();
    const { receipt, bill } = await cameAndBilled(g, item, [[5, 80]]);
    const { name } = await bill(
      [
        [5, 80],
        [9, 100],
      ],
      '2026-11-10'
    );
    const note = await g.write('create_draft_credit_note', {
      invoiceType: PI,
      invoice: name,
      date: '2026-11-13',
      returnReason: 'x',
      lines: [{ item, line: 2, quantity: 3 }],
    });
    await (await g.fyo.doc.getDoc(PI, note.name)).submit();
    await g.post(
      P,
      {
        party: 'NCC',
        date: day('2026-11-13'),
        returnAgainst: receipt.name,
      },
      [{ item, quantity: -2, rate: 80 * K, location: g.location }]
    );
    const c = await g.read('get_period_close_check', {
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
    });
    t.deepEqual(
      c.wrongAmounts?.lines.map((l: Any) => [l.state, l.receipts]),
      [['cantTell', [receipt.name]]],
      `${method}: Month end says that it can't check it`
    );
    await closeAll();
  }
  t.end();
});

// Each unit's VAT is rounded by itself: the last one would cost a dong more than
// is left. v0.4.75 posted these, as the VAT wasn't on the goods.
test('issue 421: sent back a unit at a time', async (t) => {
  for (const method of METHODS) {
    const g: Any = await goods(method, 'household');
    for (const [price, more] of [
      [33335, ''],
      [47777, ''],
      [12345, ''],
      [33335, 'Kho 2'],
      [33335, 'later'],
    ] as [number, string][]) {
      const what = `${method}, 3 came, 3 and 4 billed, ${more || price}`;
      const item = await g.item();
      if (more === 'Kho 2')
        await g.receive(
          [{ item, location: more, quantity: 2, rate: 50000 }],
          '2026-11-01'
        );
      const line = { item, location: g.location, quantity: 3, rate: price };
      const receipt = await g.receive([line], '2026-11-02');
      await g.post(
        PI,
        {
          party: 'NCC',
          date: day('2026-11-03'),
          account: g.acc('331'),
          backReference: receipt.name,
        },
        [3, 4].map((quantity, i) => ({
          item,
          account: g.acc('3389'),
          tax: VAT,
          quantity,
          rate: i ? 50000 : price,
        }))
      );
      if (more === 'later')
        await g.receive(
          [{ item, location: g.location, quantity: 2, rate: 50000 }],
          '2026-11-20'
        );
      const was = await net(g, '3389');
      for (const d of ['04', '05', '06']) {
        await g.post(
          P,
          {
            party: 'NCC',
            date: day(`2026-11-${d}`),
            returnAgainst: receipt.name,
          },
          [{ ...line, quantity: -1 }]
        );
        t.ok((await g.tie()).ties, `${what}: the stock ties`);
      }
      t.equal(
        await g.worth(item),
        more === 'later' ? 100000 : 0,
        `${what}: no value without goods`
      );
      t.equal(await net(g, '632'), 0, `${what}: none is a cost`);
      const back = was - (await net(g, '3389'));
      t.ok(
        Math.abs(Math.abs(back) - price * 3.3) <= 1,
        `${what}: 3389 has all that they cost, ${back}`
      );
    }
    await closeAll();
  }
  t.end();
});

// 3 at 10.10 dollars are 789,467, a dong less than the goods receipt has, whose
// price is rounded to whole dong. It is the bill's own price, so the goods have
// its VAT (issue 434). At a price that isn't the bill's, the VAT waits on 3389.
test('issue 421: nothing to come, at a price rounded', async (t) => {
  for (const [method, rate, parts] of METHODS.flatMap((m) => [
    [m, 263156, [[0, 3, -78947, -78947, 0, 0]]] as const,
    [m, 263160, []] as const,
  ])) {
    const g: Any = await goods(method, 'household');
    await g.fyo.doc
      .getNewDoc('Party', {
        name: 'Abroad',
        role: 'Supplier',
        currency: 'USD',
        defaultAccount: g.acc('331'),
      })
      .sync();
    const item = await g.item();
    const receipt = await g.post(
      P,
      { party: 'Abroad', date: day('2026-11-02') },
      [{ item, location: g.location, quantity: 3, rate }]
    );
    const bill = await g.post(
      PI,
      {
        party: 'Abroad',
        date: day('2026-11-03'),
        account: g.acc('331'),
        exchangeRate: 26055,
        backReference: receipt.name,
      },
      [
        {
          item,
          account: g.acc('3389'),
          tax: VAT,
          quantity: 3,
          rate: g.fyo.pesa('10.1'),
        },
      ]
    );
    t.deepEqual(
      [await g.worth(item), await say(g, bill.name)],
      [rate * 3 + (parts.length ? 78947 : 0), parts],
      `${method}, ${rate}: what the goods are worth`
    );
    t.equal(
      await net(g, '3389'),
      789467 - rate * 3 + (parts.length ? 0 : 78947),
      `${method}, ${rate}: what is left on 3389`
    );
    await g.ties(t, `${method}, ${rate}`);
    if (parts.length)
      t.deepEqual(await atMonthEnd(g), [], `${method}: nothing at Month end`);
    await closeAll();
  }
  t.end();
});

test('issue 421: which version may open the file', async (t) => {
  // An older one would count the units still to come as some that came.
  const needs = Version.gt(BY_PRICE_NEED, RUNNING) ? RUNNING : BY_PRICE_NEED;
  for (const method of METHODS)
    for (const [name, billed, need] of [
      ['nothing to come', [[5, 80]], ''],
      [
        'more to come',
        [
          [5, 80],
          [9, 100],
        ],
        needs,
      ],
    ] as [string, Line[], string][]) {
      const g: Any = await goods(method, 'household');
      const item = await g.item();
      const receipt = await g.receive(
        [{ item, quantity: 5, rate: 80 * K, location: g.location }],
        '2026-11-02'
      );
      await g.post(
        PI,
        {
          party: 'NCC',
          date: day('2026-11-10'),
          account: g.acc('331'),
          backReference: receipt.name,
        },
        billed.map(([quantity, price]) => ({
          item,
          account: g.acc('3389'),
          tax: VAT,
          quantity,
          rate: price * K,
        }))
      );
      const { minAppVersion } = g.fyo.singles.SystemSettings;
      t.equal(minAppVersion || '', need, `${method}, ${name}`);
      await closeAll();
    }
  t.end();
});
