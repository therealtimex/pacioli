/**
 * Issue 379, first in, first out: a debit note after the sale takes its VAT or
 * discount off the cost of all the units sold. What a customer then brings
 * back comes in at that cost, and the goods return to the supplier takes it
 * out again, while the note counts on the receipt's price. The difference
 * belongs to the units that stay: those in stock, and those sold.
 *
 * The three orders have to end the same, and as at average cost (issue 404).
 * All names and figures are made up.
 */
import { BillParts } from 'models/inventory/billParts';
import { OFF_BILL_NEED } from 'models/needVersion';
import test from 'tape';
import { MIN_APP_VERSION, RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Step = 'note' | 'customer' | 'supplier';

const PRICE = 100000;
const CAME_IN = 12;
const ORDERS: Step[][] = [
  ['note', 'customer', 'supplier'],
  ['customer', 'note', 'supplier'],
  ['customer', 'supplier', 'note'],
];
/** Units sold, brought back by the customer, and credited and sent back. */
const CASES: [sold: number, brought: number, back: number][] = [
  [12, 3, 3],
  [11, 3, 3],
  [12, 5, 3],
  [11, 4, 3],
  [12, 5, 5],
];
/** What a unit costs with its VAT, or less its discount of 10%. */
const KINDS = [
  { kind: 'household', cost: 110000, line: {} },
  { kind: 'tt133', cost: 90000, line: { itemDiscountPercent: 10 } },
];

for (const method of METHODS)
  for (const { kind, cost, line } of KINDS)
    test(`379: ${method}, ${kind}: the note before the customer's goods`, async (t) => {
      const g: Any = await goods(method, kind as Any);
      for (const [sold, brought, back] of CASES)
        for (const order of ORDERS) {
          const label = `sold ${sold}, ${brought} brought, ${back} back: ${order.join(
            ', '
          )}`;
          const start = await g.balances('1561', '3389', '632');
          const item = await g.item();
          const receipt = await g.receive(
            [{ item, quantity: CAME_IN, rate: PRICE }],
            '2026-11-01'
          );
          const bill = await g.post(
            'PurchaseInvoice',
            {
              party: 'NCC',
              date: day('2026-11-02'),
              account: g.acc('331'),
              backReference: receipt.name,
            },
            [
              {
                item,
                account: g.acc('3389'),
                rate: PRICE,
                tax: VAT,
                quantity: CAME_IN,
                ...line,
              },
            ]
          );
          const sale = await g.ship(item, '2026-11-03', sold);
          for (const [i, step] of order.entries()) {
            const date = `2026-11-0${4 + i}`;
            if (step === 'note') await g.noteOf(bill, date, { [item]: back });
            else if (step === 'customer')
              await g.post(
                'Shipment',
                { party: 'KH', date: day(date), returnAgainst: sale.name },
                [
                  {
                    item,
                    location: g.location,
                    quantity: -brought,
                    rate: 150000,
                  },
                ]
              );
            else await g.sendBack(receipt, item, date, back, PRICE);
          }
          const end = await g.balances('1561', '3389', '632');
          const moved = ['1561', '3389', '632'].map((k) =>
            Math.round((end[k] ?? 0) - (start[k] ?? 0))
          );
          // Each unit that stays has its own cost, in stock or sold.
          const left = CAME_IN - sold + brought - back;
          const expected = [left * cost, 0, (sold - brought) * cost];
          // Each posting rounds to a whole đồng: the stock and the cost can
          // share a unit's part 1 đồng apart, and nothing else can.
          const [stock, waits, gone] = moved;
          t.deepEqual(
            [waits, stock + gone, Math.abs(stock - expected[0]) <= 1],
            [0, expected[0] + expected[2], true],
            `${label}: ${String(moved)}`
          );
          await g.ties(t, label);
        }
      await closeAll();
      t.end();
    });

type Move = [what: string, units: number, of?: number];

/** One receipt at PRICE and what follows, each on the next day. */
async function story(g: Any, cameIn: number, line = {}) {
  const item = await g.item();
  let days = 0;
  const on = () => `2026-11-${String(++days).padStart(2, '0')}`;
  const receipt = await g.receive(
    [{ item, quantity: cameIn, rate: PRICE }],
    on()
  );
  const bills: Any[] = [];
  const sales: Any[] = [];
  const go = async ([what, units, of = 1]: Move) => {
    if (what === 'bill') {
      const values = {
        party: 'NCC',
        date: day(on()),
        account: g.acc('331'),
        backReference: receipt.name,
      };
      const row = { item, account: g.acc('3389'), rate: PRICE, tax: VAT };
      const its = [{ ...row, ...line, quantity: units }];
      bills.push(await g.post('PurchaseInvoice', values, its));
    } else if (what === 'sell') sales.push(await g.ship(item, on(), units));
    else if (what === 'note')
      await g.noteOf(bills[of - 1], on(), { [item]: units });
    else if (what === 'customer')
      await g.post(
        'Shipment',
        {
          party: 'KH',
          date: day(on()),
          returnAgainst: sales[of - 1].name,
        },
        [{ item, location: g.location, quantity: -units, rate: 150000 }]
      );
    else return await g.sendBack(receipt, item, on(), units, PRICE);
  };
  const draftBack = async (units: number) => {
    const doc = g.fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC',
      date: day(on()),
      returnAgainst: receipt.name,
    });
    const { location } = g;
    await doc.append('items', {
      item,
      location,
      quantity: -units,
      rate: PRICE,
    });
    return await doc.sync();
  };
  return { go, draftBack };
}

