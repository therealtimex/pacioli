/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 337: one receipt with the same goods on several lines, whose bill has
 * VAT that isn't deducted. A line without VAT (free goods) is for units too;
 * at average cost each unit has the same part of the bill. Checked against
 * figures worked out here from the units alone. Synthetic (shared rule 9).
 * HISTORIES=from-to runs other random histories.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { receiptDiscountParts } from 'models/inventory/receiptDiscount';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type Method = typeof METHODS[number];
const FIFO = METHODS.find((m) => m === 'FIFO')!;
const AVERAGE = METHODS.find((m) => m !== 'FIFO')!;
interface Line {
  quantity: number;
  rate: number;
  /** In percent; none for a line without VAT. */
  vat?: 8 | 10;
  location?: string;
}
const ACCOUNTS = ['632', '6422', '1561', '3389'];
const unitCosts = (lines: Line[]) =>
  lines.flatMap((l) =>
    Array<number>(l.quantity).fill((l.rate * (100 + (l.vat ?? 0))) / 100)
  );
const sum = (list: number[]) => list.reduce((a, n) => a + n, 0);

const start = async (method: Method, lines: Line[]) => {
  const g = (await goods(method, 'household')) as Any;
  const a = (await g.item()) as string;
  const r = (await g.receive(
    lines.map(({ quantity, rate, location }) => ({
      item: a,
      quantity,
      rate,
      ...(location ? { location } : {}),
    })),
    '2026-12-01'
  )) as Doc;
  const bill = (date: string, billed: Line[] = lines, more: Any = {}) =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(date),
        account: g.acc('331'),
        backReference: r.name,
      },
      billed.map((l) => ({
        item: a,
        account: g.acc('3389'),
        rate: l.rate,
        quantity: l.quantity,
        ...(l.vat ? { tax: `VAT-${l.vat}-IN` } : {}),
        ...more,
      }))
    ) as Promise<Doc>;
  const now = async () => {
    const b = await g.balances(...ACCOUNTS);
    return ACCOUNTS.map((n) => Math.round((b[n] ?? 0) as number));
  };
  const back = (sale: Doc, date: string, n: number, at = g.location) =>
    g.post(
      'Shipment',
      { party: 'KH', date: day(date), returnAgainst: sale.name },
      [{ item: a, location: at, quantity: -n, rate: 150000 }]
    );
  const named = async () =>
    (await wrongAmounts(g.fyo)).map((w) => w.cant ?? 'amounts');
  return { g, a, r, bill, now, back, named };
};

const PAID = { quantity: 5, rate: 100000, vat: 10 } as const;
const CASES: [string, Line[]][] = [
  ['two prices', [PAID, { quantity: 5, rate: 120000, vat: 10 }]],
  ['10% and 8%', [PAID, { quantity: 5, rate: 100000, vat: 8 }]],
  ['the second without VAT', [PAID, { quantity: 5, rate: 100000 }]],
  ['the first without VAT', [{ quantity: 5, rate: 100000 }, PAID]],
  [
    'free goods last',
    [
      { ...PAID, quantity: 10 },
      { quantity: 2, rate: 0 },
    ],
  ],
  [
    'free goods first',
    [
      { quantity: 2, rate: 0 },
      { ...PAID, quantity: 10 },
    ],
  ],
  // Printed with a rate, without an amount: the same as none.
  ['free at 10%', [PAID, { quantity: 1, rate: 0, vat: 10 }]],
  ['three lines', [PAID, { quantity: 3, rate: 0 }, { ...PAID, quantity: 1 }]],
];

for (const method of METHODS)
  test(`${method}: each unit has its part, the bill before or after a sale`, async (t) => {
    for (const [name, lines] of CASES)
      for (const early of [true, false]) {
        const costs = unitCosts(lines);
        const x = await start(method, lines);
        const label = `${name}, ${early ? 'then' : 'after'} 3 sold`;
        if (early) await x.bill('2026-12-02');
        await x.g.ship(x.a, '2026-12-03', 3);
        if (!early) await x.bill('2026-12-05');
        const each = sum(costs) / costs.length;
        const right = method === FIFO ? sum(costs.slice(0, 3)) : 3 * each;
        const [sold, , stock, open] = await x.now();
        t.ok(Math.abs(sold - right) <= 1, `${label}: ${sold} is ${right}`);
        t.deepEqual([sold + stock, open], [sum(costs), 0], `${label}: the sum`);
        t.deepEqual(await x.named(), [], `${label}: Month end is quiet`);
        await x.g.ship(x.a, '2026-12-15', costs.length - 3);
        t.deepEqual(await x.now(), [sum(costs), 0, 0, 0], `${label}: all sold`);
      }
  });

