/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 355: a debit note before its goods go back, or for goods that stay,
 * where a receipt has several prices and other goods went back without a bill.
 * At the end the books have what the units say. Synthetic (shared rule 9).
 */
import test from 'tape';
import { stockValueTie } from 'models/inventory/stockReads';
import { closeAll } from './vatCompany287';
import { delivery, METHODS, Right } from './billPrices355';
import type { Line, Method, Step } from './billPrices355';

const LAST = '2026-12-31';

const CASES: [string, Line[], Step[]][] = [
  [
    'a return after the note takes goods of its price, no free ones',
    [
      [3, 0],
      [6, 100],
    ],
    [
      ['send', [[5, 100]]],
      [
        'bill',
        [
          [1, 100],
          [2, 0],
        ],
      ],
      ['note', 0, [[1, 100]]],
      ['send', [[1, 100]]],
    ],
  ],
  [
    'the note isn’t for goods at another price that went back unbilled',
    [
      [3, 100],
      [2, 120],
    ],
    [
      ['send', [[1, 100]]],
      ['send', [[1, 100]]],
      ['bill', [[1, 120]]],
      ['note', 0, [[1, 120]]],
      ['send', [[1, 120]]],
      [
        'bill',
        [
          [1, 100],
          [1, 120],
        ],
      ],
    ],
  ],
  [
    'free goods billed after a credited return',
    [
      [2, 100],
      [3, 0],
    ],
    [
      [
        'bill',
        [
          [1, 100],
          [1, 0],
        ],
      ],
      ['send', [[1, 100]]],
      ['note', 0, [[1, 100]]],
      ['bill', [[2, 0]]],
      ['send', [[1, 100]]],
    ],
  ],
  [
    'all sold: the note takes the VAT off the cost once',
    [
      [3, 100],
      [1, 120],
    ],
    [
      ['send', [[1, 100]]],
      ['sell', 2],
      ['send', [[1, 120]]],
      ['bill', [[2, 100]]],
      ['note', 0, [[1, 100]]],
      ['bill', [[1, 100]]],
    ],
  ],
  [
    'the last goods in stock go back: a later bill’s VAT is on those sold',
    [
      [2, 0],
      [2, 100],
    ],
    [
      ['bill', [[2, 0]]],
      ['sell', 2],
      ['send', [[2, 0]]],
      ['bill', [[2, 100]]],
    ],
  ],
  [
    'the same after a debit note',
    [
      [3, 120],
      [1, 100],
    ],
    [
      ['bill', [[2, 120]]],
      ['sell', 2],
      ['bill', [[1, 100]]],
      ['note', 0, [[2, 120]]],
      ['send', [[2, 120]]],
      ['bill', [[1, 120]]],
    ],
  ],
  [
    'a note after free goods went back unbilled, then its own goods',
    [
      [1, 0],
      [2, 100],
    ],
    [
      ['send', [[1, 0]]],
      ['bill', [[2, 100]]],
      ['sell', 1],
      ['note', 0, [[1, 100]]],
      ['send', [[1, 100]]],
    ],
  ],
  [
    'all billed or gone back: a note is for goods that had a bill',
    [
      [3, 100],
      [3, 120],
    ],
    [
      [
        'bill',
        [
          [2, 100],
          [1, 120],
        ],
      ],
      ['send', [[2, 100]]],
      ['bill', [[1, 120]]],
      ['send', [[1, 120]]],
      ['send', [[1, 120]]],
      ['note', 0, [[1, 100]]],
      ['note', 0, [[1, 120]]],
    ],
  ],
  [
    'the same, and the noted goods go back after it',
    [
      [2, 100],
      [3, 120],
    ],
    [
      ['send', [[1, 100]]],
      ['bill', [[2, 120]]],
      ['send', [[2, 120]]],
      ['bill', [[1, 100]]],
      ['sell', 1],
      ['note', 1, [[1, 100]]],
      ['send', [[1, 100]]],
      ['note', 0, [[1, 120]]],
    ],
  ],
];

const isRight = async (
  c: Awaited<ReturnType<typeof delivery>>,
  right: Right
) => {
  const [stock, cost, open] = await c.now();
  const [goods, rest] = right.now();
  // Each document is rounded to the đồng.
  const off = [stock + cost - goods, open - rest];
  return off.every((n) => Math.abs(n) < 0.01) ? [] : off;
};