const amounts = async (g: Any) => {
  const all = await g.balances('1561', '3389', '632');
  return ['1561', '3389', '632'].map((k) => Math.round(all[k] ?? 0));
};
const needed = async (g: Any) =>
  (
    await g.fyo.db.getSingleValues({
      fieldname: MIN_APP_VERSION,
      parent: 'SystemSettings',
    })
  )[0]?.value;

/** Each ends with nothing on 3389. */
const LONGER: [what: string, cameIn: number, moves: Move[], sold: number][] = [
  [
    'the customer’s goods are from a sale without VAT, all billed is credited',
    8,
    [
      ['bill', 4],
      ['sell', 2],
      ['sell', 6],
      ['note', 4],
      ['customer', 1],
      ['back', 1],
      ['bill', 7],
    ],
    7,
  ],
  [
    'the customer’s goods are from a sale with VAT, credited on the other',
    5,
    [
      ['bill', 3],
      ['sell', 4],
      ['sell', 1],
      ['note', 3],
      ['customer', 1, 2],
      ['back', 1],
      ['bill', 4],
    ],
    4,
  ],
  [
    'the same, and customers brought all of it back',
    4,
    [
      ['bill', 2],
      ['sell', 2],
      ['sell', 2],
      ['note', 2],
      ['customer', 2],
      ['customer', 2, 2],
      ['back', 1],
      ['bill', 3],
      ['sell', 3],
    ],
    3,
  ],
  [
    'all is billed, and the goods go back in two parts',
    11,
    [
      ['bill', 11],
      ['sell', 11],
      ['note', 6],
      ['customer', 6],
      ['back', 3],
      ['back', 3],
    ],
    5,
  ],
  [
    'the bill for the rest was refused before (4 units, two sales)',
    4,
    [
      ['bill', 3],
      ['sell', 1],
      ['sell', 3],
      ['note', 2],
      ['customer', 3, 2],
      ['back', 2],
      ['note', 1],
      ['back', 1],
      ['bill', 1],
    ],
    1,
  ],
  [
    'no debit note before it: the last goods, one with a bill',
    4,
    [
      ['bill', 3],
      ['sell', 4],
      ['customer', 2],
      ['back', 2],
      ['note', 1],
    ],
    2,
  ],
  [
    'a bill between two returns, and the last goods go',
    4,
    [
      ['bill', 4],
      ['sell', 4],
      ['note', 3],
      ['customer', 3],
      ['back', 1],
      ['bill', 1],
      ['back', 2],
      ['note', 1, 2],
    ],
    1,
  ],
  [
    'the goods go back in two parts, and the rest is billed',
    11,
    [
      ['bill', 7],
      ['sell', 11],
      ['note', 5],
      ['customer', 5],
      ['back', 2],
      ['back', 3],
      ['bill', 4],
    ],
    6,
  ],
];

for (const { kind, cost, line } of KINDS)
  test(`379: ${kind}: a bill for some of the goods, and what comes after`, async (t) => {
    const g: Any = await goods('FIFO', kind as Any);
    for (const [what, cameIn, moves, sold] of LONGER) {
      const start = await amounts(g);
      const { go } = await story(g, cameIn, line);
      for (const move of moves) await go(move);
      const end = await amounts(g);
      const moved = end.map((n, i) => n - start[i]);
      t.deepEqual(moved, [0, 0, sold * cost], what);
      await g.ties(t, what);
    }
    await closeAll();
    t.end();
  });

test('379: what the note put on the goods sold stays off those in stock', async (t) => {
  const g: Any = await goods('FIFO', 'household');
  const { go } = await story(g, 8);
  const moves: Move[] = [
    ['bill', 4],
    ['sell', 2],
    ['sell', 6],
    ['note', 4],
    ['customer', 2],
  ];
  for (const move of moves) await go(move);
  t.deepEqual(await amounts(g), [180000, -800000, 620000], 'two are back');
  await go(['back', 1]);
  t.deepEqual(await amounts(g), [90000, -700000, 610000], 'one leaves');
  await g.ties(t, 'one leaves');
  await closeAll();
  t.end();
});