test('average cost: read as posted, line by line, also a part of a unit', async (t) => {
  const x = await start(AVERAGE, [
    { quantity: 4, rate: 100000, vat: 10 },
    { quantity: 3, rate: 120000, vat: 8 },
    { quantity: 2, rate: 0 },
  ]);
  await x.g.ship(x.a, '2026-12-03', 3);
  const bill = await x.bill('2026-12-05');
  const parts = await receiptDiscountParts(bill as Invoice);
  t.deepEqual(
    parts.map((p) => [p.index, p.inStock.float, p.sold.float, p.back.float]),
    [
      [0, -26667, -13333, 0],
      [1, -19200, -9600, 0],
    ]
  );
  t.deepEqual(
    parts.map((p) => p.left),
    [2.666667, 2]
  );
  await x.g.ties(t, 'three lines');
});

for (const method of METHODS)
  test(`${method}: a line without VAT keeps its own place`, async (t) => {
    const x = await start(method, [
      { quantity: 5, rate: 100000, location: 'Kho 2' },
      PAID,
    ]);
    await x.g.ship(x.a, '2026-12-03', 2);
    const bill = await x.bill('2026-12-05');
    t.equal(await x.g.worth(x.a, 'Kho 2'), 500000);
    t.equal(await x.g.worth(x.a), 330000);
    t.deepEqual(await x.now(), [220000, 0, 830000, 0]);
    const [part] = await receiptDiscountParts(bill as Invoice);
    t.deepEqual(
      [part.location, part.left, part.inStock.float, part.sold.float],
      [x.g.location, 3, -30000, -20000],
      'read as posted'
    );
  });

for (const method of METHODS)
  test(`${method}: billed in two, with a line without VAT`, async (t) => {
    const lines: Line[] = [PAID, { quantity: 5, rate: 100000 }];
    for (const sold of [0, 2, 6]) {
      const x = await start(method, lines);
      await x.bill('2026-12-02', [
        { ...PAID, quantity: 3 },
        { quantity: 2, rate: 100000 },
      ]);
      if (sold) await x.g.ship(x.a, '2026-12-03', sold);
      await x.bill('2026-12-05', [
        { ...PAID, quantity: 2 },
        { quantity: 3, rate: 100000 },
      ]);
      const [cost, , stock, open] = await x.now();
      t.deepEqual([cost + stock, open], [1050000, 0], `${sold} sold: the sum`);
      if (method === AVERAGE)
        t.equal(cost, sold * 105000, `${sold} sold: ${cost}`);
      t.ok(!(await x.named()).includes('amounts'), 'not named as wrong');
      await x.g.ship(x.a, '2026-12-15', 10 - sold);
      t.deepEqual(await x.now(), [1050000, 0, 0, 0], `${sold} sold: all`);
    }
  });

for (const method of METHODS)
  test(`${method}: billed in three, each with a line without VAT`, async (t) => {
    const free = { quantity: 5, rate: 100000 };
    const x = await start(method, [PAID, free]);
    const part = (paid: number, other: number) => [
      { ...PAID, quantity: paid },
      { ...free, quantity: other },
    ];
    await x.bill('2026-12-02', part(2, 1));
    await x.g.ship(x.a, '2026-12-03', 3);
    await x.bill('2026-12-04', part(1, 2));
    await x.g.ship(x.a, '2026-12-05', 2);
    await x.bill('2026-12-06', part(2, 2));
    // At average cost the bills have another VAT per unit each, so Month end names
    // what is off. First in, first out, the 5 left are 3 with VAT and 2 without.
    const isFifo = method === FIFO;
    t.deepEqual(
      await x.now(),
      isFifo ? [520000, 0, 530000, 0] : [526071, 0, 523929, 0]
    );
    const [w] = await wrongAmounts(x.g.fyo);
    t.deepEqual(
      [w?.cant, w?.stock[0]?.right.float],
      isFifo ? [undefined, undefined] : [null, 525000]
    );
  });

