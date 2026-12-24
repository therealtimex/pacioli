/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 355: bills for some of a receipt's prices, in foreign currency, for
 * goods moved or used before, and over random histories. After each step the
 * books have what the units say. Synthetic (shared rule 9).
 */
import test from 'tape';
import { stockValueTie } from 'models/inventory/stockReads';
import { closeAll } from './vatCompany287';
import { delivery, METHODS, Right } from './billPrices355';
import type { Line, Method, Step } from './billPrices355';

const LAST = '2026-12-31';
const TWO: Line[] = [
  [5, 100],
  [5, 120],
];

for (const method of METHODS)
  test(`${method}: bills in another currency`, async (t) => {
    const c = await delivery(method, TWO);
    await c.fyo.doc
      .getNewDoc('Party', { name: 'Abroad', role: 'Supplier', currency: 'USD' })
      .sync();
    const usd = { party: 'Abroad', currency: 'USD', exchangeRate: 25000 };
    // 4 and 4.8 dollars, for 100,000 and 120,000 đồng.
    await c.bill([[5, 0.004]], [], usd);
    t.deepEqual(await c.now(), [1150, 0, -600], 'its VAT is on the goods');
    await c.bill([[5, 0.0048]], [], usd);
    t.deepEqual(await c.now(), [1210, 0, 0]);
    await closeAll();
  });

/** 6422: 2 used before the first bill, 3 moved to another warehouse. */
const USED: Record<Method, number[]> = {
  FIFO: [930, 0, 220, -600],
  MovingAverage: [920, 0, 230, -600],
};
for (const method of METHODS)
  test(`${method}: goods used and moved before the bills`, async (t) => {
    const c = await delivery(method, TWO);
    await c.g.issue(c.item, '2026-12-02', 2);
    await c.g.move(c.item, '2026-12-03', 3);
    const all = async () => {
      const b = await c.g.balances('1561', '632', '6422', '3389');
      return ['1561', '632', '6422', '3389'].map(
        (k) => Math.round(Number(b[k] ?? 0)) / 1000
      );
    };
    c.date();
    c.date();
    await c.run(['bill', [[5, 100]]]);
    const [stock, , used, open] = await all();
    t.deepEqual([stock + used, open], [1150, -600]);
    t.equal(used, USED[method][2], 'those used have their part');
    await c.run(['bill', [[5, 120]]]);
    const end = await all();
    t.deepEqual([end[0] + end[2], end[3]], [1210, 0]);
    t.equal(end[2], method === 'FIFO' ? 220 : 242);
    t.ok((await stockValueTie(c.fyo, LAST))!.ties, 'in both warehouses');
    await closeAll();
  });

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Steps whose documents agree: what goes back is credited at its own price. */
function history(seed: number): { came: Line[]; steps: Step[] } {
  const r = rng(seed * 7919 + 3);
  const n = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const prices = [
    [100, 120],
    [120, 100],
    [90, 100, 130],
    [100, 0],
  ][n(0, 3)];
  const came = prices.map((p) => [n(3, 6), p] as Line);
  const open = came.map(([u]) => u);
  /** By line: billed and here, and gone back but not credited (of bill i). */
  const billed: { bill: number; line: number; units: number }[] = [];
  const owed: typeof billed = [];
  let here = open.reduce((a, u) => a + u, 0);
  let bills = 0;
  const steps: Step[] = [];
  const billOf = (most: (u: number) => number) => {
    const its = open.map((u, i) => [i, Math.min(u, most(u))] as const);
    const lines = its.filter(([, u]) => u > 0);
    if (!lines.some(([i]) => came[i][1])) return;
    for (const [i, u] of lines) {
      open[i] -= u;
      billed.push({ bill: bills, line: i, units: u });
    }
    bills++;
    steps.push(['bill', lines.map(([i, u]) => [u, came[i][1]] as Line)]);
  };
  // A debit note that is missing comes before the next bill (issue 343).
  const credit = () => {
    for (const o of owed.splice(0))
      steps.push(['note', o.bill, [[o.units, came[o.line][1]]]]);
  };
  for (let k = 0; k < 8; k++) {
    const what = ['bill', 'sell', 'send', 'note'][n(0, 3)];
    if (what === 'bill') {
      credit();
      billOf(() => n(0, 4));
    }
    if (what === 'sell' && here > 1) {
      const u = n(1, Math.min(3, here - 1));
      here -= u;
      steps.push(['sell', u]);
    }
    const from = billed.filter((x) => x.units && came[x.line][1]);
    // Only of a price that is billed: which units went is then no question.
    const x = from[n(0, Math.max(0, from.length - 1))];
    if (what === 'send' && x && !open[x.line] && here > 0) {
      const u = Math.min(n(1, 2), x.units, here);
      here -= u;
      x.units -= u;
      owed.push({ ...x, units: u });
      steps.push(['send', [[u, came[x.line][1]]]]);
    }
    const o = owed.shift();
    if (what === 'note' && o)
      steps.push(['note', o.bill, [[o.units, came[o.line][1]]]]);
    else if (o) owed.unshift(o);
  }
  credit();
  billOf((u) => u);
  if (here) steps.push(['sell', here]);
  return { came, steps };
}