for (const { kind, line } of KINDS)
  test(`379: ${kind}: the approval says which way the amount goes`, async (t) => {
    const g: Any = await goods('FIFO', kind as Any);
    const vat = kind === 'household' ? { vat: true } : {};
    const usual: Move[] = [
      ['bill', 12],
      ['sell', 12],
      ['note', 3],
      ['customer', 3],
    ];
    // The customer's goods are from the sale that had none of it.
    const other: Move[] = [
      ['bill', 4],
      ['sell', 2],
      ['sell', 6],
      ['note', 4],
      ['customer', 1],
    ];
    // VAT goes onto the cost, a discount comes off it; `other` turns it round.
    for (const [cameIn, moves, back, carried, isTurned] of [
      [12, usual, 3, '22500.00', false],
      [8, other, 1, '10000.00', true],
    ] as [number, Move[], number, string, boolean][]) {
      const { go, draftBack } = await story(g, cameIn, line);
      for (const move of moves) await go(move);
      const doc = await draftBack(back);
      const read = async () => {
        const target = { schemaName: 'PurchaseReceipt', name: doc.name };
        const shown = await withReceiptDiscount(g.fyo, target);
        const { posted, ...rest } = shown.receiptDiscount as Any;
        return [posted, rest.vat, rest.carried, rest.carriedOff];
      };
      const isOff = isTurned === (kind === 'household');
      const says = [vat.vat, carried, isOff || undefined];
      t.deepEqual(await read(), [false, ...says], 'before it posts');
      await doc.submit();
      t.deepEqual(await read(), [true, ...says], 'and after');
    }
    await closeAll();
    t.end();
  });

test('379: an older Pacioli can’t open it after the last goods went, too', async (t) => {
  // No debit note: a part went to the goods sold, as none were left in stock.
  const g: Any = await goods('FIFO', 'household');
  const { go } = await story(g, 4);
  for (const move of [
    ['bill', 3],
    ['sell', 4],
    ['customer', 2],
  ] as Move[])
    await go(move);
  t.notOk(await needed(g), 'not before it');
  await go(['back', 2]);
  const isOut = !Version.gt(OFF_BILL_NEED, RUNNING);
  const needs = await needed(g);
  t.equal(needs, isOut ? OFF_BILL_NEED : RUNNING, 'needed now');
  if (isOut) t.ok(Version.gt(needs, '0.4.68'), 'v0.4.68 refuses it');
  await closeAll();
  t.end();
});

test('379: such a goods return cancelled, and entered again', async (t) => {
  const g: Any = await goods('FIFO', 'household');
  const { go } = await story(g, 12);
  const moves: Move[] = [
    ['bill', 12],
    ['sell', 11],
    ['note', 3],
    ['customer', 4],
  ];
  for (const move of moves) await go(move);
  // A return of goods without a bill is what an older Pacioli knows, too.
  const plain = await story(g, 5);
  await plain.go(['bill', 3]);
  await plain.go(['sell', 2]);
  await plain.go(['back', 1]);
  await plain.go(['bill', 1]);
  t.notOk(await needed(g), 'nothing yet that an older Pacioli misreads');
  const before = await amounts(g);
  const first = await go(['back', 3]);
  const after = await amounts(g);
  t.equal(after[1], 0, '3389 is empty');
  const isOut = !Version.gt(OFF_BILL_NEED, RUNNING);
  t.equal(await needed(g), isOut ? OFF_BILL_NEED : RUNNING, 'needed now');

  await first.cancel();
  t.deepEqual(await amounts(g), before, 'the cancel takes all of it back');
  await g.ties(t, 'cancelled');
  await go(['back', 3]);
  t.deepEqual(await amounts(g), after, 'and it comes again the same');
  await g.ties(t, 'again');
  await closeAll();
  t.end();
});

test('379: books that can’t tell whose units a note was for', async (t) => {
  // As when an amount on a posted note is for more than were billed.
  const { add, whereNoted } = BillParts.prototype;
  let asked = 0;
  BillParts.prototype.whereNoted = function () {
    asked++;
    return whereNoted.call(this);
  };
  try {
    const cost: number[] = [];
    for (const isUnsure of [false, true]) {
      BillParts.prototype.add = function (this: BillParts, e: Any) {
        const placed = add.call(this, e);
        if (isUnsure && e.kind === 'note') this.unsure = true;
        return placed;
      } as Any;
      const g: Any = await goods('FIFO', 'household');
      const { go } = await story(g, 8);
      for (const move of [
        ['bill', 4],
        ['sell', 2],
        ['sell', 6],
        ['note', 4],
        ['customer', 1],
      ] as Move[])
        await go(move);
      const before = await amounts(g);
      asked = 0;
      await go(['back', 1]);
      t.equal(asked > 0, !isUnsure, `asked: ${String(!isUnsure)}`);
      cost.push((await amounts(g))[2] - before[2]);
      await g.ties(t, isUnsure ? 'unsure' : 'sure');
      await closeAll();
    }
    t.deepEqual(cost, [-10_000, 0], 'unsure: the cost isn’t touched');
  } finally {
    Object.assign(BillParts.prototype, { add, whereNoted });
  }
  t.end();
});