test('average cost: billed with goods that went back before', async (t) => {
  const x = await start(AVERAGE, [{ quantity: 5, rate: 100000 }, PAID]);
  await x.g.sendBack(x.r, x.a, '2026-12-02', 2);
  await x.bill('2026-12-05');
  // 2 of 10 wait for the supplier's debit note, with their part of the VAT.
  t.deepEqual(await x.now(), [0, 0, 840000, 210000]);
  t.deepEqual(await x.named(), []);
});

test('average cost: noted goods on two lines, billed again at another VAT', async (t) => {
  const lines: Line[] = [PAID, { ...PAID, vat: 8 }];
  const x = await start(AVERAGE, lines);
  const bill = await x.bill('2026-12-02');
  const note = (await (bill as Invoice).getReturnDoc()) as Any;
  await note.set('date', day('2026-12-04'));
  await note.set('returnReason', 'Giao thiếu so với hóa đơn');
  for (const l of note.items) await l.set('quantity', -2);
  await note.sync();
  await note.submit();
  await x.bill('2026-12-08', [
    { ...PAID, quantity: 2 },
    { ...PAID, quantity: 2 },
  ]);
  t.deepEqual(await x.now(), [0, 0, 1094000, 0]);
});

test('average cost: two bills that don’t come out even: Month end says so', async (t) => {
  const x = await start(AVERAGE, [PAID, { quantity: 5, rate: 100000 }]);
  await x.g.ship(x.a, '2026-12-03', 8);
  await x.bill('2026-12-04', [PAID]);
  await x.bill('2026-12-05', [{ quantity: 5, rate: 100000 }]);
  t.deepEqual(await x.now(), [830000, 0, 220000, 0]);
  t.deepEqual(await x.named(), ['twoAverages']);
  await x.g.ship(x.a, '2026-12-15', 2);
  t.deepEqual(await x.named(), [], 'all sold: it is right');
});

test('average cost: the same with many cheap goods', async (t) => {
  // 0.9 đồng of VAT a unit is little, and 9,000 for the goods sold.
  const paid: Line = { quantity: 50000, rate: 9, vat: 10 };
  const plain: Line = { quantity: 50000, rate: 9 };
  const x = await start(AVERAGE, [paid, plain]);
  await x.g.ship(x.a, '2026-12-03', 80000);
  await x.bill('2026-12-05', [paid]);
  await x.bill('2026-12-06', [plain]);
  const [sold, , stock, open] = await x.now();
  t.deepEqual([sold + stock, open], [945000, 0]);
  t.notEqual(sold, 756000, 'not even');
  t.equal((await x.named()).length, 1, 'Month end says so');
});

test('average cost: a bill from before, each line on units of its own', async (t) => {
  const lines: Line[] = [PAID, { quantity: 5, rate: 120000, vat: 10 }];
  const x = await start(AVERAGE, lines);
  const { g, a } = x;
  await g.ship(a, '2026-12-02', 2);
  const second = (await g.ship(a, '2026-12-03', 5)) as Doc;
  const old = g.fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'NCC',
    date: day('2026-12-05'),
    account: g.acc('331'),
    backReference: x.r.name,
  }) as Any;
  for (const l of lines)
    await old.append('items', {
      item: a,
      account: g.acc('3389'),
      rate: l.rate,
      quantity: l.quantity,
      tax: 'VAT-10-IN',
    });
  await old.sync();
  // As it posted before issue 337: 3 of the first line left, all else gone.
  const before = old.beforeSubmit.bind(old);
  old.beforeSubmit = async () => {
    await before();
    old._receiptParts = old._receiptParts.map((p: Any, i: number) => {
      const inStock = g.fyo.pesa(i ? 0 : -30000);
      const sold = p.discount.sub(inStock);
      return { ...p, left: i ? 0 : 3, placed: undefined, inStock, sold };
    });
  };
  await old.submit();
  t.deepEqual(await x.now(), [850000, 0, 360000, 0]);
  const [w] = await wrongAmounts(g.fyo);
  t.deepEqual(
    [w.cant, w.cost.map((c) => c.amount.float), w.stock[0]?.right.float],
    [null, [3000], 363000],
    'Month end has the amounts'
  );
  await x.back(second, '2026-12-08', 1);
  t.deepEqual(await x.now(), [728000, 0, 482000, 0], 'back as it posted');
});

