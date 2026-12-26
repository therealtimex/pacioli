/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 348: the list of amounts in the wrong place reads which units a debit
 * note is for from what it posted. 10 units at 100,000 with 10% VAT that isn't
 * deducted, or a 10% discount. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { NeverBilled } from 'models/inventory/neverBilledBack';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { withoutRest } from './linePrices358';
import { Any, closeAll } from './vatCompany287';
import { day as goodsDay, goods, METHODS } from './vatGoods287';

type Method = typeof METHODS[number];
type Kind = 'household' | 'tt133';
const NAMES = ['632', '6422', '1561', '3389'];

/**
 * b: a bill for n, N: a debit note for n of the first bill, M: of the last,
 * s: n sold, u: used, r: n go back to the supplier, c: a customer brings back
 * n of the first sale, o: r as before issue 346, R: n of the same goods from
 * another supplier, |: the next year, <: the next step is dated back.
 */
const play = async (method: Method, kind: Kind, steps: string) => {
  const line = kind === 'tt133' ? { itemDiscountPercent: 10 } : {};
  const g = (await goods(method, kind)) as Any;
  const a = (await g.item()) as string;
  const r = (await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  )) as Doc;
  const [bills, sales]: Doc[][] = [[], []];
  let d = 2;
  let month = '2026-12';
  let isLate = false;
  for (const step of steps.split(' ')) {
    const n = Number(step.slice(1));
    const date = isLate
      ? '2026-12-02'
      : `${month}-${String(d++).padStart(2, '0')}`;
    isLate = step === '<';
    if (isLate) continue;
    if (step === '|') month = '2027-01';
    else if (step[0] === 'R')
      await g.receive([{ item: a, quantity: n, rate: 100000 }], date);
    else if (step[0] === 'b')
      bills.push(
        await g.post(
          'PurchaseInvoice',
          {
            party: 'NCC',
            date: goodsDay(date),
            account: g.acc('331'),
            backReference: r.name,
          },
          [
            {
              item: a,
              account: g.acc('3389'),
              rate: 100000,
              tax: 'VAT-10-IN',
              quantity: n,
              ...line,
            },
          ]
        )
      );
    else if (/n/i.test(step))
      await g.noteOf(bills[step[0] === 'N' ? 0 : bills.length - 1], date, {
        [a]: n,
      });
    else if (step[0] === 's') sales.push(await g.ship(a, date, n));
    else if (step[0] === 'u') await g.issue(a, date, n);
    else if (step[0] === 'c')
      await g.post(
        'Shipment',
        { party: 'KH', date: goodsDay(date), returnAgainst: sales[0].name },
        [{ item: a, location: g.location, quantity: -n, rate: 150000 }]
      );
    else {
      const today = NeverBilled.prototype.of;
      const back = () => g.sendBack(r, a, date, n);
      if (step[0] === 'o') NeverBilled.prototype.of = () => Promise.resolve(0);
      try {
        await (step[0] === 'o' ? withoutRest(back) : back());
      } finally {
        NeverBilled.prototype.of = today;
      }
    }
  }
  const b = await g.balances(...NAMES);
  return {
    now: NAMES.map((n) => (b[n] ?? 0) as number),
    named: await wrongAmounts(g.fyo),
  };
};

/** The books in the end: units on 632, 6422 and 1561 with VAT, and without. */
const SILENT: [string, number[]][] = [
  ['b10 u2 s8 N3 N3', [840000, 200000, 0, -600000]],
  ['b10 u2 s8 N2 N2 N2', [840000, 200000, 0, -600000]],
  // 3 of the 4 in stock, then the last one and 4 that are gone.
  ['b10 u2 s4 N3 N5', [420000, 200000, 440000, -840000]],
  ['b10 u2 s8 N3 | N3', [840000, 200000, 0, -600000]],
  // The supplier takes the 4 of the note back, then the 4 never billed.
  ['b6 s2 N4 r4 r4', [220000, 0, 0, 0]],
  ['b6 s2 N4 r8', [220000, 0, 0, 0]],
  // Used before the bill: another bill for all that is kept.
  ['b6 u2 N4 b4 r4', [0, 220000, 440000, 0]],
  ['b6 s2 u1 N4 r4 b4', [220000, 110000, 330000, 0]],
];

for (const method of METHODS)
  for (const kind of ['household', 'tt133'] as const)
    test(`${method}, ${kind}: right books with debit notes aren't named`, async (t) => {
      for (const [steps, right] of SILENT) {
        const { now, named } = await play(method, kind, steps);
        if (kind === 'household') t.deepEqual(now, right, steps);
        t.deepEqual(named, [], `${steps}: nothing named`);
      }
    });

for (const method of METHODS)
  test(`${method}: wrong books beside a debit note are named`, async (t) => {
    for (const [steps, right] of [
      ['b6 s2 N4 r4 o4', [220000, 0, 0, 0]],
      ['b8 s3 u1 N4 r4 o2', [330000, 110000, 0, 0]],
    ] as [string, number[]][]) {
      const { now, named } = await play(method, 'household', steps);
      t.notDeepEqual(now, right, `${steps}: ${now.join(' / ')}`);
      t.deepEqual([named.length, named[0]?.cant], [1, null], steps);
      const [w] = named;
      const sums = NAMES.map((n, i) => {
        if (i < 2)
          return w.cost
            .filter((c) => c.account.startsWith(n))
            .reduce((x, c) => x + c.amount.float, 0);
        if (i === 2)
          return w.stock.reduce(
            (x, s) => x + s.booked.float - s.right.float,
            0
          );
        return w.open.reduce((x, o) => x + o.amount.float, 0);
      });
      t.deepEqual(
        sums,
        now.map((n, i) => n - right[i]),
        `${steps}: by what is right for every unit`
      );
    }
  });

test('what the list cannot tell beside debit notes', async (t) => {
  for (const method of METHODS)
    for (const [steps, why] of [
      ['b6 s2 N4 r4', 'partlyBilled'],
      ['b10 u2 s8 N3 c2 N3', 'returned'],
      ['b10 u2 s8 N3 N2 | b5', 'returned'],
      ['b10 u2 s8 N3 N2 < b5', 'late'],
      // Another supplier's goods are in the average.
      ['b10 R5 u2 s8 N3 N2', method === 'FIFO' ? null : 'returned'],
    ] as [string, string | null][]) {
      const { named } = await play(method, 'household', steps);
      t.deepEqual(
        named.map((w) => w.cant),
        why ? [why] : [],
        `${method}: ${steps}`
      );
    }
});

test('close', closeAll);
