/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: at average cost, a bill's discount comes off the goods of its own
 * line, told by their price; and goods go back at their line's price after a
 * rounding. First in, first out does both already, so it is the measure.
 */
import { receiptDiscountParts } from 'models/inventory/receiptDiscount';
import { BY_PRICE_NEED } from 'models/needVersion';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { withDbTransaction } from 'models/dbTransaction';
import { withReturnReason } from 'tests/helpers';
import { RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
/** Units, price, discount in percent. */
type Line = [number, number, number];
type Before = 'sell' | 'move' | 'issue' | 'back';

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

/** A receipt, what happens to its goods, and then a bill made for it. */
async function billAfter(
  method: typeof METHODS[number],
  /** Units, their price, and their place if it isn't the first one. */
  came: [number, number, string?][],
  bill: Line[],
  before: [Before, number][] = [],
  /** One to use again: with goods of its own, bills don't touch. */
  company?: Any
) {
  const g: Any = company ?? (await goods(method, 'tt133'));
  const item = await g.item();
  const receipt = await g.receive(
    came.map(([quantity, rate, location = g.location]) => ({
      item,
      quantity,
      rate,
      location,
    })),
    '2026-11-02'
  );
  // Goods of the first line go back to the supplier.
  const back = (name: string, date: string, units: number) =>
    g.post(P, { party: 'NCC', date: day(date), returnAgainst: receipt.name }, [
      {
        item: name,
        location: came[0][2] ?? g.location,
        quantity: -units,
        rate: came[0][1],
      },
    ]);
  for (const [i, [what, units]] of before.entries())
    await { sell: g.ship, move: g.move, issue: g.issue, back }[what](
      item,
      `2026-11-${String(3 + i).padStart(2, '0')}`,
      units
    );
  const doc = g.fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    account: g.acc('331'),
    date: day('2026-11-10'),
    backReference: receipt.name,
  });
  for (const [quantity, price, off] of bill)
    await doc.append('items', {
      item,
      account: g.acc('3389'),
      tax: VAT,
      quantity,
      rate: g.fyo.pesa(price),
      ...(off ? { itemDiscountPercent: off } : {}),
    });
  await doc.sync();
  const drafted = await say(g, doc.name);
  await (await g.fyo.doc.getDoc(PI, doc.name)).submit();
  const posted = await say(g, doc.name);
  const gl = await g.gl(await g.fyo.doc.getDoc(PI, doc.name));
  return { g, item, receipt, bill: doc, drafted, posted, gl };
}

const K = 1000;
/** Came, billed, before the bill; then what comes off stock and off cost. */
const CASES: [
  string,
  [number, number][],
  Line[],
  [Before, number][],
  { stock: number; cost: number }
][] = [
  [
    'the discount is on goods that are still to come',
    [[5, 80 * K]],
    [
      [8, 100 * K, 10],
      [5, 80 * K, 0],
    ],
    [],
    { stock: 0, cost: 0 },
  ],
  [
    'the discount is on the goods that came',
    [[5, 80 * K]],
    [
      [8, 100 * K, 0],
      [5, 80 * K, 10],
    ],
    [],
    { stock: 40000, cost: 0 },
  ],
  ...[
    [2, 0, 1],
    [0, 2, 1],
    [0, 1, 2],
  ].map((order): typeof CASES[number] => [
    `a discount on the whole bill, lines ${order.join(' ')}`,
    [
      [5, 80 * K],
      [3, 60 * K],
    ],
    order.map(
      (i) =>
        (
          [
            [5, 80 * K, 10],
            [3, 60 * K, 10],
            [9, 100 * K, 10],
          ] as Line[]
        )[i]
    ),
    [],
    { stock: 58000, cost: 0 },
  ]),
  [
    'the receipt was entered at the price after the discount',
    [[5, 90 * K]],
    [
      [5, 90 * K, 0],
      [5, 100 * K, 10],
    ],
    [],
    { stock: 0, cost: 0 },
  ],
  [
    'all of them were sold before the bill',
    [[5, 80 * K]],
    [
      [7, 100 * K, 10],
      [5, 80 * K, 10],
    ],
    [['sell', 5]],
    { stock: 0, cost: 40000 },
  ],
  [
    'more units at one price than came at it, and some sold',
    [
      [5, 80 * K],
      [3, 60 * K],
    ],
    [
      [9, 80 * K, 10],
      [3, 60 * K, 10],
    ],
    [['sell', 4]],
    { stock: 29000, cost: 29000 },
  ],
  [
    'all of them were moved before the bill',
    [[5, 80 * K]],
    [
      [7, 100 * K, 10],
      [5, 80 * K, 10],
    ],
    [['move', 5]],
    { stock: 40000, cost: 0 },
  ],
  [
    'some went back before the bill, which has more at their price than are left',
    [
      [5, 80 * K],
      [3, 60 * K],
    ],
    [
      [4, 80 * K, 10],
      [3, 60 * K, 10],
      [9, 100 * K, 10],
    ],
    [['back', 2]],
    { stock: 42000, cost: 0 },
  ],
];