test('FIFO: used and sold before the bill, each unit its own line', async (t) => {
  const paid: Line = { ...PAID, quantity: 2 };
  const plain: Line = { ...PAID, vat: undefined };
  // The first 2 have VAT; the last one is in stock when the bill comes.
  for (const [lines, isUsedFirst, sold, used] of [
    [[paid, plain], true, 200000, 320000],
    [[paid, plain], false, 220000, 300000],
    [
      [
        { ...plain, quantity: 4 },
        { ...PAID, quantity: 3 },
      ],
      true,
      210000,
      300000,
    ],
    [[{ ...paid, vat: 8 }, PAID], false, 216000, 330000],
  ] as [Line[], boolean, number, number][]) {
    const x = await start(FIFO, lines);
    const use = (d: string) => x.g.issue(x.a, d, 3);
    const sell = (d: string) => x.g.ship(x.a, d, 2);
    await (isUsedFirst ? use : sell)('2026-12-02');
    await (isUsedFirst ? sell : use)('2026-12-03');
    await x.bill('2026-12-05');
    const rest = sum(unitCosts(lines)) - sold - used;
    t.deepEqual(await x.now(), [sold, used, rest, 0], `${sold} and ${used}`);
    t.deepEqual(await x.named(), []);
  }
});

for (const method of METHODS)
  test(`${method}: the bill cancelled after a sale and entered again`, async (t) => {
    const lines: Line[] = [PAID, { quantity: 5, rate: 100000 }];
    const x = await start(method, lines);
    await x.g.ship(x.a, '2026-12-03', 3);
    const bill = await x.bill('2026-12-04');
    const right = await x.now();
    await (
      await x.g.fyo.doc.getDoc('PurchaseInvoice', bill.name, {
        skipDocumentCache: true,
      })
    ).cancel();
    await x.bill('2026-12-05');
    const sold = method === FIFO ? 330000 : 315000;
    t.deepEqual(right, [sold, 0, 1050000 - sold, 0], 'the first');
    t.deepEqual(await x.now(), right, 'the one entered again');
    t.deepEqual(await x.named(), []);
  });

for (const method of METHODS)
  test(`${method}: a second bill after one that can’t be followed`, async (t) => {
    const x = await start(method, [PAID, { quantity: 5, rate: 100000 }]);
    const { g, a } = x;
    await g.ship(a, '2026-12-03', 1);
    // All of its VAT on the goods in stock, as nothing posts it today.
    const old = g.fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'NCC',
      date: day('2026-12-04'),
      account: g.acc('331'),
      backReference: x.r.name,
    }) as Any;
    const line = { item: a, account: g.acc('3389'), rate: 100000 };
    await old.append('items', { ...line, quantity: 2, tax: 'VAT-10-IN' });
    await old.sync();
    const before = old.beforeSubmit.bind(old);
    old.beforeSubmit = async () => {
      await before();
      old._receiptParts = old._receiptParts.map((p: Any) => ({
        ...p,
        left: p.units,
        inStock: p.discount,
        placed: [{ units: p.units, amount: p.discount }],
        sold: g.fyo.pesa(0),
      }));
    };
    await old.submit();
    const first = await x.now();
    await x.bill('2026-12-05', [
      { ...PAID, quantity: 3 },
      { quantity: 5, rate: 100000 },
    ]);
    const second = (await x.now()).map((n, i) => n - first[i]);
    // One of its 8 units counts as sold: first in, first out one without VAT.
    t.deepEqual(first, [100000, 0, 920000, -800000]);
    t.deepEqual(
      second,
      method === FIFO ? [0, 0, 30000, 800000] : [3750, 0, 26250, 800000]
    );
    // First in, first out, the 9 left are worth what 5 with VAT and 4 without cost.
    t.deepEqual(await x.named(), method === FIFO ? [] : ['amounts']);
  });

