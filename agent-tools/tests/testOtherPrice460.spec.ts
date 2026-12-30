/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 460: a bill at another price than its goods receipt. The bill's draft,
 * the report "Goods received, not yet invoiced" and Month end say the same, and
 * Month end goes on until it is put right. Each case in a company that deducts
 * VAT and, where its VAT is part of the cost, in a household.
 * Made up; the amounts are đồng.
 */
import test from 'tape';
import {
  billAtOtherPrice,
  leftAtOtherPrice,
} from 'models/inventory/otherPrice';
import {
  afterNotes,
  comparePrices,
  isUnsure,
} from 'models/inventory/billedPrices';
import { otherPriceNote, otherPricesLeft } from '../otherPriceNote';
import { vatInCostNote } from '../vatInCost';
import { Any, closeAll } from './vatCompany287';
import { company as anywhere } from './linePrices358';
import { day, goods, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';
type Row = [quantity: number, rate: number, item?: number];

async function company(kind: string) {
  const g = (await goods('MovingAverage', kind as Any)) as Any;
  const items = [await g.item(), await g.item()];
  const account = g.acc('3389');
  const lines = (rows: Row[]) =>
    rows.map(([quantity, rate, i = 0]) => ({ item: items[i], quantity, rate }));
  const receive = (rows: Row[], date = '2026-08-01') =>
    g.receive(lines(rows), date);
  /** Asked while it is a draft, then posted. */
  const asked: Any[] = [];
  const bill = async (
    receipt: Any,
    rows: Row[],
    more: Any = {},
    line: Any = {}
  ) => {
    const doc = g.fyo.doc.getNewDoc(PI, {
      ...{ party: 'NCC', date: day('2026-08-05'), account: g.acc('331') },
      ...(receipt ? { backReference: receipt.name } : {}),
      ...more,
    });
    for (const l of lines(rows))
      await doc.append('items', { ...l, account, tax: VAT, ...line });
    await doc.sync();
    const ask = await billAtOtherPrice(doc);
    asked.push(ask ? Number(ask.amount.float) : 0);
    await doc.submit();
    return doc;
  };
  /** On the account by so much to its credit side, from the cost of sales. */
  const entry = async (amount: number, userRemark: string, more: Any = {}) => {
    const doc = g.fyo.doc.getNewDoc('JournalEntry', {
      ...{ date: day('2026-08-31'), entryType: 'Journal Entry', userRemark },
      ...more,
    });
    const [debit, credit] = [Math.max(-amount, 0), Math.max(amount, 0)];
    await doc.append('accounts', { account, debit, credit });
    await doc.append('accounts', {
      ...{ account: g.acc('632'), debit: credit, credit: debit },
    });
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** Goods back to the supplier, or a debit note at this price. */
  const back = (of: Any, quantity: number, rate = 80000) =>
    g.post(
      PR,
      { party: 'NCC', date: day('2026-08-06'), returnAgainst: of.name },
      [{ item: items[0], quantity: -quantity, rate, location: g.location }]
    );
  const note = (of: Any, quantity: number, rate: number) =>
    g.post(
      PI,
      {
        ...{ party: 'NCC', date: day('2026-08-07'), account: g.acc('331') },
        ...{ returnAgainst: of.name, returnReason: 'Price' },
      },
      [{ item: items[0], quantity: -quantity, rate, account, tax: VAT }]
    );
  const monthEnd = async (toDate = '2026-08-31') => {
    const its = await leftAtOtherPrice(g.fyo, toDate);
    return its
      ? {
          amounts: its.receipts.map((x) => Math.round(x.amount.float)),
          unnamed: Math.round(its.unnamed?.float ?? 0),
        }
      : null;
  };
  const report = async () =>
    (await g.read('get_received_not_billed', { asOf: '2026-12-31' })).receipts
      .flatMap((x: Any) => x.priceDifferences)
      .reduce((a: number, x: Any) => a - Number(x.difference), 0);
  return {
    g,
    items,
    receive,
    bill,
    asked,
    entry,
    back,
    note,
    monthEnd,
    report,
  };
}
type Company = Awaited<ReturnType<typeof company>>;

/** 8 came at 80,000. */
const ONE: Row[] = [[8, 80000]];
type Case = {
  what: string;
  run: (c: Company) => Promise<unknown>;
  /** What each draft asked about. */
  asked: number[];
  /** What Month end names of each goods receipt; none: silent. */
  left: number[];
  unnamed?: number;
  /** The report's differences, where they aren't those of the drafts. */
  report?: number;
};
const billed = async (c: Company, rate = 90000, quantity = 8) => {
  const receipt = await c.receive(ONE);
  return { receipt, bill: await c.bill(receipt, [[quantity, rate]]) };
};
const CASES: Case[] = [
  {
    what: 'the same price',
    run: (c) => billed(c, 80000),
    asked: [0],
    left: [],
  },
  { what: 'dearer', run: billed, asked: [-80000], left: [-80000] },
  {
    what: 'cheaper',
    run: (c) => billed(c, 70000),
    asked: [80000],
    left: [80000],
  },
  {
    what: '5 of 8 billed',
    run: (c) => billed(c, 90000, 5),
    asked: [-50000],
    left: [-50000],
  },
  {
    what: 'half a đồng for each unit is rounding',
    run: async (c) =>
      c.bill(await c.receive([[1000, 80000]]), [[1000, 80000.5]]),
    asked: [0],
    left: [],
    report: -500,
  },
  {
    what: '1 đồng for each of 10,000 isn’t',
    run: async (c) =>
      c.bill(await c.receive([[10000, 80000]]), [[10000, 80001]]),
    asked: [-10000],
    left: [-10000],
  },
  {
    what: 'one item at two prices on both',
    run: async (c) => {
      const rows: Row[] = [
        [5, 80000],
        [3, 100000],
      ];
      await c.bill(await c.receive(rows), rows);
    },
    asked: [0],
    left: [],
  },
  {
    what: 'at two prices, and two units more at the dearer one',
    run: async (c) =>
      c.bill(
        await c.receive([
          [5, 80000],
          [3, 100000],
        ]),
        [
          [3, 80000],
          [5, 100000],
        ]
      ),
    asked: [-40000],
    left: [-40000],
  },
  {
    what: 'two bills, the second one dearer',
    run: async (c) => {
      const receipt = await c.receive(ONE);
      await c.bill(receipt, [[5, 80000]]);
      await c.bill(receipt, [[3, 90000]]);
    },
    asked: [0, -30000],
    left: [-30000],
  },
  {
    what: 'two goods receipts that even out',
    run: async (c) => {
      await billed(c);
      await billed(c, 70000);
    },
    asked: [-80000, 80000],
    left: [-80000, 80000],
    report: 0,
  },
  {
    what: 'two items of one that even out',
    run: async (c) =>
      c.bill(
        await c.receive([
          [5, 80000],
          [5, 60000, 1],
        ]),
        [
          [5, 90000],
          [5, 50000, 1],
        ]
      ),
    asked: [0],
    left: [0],
  },
  {
    what: 'an entry that names the goods receipt',
    run: async (c) => {
      const { receipt } = await billed(c);
      await c.entry(80000, `For ${receipt.name}`);
    },
    asked: [-80000],
    left: [],
    report: 0,
  },
  {
    what: 'an entry that names the bill',
    run: async (c) => {
      const { bill } = await billed(c);
      await c.entry(80000, `For ${bill.name}`);
    },
    asked: [-80000],
    left: [],
    report: 0,
  },
  {
    what: 'an entry that names it, in the next month',
    run: async (c) => {
      const { receipt } = await billed(c);
      await c.entry(80000, `For ${receipt.name}`, { date: day('2026-09-30') });
    },
    asked: [-80000],
    left: [],
    report: 0,
  },
  {
    what: 'an entry that names it, on the next day',
    run: async (c) => {
      const { receipt } = await billed(c);
      await c.entry(80000, `For ${receipt.name}`, { date: day('2026-09-01') });
    },
    asked: [-80000],
    left: [],
    report: 0,
  },
  {
    what: 'an entry that names it, for too little',
    run: async (c) => {
      const { receipt } = await billed(c);
      await c.entry(60000, `For ${receipt.name}`);
    },
    asked: [-80000],
    left: [-20000],
  },
  {
    what: 'an entry that names it, the wrong way round',
    run: async (c) => {
      const { receipt } = await billed(c);
      await c.entry(-80000, `For ${receipt.name}`);
    },
    asked: [-80000],
    left: [-160000],
  },
  {
    what: 'one entry that names none, for all of two',
    run: async (c) => {
      await billed(c);
      await billed(c, 85000);
      await c.entry(120000, 'Price');
    },
    asked: [-80000, -40000],
    left: [],
  },
  {
    what: 'one entry that names none, for one of two',
    run: async (c) => {
      await billed(c);
      await billed(c, 85000);
      await c.entry(80000, 'Price');
    },
    asked: [-80000, -40000],
    left: [-80000, -40000],
    unnamed: 80000,
  },
  {
    what: 'one entry that names two, for both',
    run: async (c) => {
      const [a, b] = [await billed(c), await billed(c, 85000)];
      await c.entry(120000, `For ${a.receipt.name} and ${b.receipt.name}`);
    },
    asked: [-80000, -40000],
    left: [],
  },
  {
    what: 'three back, with their debit note',
    run: async (c) => {
      const { receipt, bill } = await billed(c);
      await c.back(receipt, 3);
      await c.note(bill, 3, 90000);
    },
    asked: [-80000],
    left: [-50000],
    report: -50000,
  },
  {
    what: 'three back before the bill',
    run: async (c) => {
      const receipt = await c.receive(ONE);
      await c.back(receipt, 3);
      await c.bill(receipt, [[5, 90000]]);
    },
    asked: [-50000],
    left: [-50000],
  },
  {
    what: 'a discount on the bill, which goes to the goods',
    run: async (c) =>
      c.bill(await c.receive(ONE), ONE, {}, { itemDiscountPercent: 10 }),
    asked: [0],
    left: [],
  },
  {
    what: 'a typed bill',
    run: async (c) => {
      await c.receive(ONE);
      await c.bill(null, [[8, 90000]]);
    },
    asked: [0],
    left: [],
  },
];

for (const { what, run, asked, left, unnamed = 0, report } of CASES)
  test(`another price: ${what}`, async (t) => {
    const c = await company('tt133');
    await run(c);
    t.deepEqual(c.asked, asked, 'the draft asks');
    const seen = await c.monthEnd();
    t.deepEqual(seen?.amounts ?? [], left, 'Month end names');
    t.equal(seen?.unnamed ?? 0, unnamed, 'what entries that name none took');
    t.equal(
      await c.report(),
      report ?? asked.reduce((a, n) => a + n, 0),
      'the report'
    );
    if (left.length)
      t.deepEqual(
        (await c.monthEnd('2026-12-31'))?.amounts,
        left,
        'and again later'
      );
    t.notOk(await c.monthEnd('2026-07-31'), 'not before it');
    t.end();
  });

/** Of an order of 10 at 100: goods in, bills with only the order, its closing. */
type Step = ['came' | 'billed', number, number] | ['closed'];
/** In thousands: what each draft asks about, and Month end after all of it. */
const ORDERS: [what: string, steps: Step[], asked: number[], left: number[]][] =
  [
    [
      'the bill for the next 5, at a new price, before they come',
      [
        ['came', 5, 100],
        ['billed', 5, 110],
      ],
      [0],
      [],
    ],
    [
      'and all in and billed',
      [
        ['came', 5, 100],
        ['billed', 5, 110],
        ['came', 5, 110],
        ['billed', 5, 100],
      ],
      [0, 0],
      [],
    ],
    [
      'one price, all came: a wrong bill of a part',
      [
        ['came', 4, 100],
        ['came', 6, 100],
        ['billed', 5, 110],
      ],
      [-50],
      [-50],
    ],
    [
      'two prices, some waits for its bill: not sure',
      [
        ['came', 4, 100],
        ['came', 6, 110],
        ['billed', 6, 115],
      ],
      [0],
      [],
    ],
    [
      'and sure once the rest is billed',
      [
        ['came', 4, 100],
        ['came', 6, 110],
        ['billed', 6, 115],
        ['billed', 4, 100],
      ],
      [0, 0],
      [-30],
    ],
    [
      'closed short: nothing more comes',
      [['came', 4, 100], ['closed'], ['billed', 4, 110]],
      [-40],
      [-40],
    ],
  ];
for (const [what, steps, asked, left] of ORDERS)
  test(`a bill with only its order: ${what}`, async (t) => {
    const c = await company('tt133');
    const { g, items } = c;
    const [item] = items;
    const { name: order } = await g.write('create_draft_purchase_order', {
      ...{ party: 'NCC', date: '2026-08-01' },
      items: [{ item, quantity: 10, rate: '100000', tax: VAT }],
    });
    await g.write('confirm_order', { order });
    const [{ name: orderItem }] = (await g.fyo.db.getAllRaw(
      'PurchaseOrderItem',
      { fields: ['name'], filters: { parent: order } }
    )) as Any[];
    for (const step of steps)
      if (step[0] === 'came')
        await g.post(PR, { party: 'NCC', date: day('2026-08-02'), order }, [
          {
            ...{ item, orderItem, location: g.location },
            ...{ quantity: step[1], rate: step[2] * 1000 },
          },
        ]);
      else if (step[0] === 'billed')
        await c.bill(
          null,
          [[step[1], step[2] * 1000]],
          { order },
          {
            orderItem,
          }
        );
      else await g.write('close_order', { order, reason: 'Enough' });
    t.deepEqual(
      c.asked,
      asked.map((n) => n * 1000),
      'the draft asks'
    );
    t.deepEqual(
      (await c.monthEnd())?.amounts ?? [],
      left.map((n) => n * 1000),
      'Month end names'
    );
    t.end();
  });

test('a bill with only its order: goods billed from their own receipt count', async (t) => {
  const { fyo } = (await company('tt133')).g;
  const line = (receipt: string, rate: number) => ({
    ...{ receipt, item: 'A', rate: fyo.pesa(rate) },
  });
  const came = [{ item: 'A', rate: fyo.pesa(110), quantity: 6, place: 'Kho' }];
  const isSo = (its: Any[], toCome: string[] = []) =>
    isUnsure('A', came, [], ['PREC-2'], { came: its, toCome: new Set(toCome) });
  t.notOk(isSo([line('PREC-2', 110)]), 'one price');
  t.ok(isSo([line('PREC-1', 100), line('PREC-2', 110)]), 'another receipt’s');
  t.notOk(isSo([line('PREC-1', 110), line('PREC-2', 110)]), 'at the same');
  t.ok(isSo([line('PREC-2', 110)], ['A']), 'still to come');
  t.end();
});

/** 8 came at 80,000 and were billed at 90,000; the notes of each case. */
const NOTES: [what: string, notes: Row[], left: number, forPrice: number][] = [
  ['units off at the bill’s price', [[3, 90000]], -50000, 0],
  ['the whole price difference', [[8, 10000]], -80000, 1],
  ['a part of it', [[8, 6000]], -80000, 1],
  [
    'two parts, together the whole',
    [
      [8, 6000],
      [8, 4000],
    ],
    -80000,
    2,
  ],
  ['more than the price differs by: units', [[2, 85000]], -60000, 0],
];
test('debit notes at another price than the bill’s, as other books have them', async (t) => {
  const { g } = await company('tt133');
  const pesa = (n: number) => g.fyo.pesa(n);
  const came = [{ item: 'A', rate: pesa(80000), quantity: 8, place: 'Kho' }];
  const line = ([quantity, rate]: Row) => ({
    ...{ item: 'A', invoice: 'PINV-1', rate: pesa(rate), quantity },
  });
  for (const [what, notes, left, forPrice] of NOTES) {
    const its = afterNotes(came, [line([8, 90000])], notes.map(line));
    t.equal(
      comparePrices(came, its.billed, true).differences.reduce(
        (a, x) => a - x.difference.float,
        0
      ),
      left,
      what
    );
    t.equal(its.forPrice.length, forPrice, `${what}: for the price`);
  }
  t.end();
});

test('a household: its VAT note asks on the draft, Month end names it', async (t) => {
  const c = await company('household');
  const receipt = await c.receive(ONE);
  const doc = c.g.fyo.doc.getNewDoc(PI, {
    ...{ party: 'NCC', date: day('2026-08-05'), account: c.g.acc('331') },
    backReference: receipt.name,
  });
  await doc.append('items', {
    ...{ item: c.items[0], quantity: 8, rate: 90000, tax: VAT },
    account: c.g.acc('3389'),
  });
  await doc.sync();
  t.ok(await billAtOtherPrice(doc), 'the price is another');
  t.equal(await otherPriceNote(doc), null, 'said once, not twice');
  t.ok(await vatInCostNote(doc), 'by the note on its VAT');
  await doc.submit();
  const [its] = (await leftAtOtherPrice(c.g.fyo, '2026-08-31'))?.receipts ?? [];
  const open = Object.entries(await c.g.gl(receipt, doc)).find(
    ([k]) => k === '3389'
  )?.[1];
  t.equal(-its.amount.float, open, 'all that is on the account');
  const said = await otherPricesLeft(c.g.fyo, '2026-08-31', {
    ...{ limit: 50, isYearEnd: false, isSaid: () => false },
  });
  t.match(said?.receipts[0].words.en ?? '', /, the bill’s VAT included\.$/);
  await c.entry(-its.amount.float, `For ${receipt.name}`);
  t.notOk(await leftAtOtherPrice(c.g.fyo, '2026-08-31'), 'and then silent');
  t.end();
});

test('a household: goods from their bill come in with its VAT', async (t) => {
  const c = await company('household');
  const bill = await c.bill(null, [[4, 42000]]);
  await c.g.post(
    PR,
    { party: 'NCC', date: day('2026-08-06'), backReference: bill.name },
    [{ item: c.items[0], quantity: 4, rate: 46200, location: c.g.location }]
  );
  t.equal(await c.monthEnd(), null, 'the same price');
  t.equal(await c.report(), 0, 'on the report as well');
  t.end();
});

// A line's part of the VAT is rounded for the whole bill: up to 1 đồng off.
test('a household: goods from their bill of several lines, in đồng', async (t) => {
  const c = await company('household');
  const { location } = c.g;
  const from = async (bill: Any, change?: (rows: Any[]) => void) => {
    const receipt = await bill.getStockTransfer();
    await receipt.set('date', day('2026-08-06'));
    for (const row of receipt.items) row.location = location;
    change?.(receipt.items);
    await receipt.sync();
    await receipt.submit();
    return receipt;
  };
  const open = async () => -(await c.g.balances('3389'))['3389'] || 0;
  const rows: Row[] = [
    [1, 71526],
    [2, 96299, 1],
  ];
  const right = await from(await c.bill(null, rows));
  t.deepEqual(
    right.items.map((l: Any) => l.rate.float),
    [78678, 105929],
    'the second one 0.1 more than its price with VAT'
  );
  t.equal(await open(), 0, 'nothing is left');
  t.equal(await c.monthEnd(), null, 'Month end is silent');
  t.equal(await c.report(), 0, 'the report as well');

  const net = await from(await c.bill(null, rows), (its) => {
    its[0].rate = c.g.fyo.pesa(71526);
    its[1].rate = c.g.fyo.pesa(96299);
  });
  t.equal(await open(), -26412, 'typed without VAT: all of the VAT is left');
  t.deepEqual((await c.monthEnd())?.amounts, [-26412], 'and named');
  await c.entry(26412, `For ${net.name}`);
  t.equal(await open(), 0);
  t.equal(await c.monthEnd(), null, 'silent after the entry');
  t.end();
});

// Its price with VAT, rounded once in dollars, isn't what the bill posted.
test('a household: goods from their bill in dollars, with its VAT', async (t) => {
  for (const [rate, exchangeRate] of [
    [3.94, 25340],
    [12.37, 26115],
    [4, 25000],
  ]) {
    const c = await company('household');
    const { fyo } = c.g;
    await fyo.doc
      .getNewDoc('Party', {
        ...{ name: 'Abroad', role: 'Supplier', currency: 'USD' },
        defaultAccount: c.g.acc('331'),
      })
      .sync();
    const usd = { party: 'Abroad', currency: 'USD', exchangeRate };
    const receive = async (bill: Any, more = 0) => {
      const receipt = await bill.getStockTransfer();
      await receipt.set('date', day('2026-08-06'));
      const [row] = receipt.items;
      row.location = c.g.location;
      row.rate = row.rate.add(more);
      await receipt.sync();
      await receipt.submit();
      return receipt;
    };
    const open = async () => -(await c.g.balances('3389'))['3389'] || 0;
    const what = `${rate} at ${exchangeRate}`;
    await receive(await c.bill(null, [[6, rate]], usd));
    t.ok(Math.abs(await open()) <= 3, `${what}: nothing is left but rounding`);
    t.equal(await c.monthEnd(), null, `${what}: Month end is silent`);
    t.equal(await c.report(), 0, `${what}: the report as well`);
    const before = await open();
    await receive(await c.bill(null, [[6, rate]], usd), 3000);
    const left = (await open()) - before;
    t.ok(left > 17000, `${what}: at another price some is left`);
    t.deepEqual((await c.monthEnd())?.amounts, [Math.round(left)], 'named');
  }
  t.end();
});

test('Month end’s words: nothing of 0, the sum of both ways', async (t) => {
  const read = async (c: Company) => {
    const said = await otherPricesLeft(c.g.fyo, '2026-08-31', {
      ...{ limit: 50, isYearEnd: true, isSaid: () => false },
    });
    for (const w of [said!.summary, said!.todo, said!.receipts[0].words])
      for (const text of Object.values(w))
        t.notOk(/[{}]|undefined/.test(text), 'no word left open');
    return said!;
  };
  const even = await company('tt133');
  await even.bill(
    await even.receive([
      [5, 80000],
      [5, 60000, 1],
    ]),
    [
      [5, 90000],
      [5, 50000, 1],
    ]
  );
  const said = await read(even);
  t.equal(said.summary.en, '1 goods receipt was billed at another price.');
  t.match(said.todo.en, /to your accountant before you close the year\. Is /);
  const both = await company('tt133');
  await billed(both);
  await billed(both, 70000);
  t.equal(
    (await read(both)).summary.en,
    '2 goods receipts were billed at another price: 160,000 đồng in all.'
  );
  t.end();
});

test('a batch: a bill that posts before it takes its price', async (t) => {
  const c = await company('tt133');
  const receipt = await c.receive([
    [5, 80000],
    [3, 100000],
  ]);
  const drafts = [];
  for (let i = 0; i < 2; i++) {
    const doc = c.g.fyo.doc.getNewDoc(PI, {
      ...{ party: 'NCC', date: day('2026-08-05'), account: c.g.acc('331') },
      backReference: receipt.name,
    });
    await doc.append('items', {
      ...{ item: c.items[0], quantity: 3, rate: 100000, tax: VAT },
      account: c.g.acc('3389'),
    });
    drafts.push(await doc.sync());
  }
  const [first, second] = drafts;
  t.equal(await billAtOtherPrice(second), null, 'alone it fits');
  const its = await billAtOtherPrice(second, [first.name]);
  t.equal(its?.amount.float, -60000, 'after the other one it doesn’t');
  t.end();
});

test('a company outside Vietnam, in dollars and cents', async (t) => {
  const c = await anywhere('United States', 'FIFO');
  const receipt = await c.receive([[10, 2.5]]);
  const draft = await c.bill([[10, 2.65]], false);
  t.equal((await billAtOtherPrice(draft))?.amount.float, -1.5);
  const words = (await otherPriceNote(draft))?.words.en ?? '';
  t.match(
    words,
    /10 at 2\.50 USD in \S+, 2\.65 USD on this bill\. 1\.50 USD would/
  );
  await draft.submit();
  const its = await leftAtOtherPrice(c.fyo, '2026-12-31');
  t.deepEqual(
    its?.receipts.map((x) => [x.receipt.receipt, x.amount.float]),
    [[receipt.name, -1.5]]
  );
  await c.fyo.close();
  t.end();
});

// The goods come in at what the bill posted for them, not at its price.
for (const kind of ['tt133', 'household'])
  for (const [more, line] of [
    [{ discountPercent: 10 }, {}],
    [{ setDiscountAmount: true, discountAmount: 55000 }, {}],
    [{}, { itemDiscountPercent: 10 }],
    [{ discountPercent: 5 }, { itemDiscountPercent: 10 }],
    [{ discountPercent: 10, discountAfterTax: true }, {}],
  ] as [Any, Any][])
    test(`${kind}: received from a bill with ${JSON.stringify([
      more,
      line,
    ])}`, async (t) => {
      const c = await company(kind);
      const doc = await c.bill(
        null,
        [
          [10, 100000],
          [3, 70001, 1],
        ],
        more,
        line
      );
      const from = async (change?: (rows: Any[]) => void) => {
        const receipt = await doc.getStockTransfer();
        await receipt.set('date', day('2026-08-06'));
        change?.(receipt.items);
        for (const row of receipt.items) row.location = c.g.location;
        await receipt.sync();
        await receipt.submit();
        return receipt;
      };
      const open = async () =>
        Math.round(-(await c.g.balances('3389'))['3389']) || 0;
      const first = await from((rows) => (rows[0].quantity = 4));
      t.equal(
        Number(first.items[0].rate.float) === 100000,
        kind === 'tt133' && !!more.discountAfterTax,
        'not at the price before the discount'
      );
      t.equal(await c.monthEnd(), null, 'some of them are here');
      const rest = await from();
      t.equal(await open(), 0, 'nothing is left');
      t.equal(await c.monthEnd(), null, 'all of them are');
      t.equal(await c.report(), 0, 'the report');
      await rest.cancel();
      await from((rows) => (rows[0].rate = c.g.fyo.pesa(120000)));
      const left = await open();
      t.ok(left > 0, 'the rest at another price');
      t.deepEqual((await c.monthEnd())?.amounts, [left], 'is named');
      t.end();
    });

test('close', async (t) => {
  await closeAll();
  t.end();
});
