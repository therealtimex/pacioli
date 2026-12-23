/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 302 (task wo1): a supplier's discount before tax follows the goods of
 * its receipt: on the stock at any place, on the account they were used on,
 * on goods made of them, and on the cost of goods sold for those sold.
 *
 * By hand: 10 units received at 100,000 and a bill with 10% off, so 10,000 a
 * unit and 100,000 in all. 331 has 900,000 and 3389 is cleared at 1,000,000.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { restoreDiscountOnGoods } from 'models/inventory/receiptDiscount';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { Any, closeAll, PI } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const OFF = { tax: null, itemDiscountPercent: 10 };
type Before = (g: Goods, item: string) => Promise<Doc[]>;

const use = (
  g: Goods,
  item: string,
  quantity: number,
  number = '6422',
  more: Any = {}
) =>
  g.post(
    'StockMovement',
    { movementType: 'MaterialIssue', date: day('2026-08-05') },
    [
      {
        item,
        fromLocation: g.location,
        quantity,
        rate: 100000,
        account: g.acc(number),
        ...more,
      },
    ]
  );
const produce = (
  g: Goods,
  from: string,
  quantity: number,
  to: string,
  made: number,
  date = '2026-08-04'
) =>
  g.post('StockMovement', { movementType: 'Manufacture', date: day(date) }, [
    { item: from, fromLocation: g.location, quantity, rate: 100000 },
    { item: to, toLocation: g.location, quantity: made, rate: 100000 },
  ]);

/** What happens before the bill, and where its 100,000 goes. */
const CASES: [string, Before, Record<string, number>][] = [
  ['nothing left', async () => [], { '1561': -100000 }],
  [
    '4 used as an expense',
    async (g, a) => [await use(g, a, 4)],
    { '6422': -40000, '1561': -60000 },
  ],
  [
    '4 used as a prepaid cost',
    async (g, a) => [await use(g, a, 4, '242')],
    { '242': -40000, '1561': -60000 },
  ],
  [
    '4 used in construction',
    async (g, a) => [await use(g, a, 4, '2411')],
    { '2411': -40000, '1561': -60000 },
  ],
  [
    '4 moved to another warehouse',
    async (g, a) => [await g.move(a, '2026-08-05', 4)],
    { '1561': -100000 },
  ],
  [
    '4 moved, 2 of them used there',
    async (g, a) => [
      await g.move(a, '2026-08-04', 4),
      await g.issue(a, '2026-08-05', 2, 'Kho 2'),
    ],
    { '6422': -20000, '1561': -80000 },
  ],
  [
    '2 sold, 3 used',
    async (g, a) => [await g.ship(a, '2026-08-04', 2), await use(g, a, 3)],
    { '632': -20000, '6422': -30000, '1561': -50000 },
  ],
  [
    '4 made into 2 others, in stock',
    async (g, a) => [await produce(g, a, 4, await g.item(), 2)],
    { '1561': -100000 },
  ],
  [
    '4 made into 4 others: 1 sold, 1 used, 2 in stock',
    async (g, a) => {
      const b = await g.item();
      return [
        await produce(g, a, 4, b, 4),
        await g.ship(b, '2026-08-05', 1),
        await use(g, b, 1),
      ];
    },
    { '632': -10000, '6422': -10000, '1561': -80000 },
  ],
  [
    '4 made into 2, and those into 1 more, sold',
    async (g, a) => {
      const [b, c] = [await g.item(), await g.item()];
      return [
        await produce(g, a, 4, b, 2, '2026-08-03'),
        await produce(g, b, 2, c, 1),
        await g.ship(c, '2026-08-05', 1),
      ];
    },
    { '632': -40000, '1561': -60000 },
  ],
  [
    '4 made into two kinds, 3 to 1 by worth, the dearer one sold',
    async (g, a) => {
      const [b, c] = [await g.item(), await g.item()];
      const made = await g.post(
        'StockMovement',
        { movementType: 'Manufacture', date: day('2026-08-04') },
        [
          { item: a, fromLocation: g.location, quantity: 4, rate: 100000 },
          { item: b, toLocation: g.location, quantity: 1, rate: 300000 },
          { item: c, toLocation: g.location, quantity: 1, rate: 100000 },
        ]
      );
      return [made, await g.ship(b, '2026-08-05', 1)];
    },
    { '632': -30000, '1561': -70000 },
  ],
];

/** One receipt, what came before the bill, and the bill with 10% off. */
const billed = async (g: Goods, before: Before, old = false) => {
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-08-01'
  );
  const docs = await before(g, a);
  const stock = await worths(g);
  const bill = old
    ? await oldBill(g, r, a)
    : await g.billOf(r, '2026-08-10', { [a]: OFF });
  return { a, r, docs, stock, bill };
};