for (const method of METHODS) {
  for (const [name, came, steps] of CASES)
    test(`${method}: ${name}`, async (t) => {
      const c = await delivery(method, came);
      const right = new Right(came);
      for (const s of steps) {
        await c.run(s);
        right.step(s);
      }
      t.deepEqual(await isRight(c, right), []);
      t.ok((await stockValueTie(c.fyo, LAST))!.ties);
      await closeAll();
    });

  test(`${method}: a note for free goods leaves the paid ones that went back`, async (t) => {
    const c = await delivery(method, [
      [5, 0],
      [2, 100],
    ]);
    const steps: Step[] = [
      [
        'bill',
        [
          [2, 100],
          [1, 0],
        ],
      ],
      ['send', [[1, 0]]],
      ['sell', 3],
      ['send', [[2, 100]]],
      ['send', [[1, 0]]],
    ];
    for (const s of steps) await c.run(s);
    t.deepEqual(await c.now(), [0, 0, 220], 'their debit note is to come');
    await c.run(['note', 0, [[1, 0]]]);
    t.deepEqual(await c.now(), [0, 0, 220]);
    await closeAll();
  });
}

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Notes before or after their goods; those that no bill was for have none. */
function history(seed: number): { came: Line[]; steps: Step[] } {
  const r = rng(seed * 7919 + 5);
  const n = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const prices = [
    [100, 120],
    [120, 100],
    [100, 0],
    [0, 100],
    [90, 0, 130],
  ][n(0, 4)];
  const came = prices.map((p) => [n(1, 3), p] as Line);
  /** Of a line: without a bill; gone back, not credited; credited, still here. */
  const its = came.map(([units]) => ({ open: units, back: 0, ahead: 0 }));
  const bills: number[][] = [];
  const steps: Step[] = [];
  let here = came.reduce((a, [units]) => a + units, 0);
  const free = () => here - its.reduce((a, x) => a + x.ahead, 0);
  const kept = (i: number) => came[i][0] - gone[i] - its[i].ahead - its[i].back;
  const gone = came.map(() => 0);
  const bill = (units: number[]) => {
    if (!units.some(Boolean)) return;
    units.forEach((u, i) => (its[i].open -= u));
    bills.push([...units]);
    const lines = units.flatMap((u, i): Line[] => (u ? [[u, prices[i]]] : []));
    steps.push(['bill', lines]);
  };
  /** The bill with most units of a line that aren't credited. */
  const billOf = (i: number) =>
    bills.reduce((a, b, k) => (b[i] > (bills[a]?.[i] ?? 0) ? k : a), 0);
  const note = (i: number, most: number) => {
    const of = billOf(i);
    const units = Math.min(most, bills[of]?.[i] ?? 0);
    if (!units) return 0;
    bills[of][i] -= units;
    steps.push(['note', of, [[units, prices[i]]]]);
    return units;
  };
  const send = (i: number, units: number) => {
    here -= units;
    steps.push(['send', [[units, prices[i]]]]);
  };
  const settle = (i: number) => {
    const x = its[i];
    if (x.ahead) send(i, x.ahead);
    gone[i] += x.ahead;
    x.ahead = 0;
    // Those that no bill was for go off the next bill.
    const off = Math.min(x.open, x.back);
    x.open -= off;
    x.back -= off;
    gone[i] += off;
  };
  for (let k = 0; k < 5; k++) {
    const what = ['sell', 'send', 'send', 'bill', 'note'][n(0, 4)];
    const i = n(0, prices.length - 1);
    const x = its[i];
    if (what === 'sell' && free() > 1) {
      const units = n(1, Math.min(2, free() - 1));
      here -= units;
      steps.push(['sell', units]);
    }
    if (what === 'send' && x.ahead) {
      const units = n(1, x.ahead);
      x.ahead -= units;
      gone[i] += units;
      send(i, units);
    } else if (what === 'send' && free() > 0 && kept(i) > 0) {
      const units = n(1, Math.min(2, free(), kept(i)));
      x.back += units;
      send(i, units);
    }
    if (what === 'note' && x.back) {
      const units = note(i, x.back);
      x.back -= units;
      gone[i] += units;
    } else if (what === 'note' && free() > 0 && kept(i) > 0)
      x.ahead += note(i, Math.min(n(1, 2), free(), kept(i)));
    if (what === 'bill' && bills.length < 2)
      bill(its.map((y) => n(0, Math.max(0, y.open - y.back))));
  }
  its.forEach((_, i) => settle(i));
  bill(its.map((x) => x.open));
  its.forEach((x, i) => {
    for (let u = 1; x.back && u; x.back -= u) u = note(i, x.back);
  });
  return { came, steps };
}

const ran = (method: Method, from: number) =>
  test(`${method}: random histories ${from}–${from + 9}`, async (t) => {
    let refused = 0;
    for (let seed = from; seed < from + 10; seed++) {
      const { came, steps } = history(seed);
      const c = await delivery(method, came);
      const right = new Right(came);
      const what = `${seed}: ${JSON.stringify([came, steps])}`;
      try {
        for (const s of steps) {
          await c.run(s);
          right.step(s);
        }
        t.deepEqual(await isRight(c, right), [], what);
      } catch {
        // With a way out in its words; nothing was posted.
        refused++;
      }
      t.ok((await stockValueTie(c.fyo, LAST))!.ties, `${seed} ties`);
      await closeAll();
    }
    t.ok(refused <= 1, `${refused} refused`);
  });
for (const method of METHODS) for (const from of [0, 10, 20]) ran(method, from);

test('close', closeAll);