for (const method of METHODS)
  for (const from of [0, 6, 12, 18])
    test(`${method}: random histories ${from}–${from + 5}`, async (t) => {
      for (let seed = from; seed < from + 6; seed++) {
        const { came, steps } = history(seed);
        const c = await delivery(method, came);
        const right = new Right(came);
        const off: unknown[] = [];
        for (const s of steps) {
          await c.run(s);
          right.step(s);
          const [stock, cost, open] = await c.now();
          const [goods, rest] = right.now();
          // Each document is rounded to the đồng.
          if (
            Math.abs(stock + cost - goods) > 0.01 ||
            Math.abs(open - rest) > 0.01
          )
            off.push([s, stock + cost - goods, open - rest]);
        }
        const [stock, , open] = await c.now();
        if (Math.abs(stock) + Math.abs(open) > 0.01) off.push([stock, open]);
        t.deepEqual(off, [], `${seed}: ${JSON.stringify([came, steps])}`);
        await closeAll();
      }
    });

/*
 * Goods returns that name one price for more units than came in at it, then a
 * bill for the rest: at average cost those kept share its VAT alike.
 */
test('MovingAverage: returns at a price with fewer units', async (t) => {
  const c = await delivery('MovingAverage', [
    [6, 100],
    [5, 120],
  ]);
  const send = (n: number, p: number) => c.run(['send', [[n, p]]]);
  await send(3, 120);
  await c.run(['sell', 1]);
  await send(2, 120);
  await send(2, 100);
  await send(1, 120);
  await c.run(['sell', 1]);
  t.deepEqual(await c.now(), [100, 200, -300]);
  await c.run(['bill', [[3, 120]]]);
  t.deepEqual(await c.now(), [132, 264, 0]);
  await closeAll();
});

/*
 * A bill at a price that the receipt doesn't have goes to units without a bill,
 * those in stock first: so the ones of the bill before it are left out.
 */
const OFF_PRICE: [string, boolean, number[], number[]][] = [
  ['in stock', false, [1050, 0, 0], [985, 0, 0]],
  // 2 in stock and the 3 sold have the second one's; the 5 used the first's.
  ['used and sold', true, [240, 360, 450], [214, 321, 450]],
];
for (const [name, isGone, first, second] of OFF_PRICE)
  test(`FIFO: a discount of a bill at no line's price, goods ${name}`, async (t) => {
    const c = await delivery('FIFO', TWO, 'tt133');
    if (isGone) {
      await c.g.issue(c.item, '2026-12-02', 5);
      c.date();
      await c.run(['sell', 3]);
    }
    const off = { setItemDiscountAmount: false, itemDiscountPercent: 10 };
    const bill = async (price: number) => {
      const line = { item: c.item, account: c.g.acc('3389'), quantity: 5 };
      const more = { rate: price * 1000, tax: 'VAT-10-IN', ...off };
      await c.bill([], [{ ...line, ...more }]);
      const b = await c.g.balances('1561', '632', '6422');
      return ['1561', '632', '6422'].map((k) => Number(b[k] ?? 0) / 1000);
    };
    t.deepEqual(await bill(100), first);
    t.deepEqual(await bill(130), second);
    if (!isGone) {
      await c.run(['sell', 5]);
      t.deepEqual(
        await c.now(),
        [535, 450, 50],
        'the first five have their own'
      );
    }
    await closeAll();
  });

/*
 * An earlier bill is cancelled and entered again while a later one stands: that
 * one's own rows say which units it is for, whatever the rule would say now.
 */
for (const method of METHODS)
  test(`${method}: the first of two bills is entered again`, async (t) => {
    const c = await delivery(method, [
      [1, 0],
      [3, 100],
    ]);
    await c.run(['bill', [[1, 100]]]);
    await c.run([
      'bill',
      [
        [1, 0],
        [1, 100],
      ],
    ]);
    await c.run(['cancel', 0]);
    t.deepEqual(await c.now(), [310, 0, -200]);
    await c.run(['bill', [[1, 100]]]);
    t.deepEqual(await c.now(), [320, 0, -100]);
    // One without a bill, and one with its VAT.
    await c.run(['send', [[2, 100]]]);
    t.deepEqual(await c.now(), [110, 0, 110]);
    await c.run(['note', 2, [[1, 100]]]);
    t.deepEqual(await c.now(), [110, 0, 0]);
    await closeAll();
  });

test('FIFO: the same, the later bill is for sold goods too', async (t) => {
  const c = await delivery('FIFO', [
    [4, 100],
    [1, 0],
  ]);
  await c.run(['sell', 2]);
  await c.run(['bill', [[1, 100]]]);
  // One in stock and one that was sold.
  await c.run(['bill', [[2, 100]]]);
  t.deepEqual(await c.now(), [220, 210, -100]);
  await c.run(['cancel', 0]);
  t.deepEqual(await c.now(), [210, 210, -200]);
  await c.run(['bill', [[1, 100]]]);
  t.deepEqual(await c.now(), [220, 210, -100]);
  await c.run(['send', [[1, 100]]]);
  t.deepEqual(await c.now(), [110, 220, 0], 'as many as have no bill first');
  await closeAll();
});

test('close', closeAll);