/** As a bill posted before this: what had left is on the cost of goods sold. */
const oldBill = async (g: Goods, r: Doc, a: string) => {
  const draft = g.billOf;
  const proto = Object.getPrototypeOf(g.fyo.doc.getNewDoc(PI)) as {
    beforeSubmit: () => Promise<void>;
  };
  const before = proto.beforeSubmit;
  proto.beforeSubmit = async function (this: Any) {
    await before.call(this);
    for (const p of this._receiptParts) {
      delete p.issued;
      delete p.made;
    }
  };
  try {
    const bill = await draft(r, '2026-08-10', { [a]: OFF });
    await g.fyo.db.update(PI, { name: bill.name!, discountPostedTo: null });
    await bill.load();
    return bill;
  } finally {
    proto.beforeSubmit = before;
  }
};

const worths = async (g: Goods) => {
  const out: Record<string, number> = {};
  for (const r of (await g.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['item', 'location', 'value'],
  })) as Any[]) {
    const k = `${r.item as string} ${r.location as string}`;
    out[k] = (out[k] ?? 0) + Number(r.value);
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
};
const again = async (g: Goods, d: Doc) =>
  (await g.fyo.doc.getDoc(d.schemaName, d.name!, {
    skipDocumentCache: true,
  })) as Any;
const refusal = async (g: Goods, d: Doc) => {
  try {
    await (await again(g, d)).cancel();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
const mark = async (g: Goods, d: Doc) =>
  (
    (await g.fyo.db.getAllRaw(PI, {
      fields: ['discountPostedTo'],
      filters: { name: d.name! },
    })) as Any[]
  )[0].discountPostedTo;

/** Units of an item still in stock, everywhere. */
const unitsOf = async (g: Goods, item: string) =>
  (
    (await g.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['quantity'],
      filters: { item },
    })) as Any[]
  ).reduce((n: number, r) => n + Number(r.quantity), 0);

for (const method of METHODS) {
  for (const [what, before, to] of CASES)
    test(`#302 ${method}: ${what}`, async (t) => {
      const g = await goods(method);
      const { a, docs, stock, bill } = await billed(g, before);
      t.deepEqual(
        await g.gl(bill),
        { '331': -900000, '3389': 1000000, ...to },
        'the discount is where the goods are'
      );
      t.equal(await mark(g, bill), 'Goods');
      await g.ties(t, 'billed');

      const view = (await withReceiptDiscount(g.fyo, bill as Any))
        .receiptDiscount!;
      const sum = (f: (r: Any) => Any[]) =>
        view.rows.flatMap(f).reduce((n, x) => n + Number(x), 0);
      t.equal(
        sum((r) => [r.inStock, r.sold]),
        100000,
        'read back in full'
      );
      t.equal(
        sum((r) => (r.issued ?? []).map((x: Any) => x.amount)),
        ['6422', '242', '2411'].reduce((n, k) => n - (to[k] ?? 0), 0),
        'and so is what is on the accounts'
      );
      t.deepEqual(
        view.rows
          .flatMap((r) => r.issued ?? [])
          .filter((x) => x.notExpense)
          .map((x) => x.account.split(' ')[0]),
        ['242', '2411'].filter((k) => to[k]),
        'a prepaid cost or an asset is said not to follow by itself'
      );

      const note = await g.noteOf(bill, '2026-08-12', { [a]: 10 });
      const here = await unitsOf(g, a);
      t.deepEqual(
        await g.gl(bill, note),
        here ? { '1561': -10000 * here, '3389': 10000 * here } : {},
        'a debit note for all of it puts it back where it was, but for the units still in stock (issue 323)'
      );
      t.deepEqual(
        await worths(g),
        Object.fromEntries(
          Object.entries(stock).map(([k, v]) => [
            k,
            k.startsWith(`${a} `) ? Number(v) * 0.9 : v,
          ])
        ),
        'the stock too, item by item'
      );
      await (await again(g, note)).cancel();

      for (const d of [...docs].reverse())
        t.ok(
          (await refusal(g, d)).includes(bill.name!),
          `${d.name!} isn't cancelled under the bill, which is named`
        );
      await (await again(g, bill)).cancel();
      t.deepEqual(await worths(g), stock, 'the bill cancelled: as before it');
      for (const d of [...docs].reverse())
        t.equal(await refusal(g, d), '', `then ${d.name!} can be cancelled`);
      await g.ties(t, 'all cancelled');
    });

  test(`#302 ${method}: a bill posted before keeps its rows`, async (t) => {
    for (const [what, before] of [CASES[1], CASES[8]]) {
      const g = await goods(method);
      const { a, docs, bill } = await billed(g, before, true);
      const rows = await g.gl(bill);
      t.equal(rows['632'], -40000, `${what}: 632 has it all`);
      t.equal(await mark(g, bill), null);
      const read = (await withReceiptDiscount(g.fyo, bill as Any))
        .receiptDiscount!;
      t.notOk(
        read.rows.some((r) => r.issued ?? r.made),
        'and is read so'
      );
      const note = await g.noteOf(bill, '2026-08-12', { [a]: 10 });
      const here = await unitsOf(g, a);
      t.deepEqual(
        await g.gl(bill, note),
        { '1561': -10000 * here, '3389': 10000 * here },
        'its debit note goes to 632, but for the units still in stock'
      );
      await (await again(g, note)).cancel();
      t.ok(
        (await refusal(g, docs[docs.length - 1])).includes(bill.name!),
        'a cancel under it is refused too'
      );
      t.deepEqual(await restoreDiscountOnGoods(g.fyo), [], 'nothing to mark');
      await g.ties(t, what);
    }
  });
}