test('issue 379: a discount is on the goods at its own line’s price', async (t) => {
  for (const method of METHODS) {
    const g = await goods(method, 'tt133');
    for (const [name, came, bill, before, want] of CASES) {
      // First in, first out, what was sold isn't the average of the lines.
      if (method === 'FIFO' && came.length > 1 && before.length) continue;
      const x = await billAfter(method, came, bill, before, g);
      const off = (account: string) => Math.round(0 - (x.gl[account] ?? 0));
      const got = { stock: off('1561'), cost: off('632') };
      t.same(got, want, `${method}: ${name}`);
      if (method !== 'FIFO')
        t.same(x.posted, x.drafted, 'the posted page says what the draft said');
    }
    await closeAll();
  }
  t.end();
});

test('issue 379: a bill that posted before this rule reads as it posted', async (t) => {
  const g: Any = await goods('MovingAverage', 'tt133');
  const bill = g.fyo.doc.getNewDoc(PI);
  const proto = Object.getPrototypeOf(bill) as {
    beforeSubmit: () => Promise<void>;
  };
  await closeAll();
  const before = proto.beforeSubmit;
  // As v0.4.75 split it: the first line had 5 of its 8 on the goods that came.
  proto.beforeSubmit = async function (this: Any) {
    await before.call(this);
    const zero = this.fyo.pesa(0);
    const [line] = this.items;
    this._receiptParts = [
      {
        index: 0,
        row: line.name,
        item: line.item,
        location: 'Stores',
        batch: '',
        receipt: this.backReference,
        units: 8,
        left: 5,
        discount: this.fyo.pesa(80000),
        inStock: this.fyo.pesa(50000),
        sold: zero,
        back: this.fyo.pesa(30000),
      },
    ];
  };
  try {
    const x = await billAfter(
      'MovingAverage',
      [[5, 80 * K]],
      [
        [8, 100 * K, 10],
        [5, 80 * K, 0],
      ]
    );
    t.same(x.drafted, [], 'by this rule nothing of it is on these goods');
    t.equal(x.gl['1561'], -50000, 'it had taken 50,000 off them');
    t.same(x.posted, [[0, 8, 80000, 50000, 0, 30000]], 'and says so');
  } finally {
    proto.beforeSubmit = before;
    await closeAll();
  }
  t.end();
});

test('issue 379: a bill from before issue 221 is corrected in its lines’ order', async (t) => {
  const g: Any = await goods('MovingAverage', 'tt133');
  const proto = Object.getPrototypeOf(g.fyo.doc.getNewDoc(PI)) as {
    beforeSubmit: () => Promise<void>;
  };
  await closeAll();
  const before = proto.beforeSubmit;
  // It left its whole discount on goods received, not yet invoiced.
  proto.beforeSubmit = async function (this: Any) {
    await before.call(this);
    this._receiptParts = [];
  };
  try {
    const x = await billAfter(
      'MovingAverage',
      [[5, 80 * K]],
      [
        [8, 100 * K, 10],
        [5, 80 * K, 10],
      ]
    );
    t.notOk(x.gl['1561'], 'nothing came off the goods');
    const doc = await x.g.fyo.doc.getDoc(PI, x.bill.name);
    const parts = await receiptDiscountParts(doc, {
      asOf: '2026-11-30',
      less: [],
    });
    t.same(
      parts.filter((p) => !p.inStock.isZero()).map((p) => p.index),
      [0],
      'the first line had those that came'
    );
  } finally {
    proto.beforeSubmit = before;
    await closeAll();
  }
  t.end();
});