test('FIFO: a sale brought back after goods were used, then the bill', async (t) => {
  const lines: Line[] = [
    { ...PAID, quantity: 3 },
    { quantity: 3, rate: 100000 },
  ];
  const x = await start(FIFO, lines);
  const sale = (await x.g.ship(x.a, '2026-12-02', 2)) as Doc;
  await x.g.issue(x.a, '2026-12-03', 2);
  await x.back(sale, '2026-12-04', 1);
  await x.g.issue(x.a, '2026-12-05', 1);
  await x.bill('2026-12-06', [lines[0], { quantity: 1, rate: 100000 }]);
  await x.bill('2026-12-07', [{ quantity: 2, rate: 100000 }]);
  // The first bill is for the 2 in stock and 2 of those used: the line without
  // VAT for the last one in stock, the 3 with VAT for the others.
  t.deepEqual(await x.now(), [100000, 320000, 210000, 0]);
  t.deepEqual(await x.named(), ['lines'], 'Month end can’t check the lines');
});

const [from, to] = (process.env.HISTORIES ?? '1-12').split('-').map(Number);
test('average cost: random histories, by the units alone', async (t) => {
  for (let seed = from; seed <= to; seed++) {
    let s = seed * 7919 + 17;
    const random = (n: number) => {
      s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
      return Math.floor((s / 2147483648) * n);
    };
    const lines: Line[] = Array.from({ length: 2 + random(2) }, () => ({
      quantity: 1 + random(7),
      rate: [0, 100000, 120000, 90000][random(4)],
      ...([{}, { vat: 8 }, { vat: 10 }, { vat: 10 }][random(4)] as Any),
    }));
    if (!lines.some((l) => l.vat && l.rate)) lines[0] = { ...PAID };
    const costs = unitCosts(lines);
    const each = sum(costs) / costs.length;
    const x = await start(AVERAGE, lines);
    const { g, a } = x;
    const other = 'Kho 2';
    const at = new Map([
      [g.location as string, costs.length],
      [other, 0],
    ]);
    const gone = { sold: 0, used: 0 };
    const sales: { doc: Doc; units: number; place: string }[] = [];
    const billAt = random(7);
    const told = [lines.map((l) => `${l.quantity}@${l.rate}+${l.vat ?? 0}`)];
    const say = (w: string) => told[0].push(w);
    for (let i = 0; i < 7; i++) {
      const date = `2026-12-${String(2 + i).padStart(2, '0')}`;
      if (i === billAt) {
        await x.bill(date);
        say('BILL');
      }
      const place = random(3) ? (g.location as string) : other;
      const n = Math.min(at.get(place)!, 1 + random(3));
      const kind = random(5);
      if (kind === 4 && sales.length) {
        const sale = sales[random(sales.length)];
        const units = Math.min(sale.units, 1 + random(2));
        if (!units) continue;
        await x.back(sale.doc, date, units, sale.place);
        sale.units -= units;
        gone.sold -= units;
        at.set(sale.place, at.get(sale.place)! + units);
        say(`back${units}`);
      } else if (!n) continue;
      else if (kind === 3) {
        await g.issue(a, date, n, place);
        gone.used += n;
        at.set(place, at.get(place)! - n);
        say(`use${n}${place === other ? "'" : ''}`);
      } else if (kind === 2 && place !== other) {
        await g.move(a, date, n);
        at.set(place, at.get(place)! - n);
        at.set(other, at.get(other)! + n);
        say(`move${n}`);
      } else {
        const doc = (await g.ship(a, date, n, place)) as Doc;
        sales.push({ doc, units: n, place });
        gone.sold += n;
        at.set(place, at.get(place)! - n);
        say(`sell${n}${place === other ? "'" : ''}`);
      }
    }
    const left = sum([...at.values()]);
    const got = await x.now();
    const want = [gone.sold * each, gone.used * each, left * each, 0];
    const slack = 2 * lines.length + 4;
    t.ok(
      got.every((n, i) => Math.abs(n - want[i]) <= (i === 3 ? 0 : slack)),
      `${seed}: ${told[0].join(' ')}: ${got.join('/')} is ${want
        .map(Math.round)
        .join('/')}`
    );
    const named = await x.named();
    t.ok(!named.includes('amounts'), `${seed}: list ${named.join()}`);
  }
});