test('#302: goods used after the bill: a debit note goes to their account', async (t) => {
  const g = await goods('FIFO');
  const { a, bill } = await billed(g, async () => []);
  const issue = await g.issue(a, '2026-08-11', 4);
  t.deepEqual(await g.gl(issue), { '6422': 360000, '1561': -360000 });
  const note = await g.noteOf(bill, '2026-08-12', { [a]: 10 });
  t.deepEqual(await g.gl(note), {
    '331': 900000,
    '3389': -940000,
    '6422': 40000,
  });
  t.equal(await refusal(g, issue).then((m) => m.includes(note.name!)), true);
  await g.ties(t, 'noted');
});

test('#302: the cost centre of what used the goods, or none', async (t) => {
  const g = await goods('FIFO');
  for (const name of ['Xưởng', 'Văn phòng'])
    await g.fyo.doc.getNewDoc('CostCenter', { name }).sync();
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-08-01'
  );
  const line = (quantity: number, costCenter?: string) => ({
    item: a,
    fromLocation: g.location,
    quantity,
    rate: 100000,
    account: g.acc('6422'),
    ...(costCenter ? { costCenter } : {}),
  });
  await g.post(
    'StockMovement',
    { movementType: 'MaterialIssue', date: day('2026-08-05') },
    [line(1, 'Xưởng'), line(2, 'Văn phòng'), line(3)]
  );
  const bill = await g.billOf(r, '2026-08-10', { [a]: OFF });
  const byCentre = async (d: Doc) =>
    Object.fromEntries(
      (
        (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['costCenter', 'debit', 'credit'],
          filters: { referenceName: d.name!, account: g.acc('6422') },
        })) as Any[]
      ).map((x) => [
        String(x.costCenter ?? ''),
        Number(x.debit) - Number(x.credit),
      ])
    );
  const want = { Xưởng: -10000, 'Văn phòng': -20000, '': -30000 };
  t.deepEqual(await byCentre(bill), want);
  const note = await g.noteOf(bill, '2026-08-12', { [a]: 10 });
  t.deepEqual(
    await byCentre(note),
    { Xưởng: 10000, 'Văn phòng': 20000, '': 30000 },
    'and back the same way'
  );
});

test('#302: with VAT that is deducted: the VAT stays on 1331', async (t) => {
  const g = await goods('FIFO', 3);
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-08-01'
  );
  const used = await use(g, a, 4);
  const bill = await g.billOf(r, '2026-08-10', {
    [a]: { itemDiscountPercent: 10 },
  });
  t.deepEqual(await g.gl(bill), {
    '331': -990000,
    '1331': 90000,
    '3389': 1000000,
    '6422': -40000,
    '1561': -60000,
  });
  await g.ties(t, 'with VAT');
  t.ok(
    (await refusal(g, used)).includes(bill.name!),
    'the bill goes first here too, for its discount alone'
  );
});