test('issue 379: at average cost as first in, first out', async (t) => {
  for (const [name, kind, came, bill] of [
    [
      'two lines at the price of those that came',
      'tt133',
      [[5, 80 * K]],
      [
        [6, 80 * K, 10],
        [4, 80 * K, 5],
        [9, 100 * K, 10],
      ],
    ],
  ] as [string, 'tt133' | 'household', [number, number][], Line[]][]) {
    const off: number[] = [];
    for (const method of METHODS) {
      const g = await goods(method, kind);
      const x = await billAfter(method, came, bill, [], g);
      off.push(Math.round(0 - (x.gl['1561'] ?? 0)));
      await closeAll();
    }
    t.ok(off[0] > 0, `${name}: the discount comes off the goods`);
    t.equal(off[1], off[0], `${name}: the same`);
  }
  t.end();
});

test('issue 379: in another currency a price fits as it converts, or as it was entered', async (t) => {
  const CAME: [string, number, number][] = [
    ['as it converts', 6, 41796.235],
    ['to two decimals', 6, 41796.24],
    ['to two decimals, many units', 500, 41796.24],
    ['in whole units', 6, 41796],
    ['in whole units, many units', 500, 41796],
  ];
  const off: Record<string, number[]> = {};
  for (const method of METHODS) {
    const g: Any = await goods(method, 'tt133');
    const account = g.acc('331');
    const party = { name: 'Abroad', role: 'Supplier', currency: 'USD' };
    await g.fyo.doc
      .getNewDoc('Party', { ...party, defaultAccount: account })
      .sync();
    const head = { party: 'Abroad', date: day('2026-11-04') };
    const usd = { ...head, account, currency: 'USD', exchangeRate: 24731.5 };
    for (const [name, quantity, came] of CAME) {
      const item = await g.item();
      const { name: backReference } = await g.post(P, head, [
        { item, location: g.location, quantity, rate: g.fyo.pesa(came) },
      ]);
      const line = { item, account: g.acc('3389'), tax: VAT };
      const own = { quantity, rate: g.fyo.pesa(1.69), itemDiscountPercent: 10 };
      const bill = await g.post(PI, { ...usd, backReference }, [
        { ...line, quantity: 2, rate: g.fyo.pesa(1.35) },
        { ...line, ...own },
      ]);
      if (bill.currency !== 'USD') t.fail(`${name}: the bill isn't in USD`);
      const gl = await g.gl(bill);
      (off[name] ??= []).push(Math.round(0 - (gl['1561'] ?? 0)));
    }
    await closeAll();
  }
  // 10% of 10.14 and of 845.00 USD.
  const want: Record<number, number> = { 6: 24978, 500: 2089812 };
  for (const [name, quantity, came] of CAME) {
    const [fifo, average] = off[name];
    t.equal(average, want[quantity], `${name}: its own discount`);
    if (came === 41796.235)
      t.equal(fifo, average, `${name}: as first in, first out`);
  }
  t.end();
});