for (const method of METHODS)
  test(`${method}: random histories of one price, billed in one or two`, async (t) => {
    for (let seed = from; seed <= to; seed++) {
      let s = seed * 6151 + 5;
      const random = (n: number) => {
        s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
        return Math.floor((s / 2147483648) * n);
      };
      const price = 100000;
      const lines: Line[] = Array.from({ length: 2 + random(2) }, () => ({
        quantity: 2 + random(5),
        rate: price,
        ...(random(3) ? { vat: 10 as const } : {}),
      }));
      lines[random(lines.length)].vat = 10;
      const n = sum(lines.map((l) => l.quantity));
      const first = lines.map((l) => ({
        ...l,
        quantity: random(3) ? random(l.quantity + 1) : l.quantity,
      }));
      const second = lines.map((l, i) => ({
        ...l,
        quantity: l.quantity - first[i].quantity,
      }));
      const bills = [first, second]
        .map((b) => b.filter((l) => l.quantity))
        .filter((b) => b.length);
      const isOne = bills.length === 1;
      const x = await start(method, lines);
      const { g, a } = x;
      const told = lines.map((l) => `${l.quantity}+${l.vat ?? 0}`);
      let left = n;
      let gone = 0;
      let used = 0;
      let isSoldFirst = true;
      const sales: Doc[] = [];
      for (let i = 0; i < 8; i++) {
        const date = `2026-12-${String(2 + i).padStart(2, '0')}`;
        const kind = random(6);
        const units = Math.min(left, 1 + random(3));
        if (kind < 2 && bills.length) {
          const b = bills.shift()!;
          await x.bill(date, b);
          told.push(`BILL(${b.map((l) => `${l.quantity}+${l.vat ?? 0}`)})`);
        } else if (kind === 5 && sales.length) {
          await x.back(sales.pop()!, date, 1);
          [gone, left, isSoldFirst] = [gone - 1, left + 1, false];
          told.push('back1');
        } else if (units && kind === 4) {
          await g.issue(a, date, units);
          [used, left] = [used + units, left - units];
          told.push(`use${units}`);
        } else if (units) {
          sales.push((await g.ship(a, date, units)) as Doc);
          [gone, left] = [gone + units, left - units];
          told.push(`sell${units}`);
        }
      }
      for (const b of bills) await x.bill('2026-12-12', b);
      const all = sum(unitCosts(lines));
      const [sold, issued, stock, open] = await x.now();
      const label = `${seed}: ${told.join(' ')}: ${[sold, issued, stock].join(
        '/'
      )}`;
      t.deepEqual([sold + issued + stock, open], [all, 0], label);
      const named = await x.named();
      // Two bills with another VAT each on their units can't come out even;
      // then Month end has to say so.
      const near = (is: number, want: number) =>
        t.ok(
          Math.abs(is - want) <= 12 || (!isOne && named.length),
          `${label}, right ${want}, list ${named.join()}`
        );
      if (method === AVERAGE) {
        near(sold, (gone * all) / n);
        near(issued, (used * all) / n);
      } else if (isSoldFirst && isOne) {
        const costs = unitCosts(lines).slice(0, gone + used);
        near(sold + issued, sum(costs));
      }
      if (isOne && (method === AVERAGE || isSoldFirst))
        t.deepEqual(named, [], `${label}: Month end is quiet`);
    }
  });

for (const method of METHODS)
  test(`${method}: a debit note, and a bill again, beside a line without VAT`, async (t) => {
    const lines: Line[] = [PAID, { quantity: 5, rate: 100000 }];
    for (const sold of [0, 3, 8]) {
      const x = await start(method, lines);
      const bill = await x.bill('2026-12-02');
      if (sold) await x.g.ship(x.a, '2026-12-03', sold);
      const note = (await (bill as Invoice).getReturnDoc()) as Any;
      await note.set('date', day('2026-12-04'));
      await note.set('returnReason', 'Giao thiếu so với hóa đơn');
      await note.remove('items', 1);
      await note.items[0].set('quantity', -2);
      await note.sync();
      await note.submit();
      t.comment(`${sold} sold, noted: ${(await x.now()).join('/')}`);
      await x.bill('2026-12-08', [{ ...PAID, quantity: 2 }]);
      const [cost, , stock, open] = await x.now();
      const label = `${sold} sold: ${cost}/${stock}/${open}`;
      t.deepEqual([cost + stock, open], [1050000, 0], label);
      t.ok(!(await x.named()).includes('amounts'), label);
    }
  });

test('close', closeAll);