test('#302: a file an older version had: marked again from its rows', async (t) => {
  const g = await goods('FIFO');
  const made = await billed(g, CASES[7][1]);
  const used = await billed(g, CASES[1][1]);
  const moved = await billed(g, CASES[4][1]);
  const kept = await billed(g, CASES[1][1], true);
  const all = [made, used, moved].map((x) => x.bill as Invoice);
  for (const b of all)
    await g.fyo.db.update(PI, { name: b.name!, discountPostedTo: null });
  const found = await restoreDiscountOnGoods(g.fyo);
  t.deepEqual(found, all.map((b) => b.name!).sort(), 'the three');
  t.equal(await mark(g, kept.bill), null, 'the one posted before stays');

  // VAT that followed moved goods, and no discount: nothing to mark.
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-08-01'
  );
  await g.move(a, '2026-08-05', 4);
  const vat = await g.billOf(r, '2026-08-10', { [a]: {} });
  t.equal(await mark(g, vat), null, 'its submit marks none either');
  t.deepEqual(await restoreDiscountOnGoods(g.fyo), [], 'no other');
});

/**
 * Against another way to the same books: with the goods received at 90,000
 * from the start, and a bill at that price, every account and every item is
 * worth the same in the end. Random histories, before and after the bill;
 * DISCOUNT_SEEDS="<first> <count>" runs others.
 */
const [firstSeed, seeds] = (process.env.DISCOUNT_SEEDS ?? '1 6')
  .split(' ')
  .map(Number);
for (let seed = firstSeed; seed < firstSeed + seeds; seed++)
  test(`#302: history ${seed} ends as if received at the lower price`, async (t) => {
    const method =
      METHODS.find((m) => m === process.env.DISCOUNT_METHOD) ??
      METHODS[seed % 2];
    const run = async (rate: number, off: boolean) => {
      let x = seed * 7919 + 1;
      const pick = (n: number) => {
        x = (x * 48271) % 2147483647;
        return x % n;
      };
      const g = await goods(method);
      const items = [await g.item(), await g.item(), await g.item()];
      const said: string[] = [];
      const madeOnce = new Set<number>();
      const madeTwice = new Set<number>();
      let mixed = false;
      const r = await g.receive(
        [{ item: items[0], quantity: 24, rate }],
        '2026-08-01'
      );
      const have = new Map([[`0 ${g.location}`, 24]]);
      const add = (k: string, n: number) => have.set(k, (have.get(k) ?? 0) + n);
      const step = async (date: string) => {
        const there = [...have].filter(([, n]) => n > 0);
        if (!there.length) return;
        const [key, n] = there[pick(there.length)];
        const [i, at] = [Number(key[0]), key.slice(2)];
        const q = 1 + pick(Math.min(n, 7));
        const kind = ['sell', 'use', 'move', 'make'][pick(4)];
        // One move can bring goods made at two costs into one lot. Which of
        // them leave it first is a rule (receiptUnits.ts), not their average.
        if (kind === 'move' && madeTwice.has(i - 1)) mixed = true;
        said.push(`${date.slice(8)} ${kind} ${q} of ${key}`);
        const line = { item: items[i], fromLocation: at, quantity: q, rate };
        const to = at === g.location ? 'Kho 2' : g.location;
        if (kind === 'sell') await g.ship(items[i], date, q, at);
        else if (kind === 'use')
          await g.post(
            'StockMovement',
            { movementType: 'MaterialIssue', date: day(date) },
            [{ ...line, account: g.acc(['6422', '242'][pick(2)]) }]
          );
        else if (kind === 'move') {
          await g.post(
            'StockMovement',
            { movementType: 'MaterialTransfer', date: day(date) },
            [{ ...line, toLocation: to }]
          );
          add(`${i} ${to}`, q);
        } else {
          // Never back into what it was made from.
          if (i === 2) {
            said.pop();
            return;
          }
          // By average cost, goods made twice at two costs leave at their
          // average, and the discount by lot.
          if (method === 'MovingAverage' && madeOnce.has(i)) mixed = true;
          (madeOnce.has(i) ? madeTwice : madeOnce).add(i);
          const made = 1 + pick(5);
          await g.post(
            'StockMovement',
            { movementType: 'Manufacture', date: day(date) },
            [line, { item: items[i + 1], toLocation: to, quantity: made, rate }]
          );
          add(`${i + 1} ${to}`, made);
        }
        add(key, -q);
      };
      for (let d = 2; d < 9; d++) await step(`2026-08-0${d}`);
      await g.billOf(r, '2026-08-10', {
        [items[0]]: off ? OFF : { tax: null },
      });
      /** Nothing is worth something where there are no units of it. */
      const empty = async (at: string) => {
        const left = new Map<string, number>();
        for (const e of (await g.fyo.db.getAllRaw('StockLedgerEntry', {
          fields: ['item', 'location', 'quantity'],
        })) as Any[]) {
          const k = `${e.item as string} ${e.location as string}`;
          left.set(k, (left.get(k) ?? 0) + Number(e.quantity));
        }
        t.deepEqual(
          Object.keys(await worths(g)).filter((k) => !left.get(k)),
          [],
          `${at}: no value without goods`
        );
      };
      const accounts = async () => {
        const out: Record<string, number> = {};
        for (const e of (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['account', 'debit', 'credit'],
        })) as Any[])
          out[e.account] =
            (out[e.account] ?? 0) + Number(e.debit) - Number(e.credit);
        return out;
      };
      const atBill = await worths(g);
      await empty('at the bill');
      for (let d = 11; d < 15; d++) await step(`2026-08-${d}`);
      const totals = await accounts();
      const end = await worths(g);
      await empty('at the end');
      await g.ties(t, off ? 'with a discount' : 'at the lower price');
      for (const [key, n] of have)
        if (n > 0)
          await g.ship(items[Number(key[0])], '2026-08-20', n, key.slice(2));
      t.deepEqual(await worths(g), {}, 'all sold: no stock is worth anything');
      return { said, mixed, atBill, end, totals, sold: await accounts() };
    };
    const a = await run(100000, true);
    const b = await run(90000, false);
    t.deepEqual(a.said, b.said, a.said.join('; '));
    // Each document rounds to one đồng.
    const near = (x: Record<string, number>, y: Record<string, number>) =>
      [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(
        (k) => Math.abs((x[k] ?? 0) - (y[k] ?? 0)) > 20
      );
    if (a.mixed) {
      // A known limit: with goods of two costs mixed, part of the discount
      // comes early. Never more than there is, and none is lost.
      const [all, cost] = [24 * 10000, /^(632|6422|242)\b/];
      for (const at of ['totals', 'atBill', 'end', 'sold'] as const)
        for (const k of Object.keys({ ...a[at], ...b[at] }))
          t.ok(
            Math.abs((a[at][k] ?? 0) - (b[at][k] ?? 0)) <= all + 20,
            `${at}, ${k}: within the discount`
          );
      const costs = (x: Record<string, number>) =>
        Object.entries(x)
          .filter(([k]) => cost.test(k))
          .reduce((n, [, v]) => n + v, 0);
      t.ok(costs(a.sold) > 0, 'the goods were a cost');
      t.ok(
        Math.abs(costs(a.sold) - costs(b.sold)) <= 20,
        `all sold: ${costs(a.sold)} | ${costs(b.sold)}`
      );
      return;
    }
    for (const at of ['totals', 'atBill', 'end', 'sold'] as const)
      t.deepEqual(
        near(a[at], b[at]),
        [],
        `${at}: ${JSON.stringify(a[at])} | ${JSON.stringify(b[at])}`
      );
  });