test('issue 379: where the rule isn’t needed, nothing is told by it', async (t) => {
  const twoPrices: Line[] = [
    [8, 100 * K, 10],
    [5, 80 * K, 10],
  ];
  const onePrice: Line[] = [
    [5, 80 * K, 10],
    [5, 80 * K, 10],
  ];
  for (const [name, method, bill, sold] of [
    ['first in, first out', 'FIFO', twoPrices, 0],
    ['first in, first out, all sold', 'FIFO', twoPrices, 5],
    ['lines at one price', 'MovingAverage', onePrice, 0],
  ] as [string, typeof METHODS[number], Line[], number][]) {
    const { g, bill: doc } = await billAfter(
      method,
      [[5, 80 * K]],
      bill,
      sold ? [['sell', sold]] : []
    );
    const rows = (await g.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['lots'],
      filters: { referenceName: doc.name },
    })) as { lots: string }[];
    t.notOk(
      rows.some((r) => /byPrice/.test(r.lots)),
      `${name}: no mark`
    );
    if (!sold) t.ok(rows.length, `${name}: the goods have its discount`);
    const told = await receiptDiscountParts(
      await g.fyo.doc.getDoc(PI, doc.name, { skipDocumentCache: true })
    );
    t.ok(told.length, `${name}: its discount is told`);
    t.notOk(
      told.some((p) => p.byPrice),
      `${name}: not by price`
    );
    t.notOk(
      g.fyo.singles.SystemSettings.minAppVersion,
      `${name}: any version opens it`
    );
    await closeAll();
  }
  t.end();
});

/** What is said of each line, over all places. */
const perLine = (parts: number[][]) => {
  const out: Record<string, number[]> = {};
  for (const [index, , ...amounts] of parts)
    out[index] = amounts.map((n, i) => (out[index]?.[i] ?? 0) + n);
  return out;
};

test('issue 379: a posted page says what its draft said, line by line', async (t) => {
  const TWO = 'Kho 2';
  for (const [name, came, bill, before] of [
    [
      'all sold, one line has more than came at its price',
      [
        [2, 80 * K],
        [3, 60 * K],
      ],
      [
        [2, 60 * K, 5],
        [4, 80 * K, 5],
        [3, 60 * K, 10],
      ],
      [
        ['back', 1],
        ['sell', 4],
      ],
    ],
    [
      'all sold, some went back, and others are to come',
      [
        [2, 80 * K],
        [5, 60 * K],
        [3, 80 * K],
      ],
      [
        [5, 60 * K, 10],
        [5, 80 * K, 5],
        [5, 100 * K, 5],
        [2, 80 * K, 5],
        [5, 60 * K, 10],
      ],
      [
        ['back', 1],
        ['sell', 9],
      ],
    ],
    [
      'prices with the VAT in them, all sold, and others are to come',
      [
        [3, 88 * K],
        [5, 66 * K],
      ],
      [
        [3, 80 * K, 10],
        [1, 60 * K, 5],
        [5, 60 * K, 0],
        [8, 100 * K, 5],
      ],
      [['sell', 8]],
    ],
    [
      'in two places, some went back',
      [
        [5, 80 * K, TWO],
        [6, 60 * K, TWO],
        [1, 80 * K],
      ],
      [
        [8, 100 * K, 5],
        [6, 60 * K, 5],
        [6, 80 * K, 5],
        [2, 80 * K, 0],
      ],
      [['back', 1]],
    ],
    [
      'all of them went back',
      [[5, 80 * K]],
      [
        [3, 100 * K, 10],
        [5, 80 * K, 10],
      ],
      [['back', 5]],
    ],
  ] as [string, [number, number, string?][], Line[], [Before, number][]][]) {
    const g = await goods('MovingAverage', 'household');
    const x = await billAfter('MovingAverage', came, bill, before, g);
    const parts = [...x.drafted, ...x.posted];
    t.ok(parts.length && parts.flat().every(Number.isFinite), `${name}: told`);
    if (name === 'all of them went back')
      t.notOk(x.gl['1561'] || x.gl['632'], `${name}: nothing on the goods`);
    else t.same(perLine(x.posted), perLine(x.drafted), `${name}: the same`);
    await closeAll();
  }
  t.end();
});

