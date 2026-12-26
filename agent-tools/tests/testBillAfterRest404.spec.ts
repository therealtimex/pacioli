/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 404: at average cost, a debit note takes units off their bill, and
 * they go back with a whole unit's VAT (or discount), of which the stock had
 * only a share. The return takes the rest off the goods that are gone, so the
 * next bill puts all of its own there, and nothing stays on goods received,
 * not yet invoiced.
 */
import test from 'tape';
import { AverageRests } from 'models/inventory/averageRest';
import { stockValueTie } from 'models/inventory/stockReads';
import { Any, closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

interface Case {
  billed: number;
  /** Of them, those that the debit note takes off; else all. */
  noted?: number;
  sold?: number;
  issued?: number;
  /** Brought back by the customer. */
  back?: number;
  returned: number;
  /** Units of another delivery, never billed, in before the return. */
  others?: number;
  /** The same before the first: units, price, and how many are sold first. */
  first?: [units: number, price: number, sold?: number];
  /** The return in lines, of these units. */
  lines?: number[];
  /** The return as 0.4.67 posted it: without an entry of its own. */
  old?: true;
  /** 1561, 3389, and the goods sold and issued, with VAT. */
  want: number[];
  /** With 10% off instead; where it isn't the same case. */
  less?: number[];
}
const CASES: Record<string, Case> = {
  'all sold, one brought back': {
    ...{ billed: 1, sold: 12, back: 1, returned: 1 },
    want: [0, 0, 1210000, 0],
    less: [0, 0, 990000, 0],
  },
  'some sold, the others go back': {
    ...{ billed: 6, sold: 8, back: 1, returned: 5 },
    want: [0, 0, 770000, 0],
    less: [0, 0, 630000, 0],
  },
  'issued, the others go back': {
    ...{ billed: 6, issued: 8, returned: 4 },
    want: [0, 0, 0, 880000],
    less: [0, 0, 0, 720000],
  },
  'beside other goods': {
    ...{ billed: 1, sold: 12, back: 1, returned: 1, others: 20 },
    want: [2000000, -2000000, 1210000, 0],
  },
  // The row takes 40,417 out of the stock: 50,000 of price less 9,583 of VAT.
  'beside dearer goods, all gone': {
    ...{ first: [12, 200000], billed: 1, sold: 23, returned: 1 },
    want: [0, -2400000, 3610000, 0],
  },
  'back in two lines': {
    ...{ billed: 6, sold: 8, back: 1, returned: 5, lines: [2, 3] },
    want: [0, 0, 770000, 0],
    less: [0, 0, 630000, 0],
  },
  // 2 stay, at the cheapest price: the entry has a part of what was short.
  'some stay': {
    ...{ billed: 2, sold: 8, returned: 2 },
    want: [220000, 0, 880000, 0],
    less: [180000, 0, 720000, 0],
  },
  'some stay, back in two lines': {
    ...{ billed: 2, sold: 8, returned: 2, lines: [1, 1] },
    want: [220000, 0, 880000, 0],
    less: [180000, 0, 720000, 0],
  },
  'some sold, some issued': {
    ...{ billed: 6, sold: 4, issued: 4, returned: 4 },
    want: [0, 0, 440000, 440000],
    less: [0, 0, 360000, 360000],
  },
  'some sold, some issued, with a part of the bill left': {
    ...{ billed: 6, noted: 4, sold: 4, issued: 4, returned: 4 },
    want: [0, 0, 440000, 440000],
  },
  // The sold ones had less of the VAT than the stock was short of.
  'some sold, some issued, all of the bill off': {
    ...{ billed: 4, sold: 4, issued: 4, returned: 4 },
    want: [0, 0, 426666, 453334],
  },
  // The entry is for the price as well: 16,667, of which 13,333 are VAT.
  'some stay, beside cheaper goods': {
    ...{ first: [12, 50000], billed: 2, sold: 20, returned: 2 },
    want: [120000, -600000, 1580000, 0],
  },
  // It has 4,000 of the 13,333 that are short, for both lines together.
  'some stay, a small entry, two lines': {
    ...{ first: [8, 70000], billed: 2, sold: 16, returned: 2, lines: [1, 1] },
    want: [169333, -560000, 1490667, 0],
  },
  // Its own goods were only issued; the cost of goods sold is the others'.
  'issued, others sold': {
    ...{ first: [5, 100000, 5], billed: 6, issued: 8, returned: 4 },
    want: [0, -500000, 491765, 888235],
  },
  'beside other goods, posted before': {
    ...{ billed: 1, sold: 12, back: 1, returned: 1, others: 20, old: true },
    want: [1990833, -1990833, 1210000, 0],
  },
};

for (const [what, x] of Object.entries(CASES))
  for (const kind of ['household', 'tt133'] as const) {
    const want = kind === 'tt133' ? x.less : x.want;
    if (!want) continue;
    test(`${what}, ${kind === 'tt133' ? 'a discount' : 'VAT'}`, async (t) => {
      const g = (await goods('MovingAverage', kind)) as Any;
      const a = await g.item();
      const more = kind === 'tt133' ? { itemDiscountPercent: 10 } : {};
      if (x.first)
        await g.receive(
          [{ item: a, quantity: x.first[0], rate: x.first[1] }],
          '2026-11-30'
        );
      const receipt = await g.receive(
        [{ item: a, quantity: 12, rate: 100000 }],
        '2026-12-01'
      );
      const bill = (quantity: number, on: string) =>
        g.post(
          'PurchaseInvoice',
          {
            party: 'NCC',
            date: day(on),
            account: g.acc('331'),
            backReference: receipt.name,
          },
          [
            {
              ...{ item: a, account: g.acc('3389'), rate: 100000 },
              ...{ tax: VAT, quantity, ...more },
            },
          ]
        );
      const first = await bill(x.billed, '2026-12-02');
      if (x.first?.[2]) await g.ship(a, '2026-12-02', x.first[2]);
      if (x.sold) {
        const sale = await g.ship(a, '2026-12-03', x.sold);
        if (x.back)
          await g.post(
            'Shipment',
            { party: 'KH', date: day('2026-12-04'), returnAgainst: sale.name },
            [
              {
                ...{ item: a, location: g.location, rate: 150000 },
                quantity: -x.back,
              },
            ]
          );
      }
      if (x.issued) await g.issue(a, '2026-12-03', x.issued);
      await g.noteOf(first, '2026-12-05', { [a]: x.noted ?? x.billed });
      if (x.others)
        await g.receive(
          [{ item: a, quantity: x.others, rate: 100000 }],
          '2026-12-05'
        );
      const { of } = AverageRests;
      if (x.old) AverageRests.of = () => Promise.resolve(null);
      try {
        if (x.lines)
          await g.post(
            'PurchaseReceipt',
            {
              party: 'NCC',
              date: day('2026-12-06'),
              returnAgainst: receipt.name,
            },
            x.lines.map((n) => ({
              ...{ item: a, location: g.location, rate: 100000 },
              quantity: -n,
            }))
          );
        else await g.sendBack(receipt, a, '2026-12-06', x.returned);
      } finally {
        AverageRests.of = of;
      }
      await bill(
        12 - x.returned - x.billed + (x.noted ?? x.billed),
        '2026-12-08'
      );
      const names = ['1561', '3389', '632', '6422'];
      const has = await g.balances(...names);
      t.deepEqual(
        names.map((n) => has[n] ?? 0),
        want
      );
      t.ok((await stockValueTie(g.fyo, '2026-12-31')).ties, 'the stock ties');
      t.end();
    });
  }

// Two receipts, both in before the sale: all of the first one's goods are sold,
// and others go back for those that its debit note took off their bill after
// they had gone. They leave at the receipt's price, as the note credited them.
interface Two {
  one: [units: number, price: number];
  two: [units: number, price: number];
  billed: number;
  sold: number;
  /** Brought back by the customer, before the note. */
  back?: number;
  noted: number;
  /** The return in lines, of these units. */
  lines: number[];
  /** Used, not sold. */
  issued?: true;
  /** What the return posts on goods received, not yet invoiced. */
  credit: number;
}
const TWO: Record<string, Two> = {
  'one price, none left': {
    ...{ one: [9, 120000], two: [14, 120000], billed: 8, sold: 20 },
    ...{ noted: 3, lines: [3], credit: 360000 },
  },
  'the first dearer, none left': {
    ...{ one: [9, 120000], two: [14, 90000], billed: 8, sold: 20 },
    ...{ noted: 3, lines: [3], credit: 360000 },
  },
  'the first cheaper, none left, in two lines': {
    ...{ one: [9, 90000], two: [14, 120000], billed: 8, sold: 20 },
    ...{ noted: 3, lines: [1, 2], credit: 270000 },
  },
  'one of them left': {
    ...{ one: [10, 120000], two: [10, 100000], billed: 8, sold: 15 },
    ...{ noted: 4, lines: [4], credit: 480000 },
  },
  'used, not sold': {
    ...{ one: [9, 120000], two: [14, 120000], billed: 8, sold: 20 },
    ...{ noted: 3, lines: [3], issued: true, credit: 360000 },
  },
  'one brought back by the customer': {
    ...{ one: [9, 120000], two: [14, 120000], billed: 8, sold: 20, back: 1 },
    ...{ noted: 4, lines: [4], credit: 480000 },
  },
};
for (const [what, x] of Object.entries(TWO))
  for (const kind of ['household', 'tt133'] as const)
    test(`two receipts, ${what}, ${kind}`, async (t) => {
      const g = (await goods('MovingAverage', kind)) as Any;
      const a = await g.item();
      const isLess = kind === 'tt133';
      const [one, two] = [
        await g.receive(
          [{ item: a, quantity: x.one[0], rate: x.one[1] }],
          '2026-12-01'
        ),
        await g.receive(
          [{ item: a, quantity: x.two[0], rate: x.two[1] }],
          '2026-12-01'
        ),
      ];
      const bill = (of: Any, quantity: number, rate: number, on: string) =>
        g.post(
          'PurchaseInvoice',
          {
            ...{ party: 'NCC', date: day(on), account: g.acc('331') },
            backReference: of.name,
          },
          [
            {
              ...{ item: a, account: g.acc('3389'), rate, tax: VAT, quantity },
              ...(isLess ? { itemDiscountPercent: 10 } : {}),
            },
          ]
        );
      const first = await bill(one, x.billed, x.one[1], '2026-12-02');
      const sale = x.issued
        ? await g.issue(a, '2026-12-03', x.sold)
        : await g.ship(a, '2026-12-03', x.sold);
      if (x.back)
        await g.post(
          'Shipment',
          { party: 'KH', date: day('2026-12-04'), returnAgainst: sale.name },
          [
            {
              ...{ item: a, location: g.location, rate: 150000 },
              quantity: -x.back,
            },
          ]
        );
      await g.noteOf(first, '2026-12-05', { [a]: x.noted });
      const open = async () => (await g.balances('3389'))['3389'] ?? 0;
      const before = await open();
      await g.post(
        'PurchaseReceipt',
        { party: 'NCC', date: day('2026-12-06'), returnAgainst: one.name },
        x.lines.map((n) => ({
          ...{ item: a, location: g.location, rate: x.one[1] },
          quantity: -n,
        }))
      );
      t.equal((await open()) - before, x.credit, 'the return');
      const returned = x.lines.reduce((n, q) => n + q, 0);
      const rest = x.one[0] - returned - (x.billed - x.noted);
      if (rest) await bill(one, rest, x.one[1], '2026-12-07');
      await bill(two, x.two[0], x.two[1], '2026-12-08');
      const left = x.one[0] + x.two[0] - x.sold + (x.back ?? 0) - returned;
      if (left) await g.ship(a, '2026-12-09', left);
      const paid =
        ((x.one[0] - returned) * x.one[1] + x.two[0] * x.two[1]) *
        (isLess ? 0.9 : 1.1);
      const has = await g.balances('1561', '3389', '632', '6422');
      t.deepEqual(
        [has['1561'] ?? 0, has['3389'] ?? 0],
        [0, 0],
        'nothing stays in stock, or received and not billed'
      );
      t.equal((has['632'] ?? 0) + (has['6422'] ?? 0), Math.round(paid), 'cost');
      t.ok((await stockValueTie(g.fyo, '2026-12-31')).ties, 'the stock ties');
      t.end();
    });

// What happens to one receipt's goods, or two's, in this order. What a debit
// note took off its bill goes back before goods that a bill is for.
const STEPS: Record<string, { steps: string; back: number[] }> = {
  // The last unit of the second return is billed: it goes at the bill's price.
  'back twice, the last one billed': {
    steps:
      'in 9, in 14, bill 8 of 1, sell 18, note 3, back 3 to 1, back 2 to 1, note 1, bill 14 of 2',
    back: [360000, 252000],
  },
  'one receipt, brought back after the note': {
    steps:
      'in 9, bill 8 of 1, sell 9, note 3, customer 3, back 3 to 1, bill 1 of 1',
    back: [360000],
  },
  'one receipt, more brought back after the note': {
    steps:
      'in 9, bill 8 of 1, sell 9, note 3, customer 5, back 3 to 1, bill 1 of 1',
    back: [360000],
  },
  // The return took the second receipt's goods, and its bill was put in the
  // books by that. Cancelled under it, that receipt's last bill was refused.
  'a return cancelled after a bill of the other receipt': {
    steps:
      'in 11, in 10, bill 4 of 1, sell 20, note 1, back 1 to 1, bill 5 of 2, refuse return 1 for bill 2, cancel bill 2, cancel return 1, bill 8 of 1, bill 10 of 2',
    back: [120000],
  },
  // Cancelled under the later one, 12,000 stayed on 3389.
  'a return cancelled after another one': {
    steps:
      'in 6, bill 2 of 1, sell 5, note 1, back 1 to 1, in 6, back 3 to 1, refuse return 1 for return 2, cancel return 2, cancel return 1, bill 5 of 1, bill 6 of 2',
    // One was still there when the note came: it goes with its VAT.
    back: [132000, 360000],
  },
  // Only the second one has a stock entry of its own: it counted on the first.
  'a plain return cancelled before one with its own entry': {
    steps:
      'in 6, bill 3 of 1, sell 5, customer 1, note 2, back 1 to 1, back 1 to 1, refuse return 1 for return 2, cancel return 2, cancel return 1, bill 5 of 1',
    back: [132000, 132000],
  },
  // A sale took the last one after it: what that settled goes with the cancel.
  'a return cancelled after a sale that took the last one': {
    steps:
      'in 4, bill 1 of 1, sell 3, customer 1, note 1, back 1 to 1, sell 1, cancel return 1, bill 4 of 1',
    back: [132000],
  },
  // Neither has a stock entry of its own: as before issue 404.
  'a plain return cancelled after another one': {
    steps:
      'in 10, back 2 to 1, back 3 to 1, cancel return 1, cancel return 2, bill 10 of 1',
    back: [240000, 360000],
  },
};
for (const [what, { steps, back }] of Object.entries(STEPS))
  test(what, async (t) => {
    const g = (await goods('MovingAverage', 'household')) as Any;
    const a = await g.item();
    const receipts: Any[] = [];
    const went: number[] = [];
    let [n, left, kept] = [0, 0, 0];
    let first: Any;
    let sale: Any;
    const posted: Record<string, { doc: Any; units: number }[]> = {
      bill: [],
      return: [],
    };
    for (const step of [...steps.split(', '), 'sell']) {
      const [what, units, , no] = step.split(' ');
      if (what === 'cancel' || what === 'refuse') {
        // `refuse return 1 for bill 2`: it names what goes first.
        const [, kind, at, , by, byAt] = step.split(' ');
        const { doc, units: back } = posted[kind][Number(at) - 1];
        const said = await (
          await g.fyo.doc.getDoc(doc.schemaName, doc.name)
        )
          .cancel()
          .then(() => '')
          .catch((e: Error) => e.message);
        const names = by && posted[by][Number(byAt) - 1].doc.name;
        const isGoods = by === 'return' ? 'goods return' : by;
        t.equal(
          said.split(':')[0],
          by ? `First cancel ${isGoods} ${names}, then ${doc.name}` : '',
          step
        );
        if (what === 'cancel' && kind === 'return') {
          left += back;
          kept += back;
        }
        continue;
      }
      const x = units ? Number(units) : left;
      const receipt = receipts[Number(no) - 1];
      if (!x) continue;
      const on = `2026-12-${String(++n).padStart(2, '0')}`;
      if (what === 'in') {
        const line = { item: a, quantity: x, rate: 120000 };
        receipts.push(await g.receive([line], on));
        left += x;
        kept += x;
      } else if (what === 'bill') {
        const bill = await g.post(
          'PurchaseInvoice',
          {
            ...{ party: 'NCC', date: day(on), account: g.acc('331') },
            backReference: receipt.name,
          },
          [
            {
              ...{ item: a, account: g.acc('3389'), rate: 120000 },
              ...{ tax: VAT, quantity: x },
            },
          ]
        );
        first ??= bill;
        posted.bill.push({ doc: bill, units: x });
      } else if (what === 'sell') {
        sale = await g.ship(a, on, x);
        left -= x;
      } else if (what === 'customer') {
        await g.post(
          'Shipment',
          { party: 'KH', date: day(on), returnAgainst: sale.name },
          [{ item: a, location: g.location, quantity: -x, rate: 150000 }]
        );
        left += x;
      } else if (what === 'note') await g.noteOf(first, on, { [a]: x });
      else {
        const before = (await g.balances('3389'))['3389'] ?? 0;
        const doc = await g.sendBack(receipt, a, on, x, 120000);
        posted.return.push({ doc, units: x });
        went.push(((await g.balances('3389'))['3389'] ?? 0) - before);
        left -= x;
        kept -= x;
      }
    }
    t.deepEqual(went, back, 'the returns');
    const has = await g.balances('1561', '3389', '632');
    t.deepEqual(
      [has['1561'] ?? 0, has['3389'] ?? 0, has['632']],
      [0, 0, kept * 132000]
    );
    t.ok((await stockValueTie(g.fyo, '2026-12-31')).ties, 'the stock ties');
    t.end();
  });

// The last ones go back to the first receipt, which has none left: they are
// the second one's. So its last bill finds no goods of it in stock, and all of
// its VAT is cost. It was put on a stock without goods.
test('the last goods go back to the other receipt', async (t) => {
  const g = (await goods('MovingAverage', 'household')) as Any;
  const a = await g.item();
  const bill = (of: Any, quantity: number, on: string) =>
    g.post(
      'PurchaseInvoice',
      {
        ...{ party: 'NCC', date: day(on), account: g.acc('331') },
        backReference: of.name,
      },
      [
        {
          ...{ item: a, account: g.acc('3389'), rate: 120000 },
          ...{ tax: VAT, quantity },
        },
      ]
    );
  const [one, two] = [
    await g.receive([{ item: a, quantity: 8, rate: 120000 }], '2026-12-01'),
    await g.receive([{ item: a, quantity: 6, rate: 120000 }], '2026-12-01'),
  ];
  const first = await bill(two, 5, '2026-12-02');
  await g.ship(a, '2026-12-03', 8);
  await g.noteOf(first, '2026-12-05', { [a]: 5 });
  await g.sendBack(two, a, '2026-12-06', 5, 120000);
  await g.sendBack(one, a, '2026-12-07', 1, 120000);
  await bill(one, 7, '2026-12-08');
  await bill(two, 1, '2026-12-09');
  const has = await g.balances('1561', '3389', '632');
  t.deepEqual(
    [has['1561'] ?? 0, has['3389'] ?? 0, has['632']],
    [0, 0, 8 * 132000]
  );
  t.ok((await stockValueTie(g.fyo, '2026-12-31')).ties, 'the stock ties');
  t.end();
});

// Goods go back three times, beside dearer ones. The last return empties the
// stock and has no difference of its own: what the first left short of its VAT
// is in the cost all the same, so the last bill has room for all of its own.
test('what an earlier return left short, with nothing left', async (t) => {
  const g = (await goods('MovingAverage', 'household')) as Any;
  const a = await g.item();
  const bill = (of: Any, quantity: number, rate: number, on: string) =>
    g.post(
      'PurchaseInvoice',
      {
        ...{ party: 'NCC', date: day(on), account: g.acc('331') },
        backReference: of.name,
      },
      [{ item: a, account: g.acc('3389'), rate, tax: VAT, quantity }]
    );
  const [one, two] = [
    await g.receive([{ item: a, quantity: 12, rate: 120000 }], '2026-12-01'),
    await g.receive([{ item: a, quantity: 8, rate: 110000 }], '2026-12-01'),
  ];
  const first = await bill(two, 3, 110000, '2026-12-02');
  const sale = await g.ship(a, '2026-12-03', 18);
  await g.post(
    'Shipment',
    { party: 'KH', date: day('2026-12-04'), returnAgainst: sale.name },
    [{ item: a, location: g.location, rate: 150000, quantity: -2 }]
  );
  await g.noteOf(first, '2026-12-05', { [a]: 3 });
  for (const [quantity, on] of [
    [1, '2026-12-06'],
    [2, '2026-12-07'],
    [1, '2026-12-08'],
  ] as const)
    await g.sendBack(two, a, on, quantity, 110000);
  await bill(one, 12, 120000, '2026-12-09');
  await bill(two, 4, 110000, '2026-12-10');
  const has = await g.balances('1561', '3389', '632');
  t.deepEqual(
    [has['1561'] ?? 0, has['3389'] ?? 0, has['632']],
    [0, 0, 12 * 132000 + 4 * 121000]
  );
  t.ok((await stockValueTie(g.fyo, '2026-12-31')).ties, 'the stock ties');
  t.end();
});

// 8 at one place, 4 of them billed, and 4 at another. 1 went back from there as
// 0.4.67 posted it, and left that place 1 unit's VAT short. The next return isn't for that:
// 10,000 of the last bill stay on goods received, not yet invoiced, as before.
test('right after a return posted before, from another place', async (t) => {
  const g = (await goods('MovingAverage', 'household')) as Any;
  const a = await g.item();
  const receipt = await g.receive(
    [
      { item: a, quantity: 8, rate: 100000, location: 'Kho 2' },
      { item: a, quantity: 4, rate: 100000 },
    ],
    '2026-12-01'
  );
  const bill = (quantity: number, on: string) =>
    g.post(
      'PurchaseInvoice',
      {
        ...{ party: 'NCC', date: day(on), account: g.acc('331') },
        backReference: receipt.name,
      },
      [
        {
          ...{ item: a, account: g.acc('3389'), rate: 100000 },
          ...{ tax: VAT, quantity },
        },
      ]
    );
  const back = (on: string, quantity: number, location: string) =>
    g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: day(on), returnAgainst: receipt.name },
      [{ item: a, location, quantity: -quantity, rate: 100000 }]
    );
  const first = await bill(4, '2026-12-02');
  await g.ship(a, '2026-12-03', 3);
  await g.ship(a, '2026-12-03', 4, 'Kho 2');
  await g.noteOf(first, '2026-12-04', { [a]: 4 });
  await g.receive([{ item: a, quantity: 20, rate: 100000 }], '2026-12-04');
  const { of } = AverageRests;
  AverageRests.of = () => Promise.resolve(null);
  try {
    await back('2026-12-05', 1, g.location);
  } finally {
    AverageRests.of = of;
  }
  await g.ship(a, '2026-12-06', 20);
  await back('2026-12-07', 3, 'Kho 2');
  await bill(8, '2026-12-08');
  const has = await g.balances('1561', '3389', '632');
  t.deepEqual(
    [has['1561'], has['3389'], has['632']],
    [110000, -1990000, 2760000]
  );
  t.ok((await stockValueTie(g.fyo, '2026-12-31')).ties, 'the stock ties');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