/**
 * The known limit in figures (issue 305). Two receipts of 10 of one item, 10
 * units sold; the cost of goods sold is right at 950,000 with 10% off one of
 * them. The oldest count as sold first, so it is too early or too late. Once
 * all is sold it is right.
 */
const MIXED: [string, typeof METHODS[number], Any, number][] = [
  ['the older', 'MovingAverage', { on: [0] }, 900000],
  ['the newer', 'MovingAverage', { on: [1] }, 1000000],
  ['both', 'MovingAverage', { on: [0, 1] }, 900000],
  ['the older, moved together', 'FIFO', { on: [0], moved: true }, 900000],
  [
    'the older, moved together, and billed before the sale',
    'FIFO',
    { on: [0], moved: true, billFirst: true },
    1000000,
  ],
];
for (const [what, method, how, early] of MIXED)
  test(`#302: goods mixed with others, a discount on ${what}`, async (t) => {
    const g = await goods(method);
    const a = await g.item();
    const line = [{ item: a, quantity: 10, rate: 100000 }];
    const receipts = [
      await g.receive(line, '2026-08-01'),
      await g.receive(line, '2026-08-02'),
    ];
    const at = how.moved ? 'Kho 2' : undefined;
    if (how.moved) await g.move(a, '2026-08-03', 20);
    const bills: Doc[] = [];
    const bill = async () => {
      for (const i of how.on as number[])
        bills.push(await g.billOf(receipts[i], '2026-08-04', { [a]: OFF }));
    };
    if (how.billFirst) await bill();
    const first = await g.ship(a, '2026-08-05', 10, at);
    if (!how.billFirst) await bill();
    t.equal((await g.gl(first, ...bills))['632'], early);
    const rest = await g.ship(a, '2026-08-12', 10, at);
    t.equal(
      (await g.gl(first, ...bills, rest))['632'],
      2000000 - 100000 * bills.length,
      'all sold: right'
    );
    await g.ties(t, 'all sold');
  });

test.onFinish(closeAll);