test('issue 379: prices with the VAT in them, in any order of the lines', async (t) => {
  const own: Line[] = [
    [5, 80 * K, 10],
    [3, 60 * K, 0],
  ];
  const toCome: Line = [9, 100 * K, 10];
  const off: number[] = [];
  for (const bill of [
    [...own, toCome],
    [toCome, ...own],
  ]) {
    const g = await goods('MovingAverage', 'household');
    const came: [number, number][] = [
      [5, 88 * K],
      [3, 66 * K],
    ];
    const x = await billAfter('MovingAverage', came, bill, [], g);
    off.push(Math.round(0 - (x.gl['1561'] ?? 0)));
    await closeAll();
  }
  t.equal(off[0], 40000, 'its own discount comes off the goods');
  t.equal(off[1], off[0], 'the same with the goods to come first');
  t.end();
});

test('issue 379: a posted bill says the same after goods went back', async (t) => {
  for (const [name, bill, isBy] of [
    [
      'by price',
      [
        [9, 100 * K, 10],
        [5, 80 * K, 10],
        [3, 60 * K, 10],
      ],
      true,
    ],
    // Only the return makes it one for more than the receipt has.
    [
      'for just what came in',
      [
        [3, 60 * K, 0],
        [5, 80 * K, 10],
      ],
      false,
    ],
  ] as [string, Line[], boolean][]) {
    const { g, item, receipt, posted, ...x } = await billAfter(
      'MovingAverage',
      [
        [5, 80 * K],
        [3, 60 * K],
      ],
      bill
    );
    const marks = (
      (await g.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
        fields: ['lots'],
        filters: { referenceName: x.bill.name },
      })) as { lots: string }[]
    ).map((r) => !!JSON.parse(r.lots)[0].byPrice);
    t.ok(marks.length && marks.every((m) => m === isBy), `${name}: its mark`);
    // An older version would read it in the lines' order.
    const needs = isBy
      ? Version.gt(BY_PRICE_NEED, RUNNING)
        ? RUNNING
        : BY_PRICE_NEED
      : '';
    const { minAppVersion } = g.fyo.singles.SystemSettings;
    t.equal(minAppVersion || '', needs, `${name}: who may open the file`);
    await g.post(
      P,
      {
        party: 'NCC',
        date: day('2026-11-20'),
        returnAgainst: receipt.name,
      },
      [{ item, location: g.location, quantity: -4, rate: 80 * K }]
    );
    t.same(await say(g, x.bill.name), posted, `${name}: the same after it`);
    const doc = await g.fyo.doc.getDoc(PI, x.bill.name);
    const then = await receiptDiscountParts(doc, { asOf: '2026-11-10' });
    const sums = (parts: { index: number; inStock: Any }[]) =>
      parts.map((p) => [p.index, p.inStock.float]).sort((a, b) => a[0] - b[0]);
    t.same(
      sums(then.filter((p) => !p.discount.isZero())),
      posted.map((p) => [p[0], p[3]]),
      `${name}: also as of its day`
    );
    await closeAll();
  }
  t.end();
});

test('issue 379: a bill with nothing on the goods here has nothing to correct', async (t) => {
  const { g, bill } = await billAfter(
    'MovingAverage',
    [[5, 80 * K]],
    [
      [8, 100 * K, 10],
      [5, 80 * K, 0],
    ]
  );
  const doc = await g.fyo.doc.getDoc(PI, bill.name);
  const parts = await receiptDiscountParts(doc, {
    asOf: '2026-11-30',
    less: [],
  });
  t.same(
    parts.filter((p) => !p.discount.isZero()),
    []
  );
  await closeAll();
  t.end();
});

test('issue 379: goods go back at their line’s price after a rounding', async (t) => {
  // Two lines at one price, whose costs are rounded: 69,999.33 and 69,999.50.
  const lines: Line[] = [
    [6, 77777, 10],
    [5, 30000, 10],
    [2, 77777, 10],
  ];
  const cost = lines.map(([q, p, o]) => Math.round(q * p * (1 - o / 100)) / q);
  for (const method of METHODS)
    for (const isTurned of [false, true]) {
      const g: Any = await goods(method, 'tt133');
      const item = await g.item();
      const bill = await g.post(
        PI,
        { party: 'NCC', account: g.acc('331'), date: day('2026-11-02') },
        lines.map(([quantity, rate, itemDiscountPercent]) => ({
          item,
          account: g.acc('3389'),
          tax: VAT,
          quantity,
          rate,
          itemDiscountPercent,
        }))
      );
      const receipt = await g.post(
        P,
        { party: 'NCC', date: day('2026-11-03'), backReference: bill.name },
        lines.map(([quantity], i) => ({
          item,
          location: g.location,
          quantity,
          rate: cost[i],
        }))
      );
      const { name } = await g.write('create_draft_credit_note', {
        invoiceType: PI,
        invoice: bill.name,
        date: '2026-11-04',
        returnReason: 'Hàng lỗi',
        lines: [
          { item, line: 2, quantity: 3 },
          { item, line: 3, quantity: 2 },
        ],
      });
      await (await g.fyo.doc.getDoc(PI, name)).submit();
      const rows = [
        { item, location: g.location, quantity: -3, rate: cost[1] },
        { item, location: g.location, quantity: -2, rate: cost[2] },
      ];
      const back = await g.post(
        P,
        {
          party: 'NCC',
          date: day('2026-11-05'),
          returnAgainst: receipt.name,
          backReference: name,
        },
        isTurned ? rows.reverse() : rows
      );
      const right = Math.round(3 * cost[1] + 2 * cost[2]);
      const said = `${method}${isTurned ? ', lines turned' : ''}`;
      t.equal(Math.round((await g.gl(back))['3389']), right, said);
      await closeAll();
    }
  t.end();
});

/**
 * Bills of one receipt, all of whose goods were sold, so without stock
 * entries. Each but the last has a debit note, or there was nothing to bill.
 */
async function billsOfSold(count: number) {
  const g: Any = await goods('MovingAverage', 'tt133');
  const item = await g.item();
  const came = [{ item, quantity: 2, rate: 80 * K }];
  const receipt = await g.receive(came, '2026-11-02');
  await g.ship(item, '2026-11-03', 2);
  const bills: string[] = [];
  const line = { item, account: g.acc('3389'), itemDiscountPercent: 10 };
  const head = {
    party: 'NCC',
    account: g.acc('331'),
    date: day('2026-11-10'),
    backReference: receipt.name,
  };
  for (let i = 0; i < count; i++) {
    if (i) {
      const last = await g.fyo.doc.getDoc(PI, bills[i - 1]);
      const note = withReturnReason(await last.getReturnDoc()) as Any;
      await note.set('date', day('2026-11-10'));
      await note.sync();
      await note.submit();
    }
    // Only the first can have goods still to come.
    const { name } = await g.post(PI, head, [
      ...(i ? [] : [{ ...line, quantity: 3, rate: 100 * K }]),
      { ...line, quantity: 2, rate: 80 * K },
    ]);
    bills.push(name);
  }
  return { g, bills };
}

test('issue 379: bills without stock entries ask only for those before them', async (t) => {
  const { g, bills } = await billsOfSold(2);
  const all = async () => [await say(g, bills[0]), await say(g, bills[1])];
  const before = await all();
  t.same(
    before.map((x) => x.map((p) => p[4])),
    [[16000], [16000]],
    'each takes its own line’s discount off the cost'
  );
  const rows = (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name', 'referenceName'],
    filters: { referenceName: ['in', bills] },
  })) as { name: string; referenceName: string }[];
  const created = '2026-11-10T03:00:00.000Z';
  const by = { reason: 'made-up rows', by: 'test' };
  await runLedgerMigration(g.fyo, { name: 'one-ms', ...by }, async (w) => {
    for (const { name } of rows) await w.update({ name, created } as Any);
  });
  t.same(await all(), before, 'also when they posted in one millisecond');
  let read = 0;
  try {
    await withDbTransaction(g.fyo, () =>
      runLedgerMigration(g.fyo, { name: 'no-rows', ...by }, async (w) => {
        for (const r of rows)
          if (r.referenceName === bills[0]) await w.delete(r.name);
        read = (await all()).length;
        throw new Error('put back');
      })
    );
  } catch (e) {
    if (!/put back/.test((e as Error).message)) throw e;
  }
  t.equal(read, 2, 'and without the entries of one, it ends');
  await closeAll();
  t.end();
});
