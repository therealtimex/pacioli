/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issues 355, 358 and 370: goods that had a bill go back, and further bills come
 * before their debit note. The bills are then for as many units as didn't go
 * back, and yet not all is billed: what the bills leave out isn't what went
 * back. In every kind of company. Synthetic (shared rule 9).
 */
import test from 'tape';
import { PriceStory } from 'models/inventory/linePrices';
import { receiptLineAmounts } from 'models/inventory/receiptDiscount';
import { company } from './linePrices358';
import { closeAll } from './vatCompany287';
import { goods } from './vatGoods287';
import { delivery, METHODS, Right } from './billPrices355';
import type { Line, Step } from './billPrices355';

type Any = any;

const came = (rate: number): Line[] => [
  [5, 100, rate],
  [2, 120, rate],
];
const orders = (rate: number): [string, Step[]][] => {
  const one: Step = ['bill', [[1, 120, rate]]];
  const note: Step = ['note', 0, [[1, 100, rate]]];
  const first: Step[] = [['bill', [[5, 100, rate]]], ['send', [[1, 100]]], one];
  return [
    ['the note, then the last bill', [...first, note, one]],
    ['the last bill, then the note', [...first, one, note]],
  ];
};

for (const method of METHODS)
  for (const kind of ['household', 'tt133'] as const)
    for (const rate of kind === 'household' ? [10, 0] : [0])
      test(`${method}, ${kind}, VAT ${rate}%: bills before a debit note`, async (t) => {
        for (const [name, steps] of orders(rate)) {
          const c = await delivery(method, came(rate), kind);
          const right = new Right(came(rate));
          for (const [i, s] of steps.entries()) {
            await c.run(s);
            right.step(s);
            const [stock, , open] = await c.now();
            t.deepEqual([stock, open], right.now(), `${name}, step ${i + 1}`);
          }
          await closeAll();
        }
      });

/** Units of the two lines: a bill, goods back, a debit note on the first bill. */
type Paper = ['bill' | 'send' | 'credit', number, number];
const ELSEWHERE: Paper[][] = [
  [
    ['bill', 5, 0],
    ['send', 1, 0],
    ['bill', 0, 1],
    ['credit', 1, 0],
    ['bill', 0, 1],
  ],
  [
    ['bill', 5, 0],
    ['send', 1, 0],
    ['credit', 1, 0],
    ['bill', 0, 1],
    ['bill', 0, 1],
  ],
  [
    ['bill', 5, 0],
    ['send', 1, 0],
    ['bill', 0, 1],
    ['bill', 0, 1],
    ['credit', 1, 0],
  ],
  [
    ['bill', 5, 0],
    ['send', 1, 0],
    ['bill', 0, 2],
    ['credit', 1, 0],
  ],
  [
    ['bill', 5, 2],
    ['send', 1, 0],
    ['credit', 1, 0],
  ],
];
for (const country of ['United States', 'Vietnam'] as const)
  for (const method of METHODS)
    test(`${method}, ${country}, no tax: five orders of the same papers`, async (t) => {
      for (const steps of ELSEWHERE) {
        const c = await company(country, method);
        const units = [
          [5, 100],
          [2, 120],
        ];
        await c.receive(units as Any);
        let first: Any;
        for (const [what, ...n] of steps) {
          const lines = units.map(([, price], i) => [n[i], price]) as Any;
          if (what === 'bill') {
            const bill = await c.bill(lines);
            first ??= bill;
          }
          if (what === 'send') await c.send(lines);
          if (what === 'credit') await c.credit(first, n);
        }
        const [stock, , open] = await c.now();
        t.deepEqual([stock, open], [640, 0], steps.join(' '));
        await c.close();
      }
    });

for (const method of METHODS)
  test(`${method}: a bill that an earlier version took as the last one`, async (t) => {
    const story = PriceStory.prototype as Any;
    const { add } = story;
    const c = await delivery(method, came(0), 'tt133');
    const [, [, steps]] = orders(0);
    story.add = function (e: unknown) {
      return this.story.add(e);
    };
    try {
      for (const s of steps.slice(0, 3)) await c.run(s);
    } finally {
      story.add = add;
    }
    t.deepEqual(await c.now(), [620, 0, 0], 'as it posted');
    for (const s of steps.slice(3)) await c.run(s);
    t.deepEqual(await c.now(), [620, 0, 20], 'and not further off');
    await closeAll();
  });

for (const method of METHODS)
  test(`${method}: which goods a posted bill put its VAT on`, async (t) => {
    for (const isSold of [false, true])
      for (const isLast of [false, true]) {
        const g = (await goods(method, 'household')) as Any;
        const plain = await g.item();
        const withVat = await g.item();
        let n = 0;
        const date = () => new Date(2026, 11, ++n);
        const at = { location: g.location, quantity: 5 };
        const receipt = await g.post(
          'PurchaseReceipt',
          { party: 'NCC', date: date() },
          [
            { ...at, item: plain, rate: 100000 },
            { ...at, item: plain, rate: 120000 },
            { ...at, item: withVat, rate: 111100 },
            { ...at, item: withVat, rate: 132000 },
          ]
        );
        if (isSold)
          await g.post('Shipment', { party: 'KH', date: date() }, [
            { ...at, item: plain, quantity: 10, rate: 200000 },
          ]);
        const lines = [
          [plain, 100000],
          [withVat, 101000],
        ].map(([item, rate]) => ({
          item,
          rate,
          quantity: 5,
          account: g.acc('3389'),
          tax: 'VAT-10-IN',
        }));
        const bill = await g.post(
          'PurchaseInvoice',
          {
            party: 'NCC',
            date: date(),
            account: g.acc('331'),
            backReference: receipt.name,
          },
          isLast ? lines.reverse() : lines
        );
        t.deepEqual(
          (await receiptLineAmounts(bill))
            .filter((l) => l.raised)
            .map((l) => l.item),
          [plain],
          `${isSold ? 'sold' : 'in stock'}, ${isLast ? 'last' : 'first'} line`
        );
        await closeAll();
      }
  });

for (const method of METHODS)
  test(`${method}: a further bill reads no more than its share`, async (t) => {
    const g = (await goods(method, 'household')) as Any;
    const item = await g.item();
    let n = 0;
    const date = () => new Date(2026, 5, ++n);
    let reads = 0;
    const raw = g.fyo.db.getAllRaw.bind(g.fyo.db);
    g.fyo.db.getAllRaw = (...args: unknown[]) => {
      reads++;
      return raw(...args);
    };
    const receipt = await g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: date() },
      [100000, 120000].map((rate) => ({
        item,
        location: g.location,
        quantity: 20,
        rate,
      }))
    );
    const took: number[] = [];
    for (let i = 0; i < 24; i++) {
      reads = 0;
      await g.post(
        'PurchaseInvoice',
        {
          party: 'NCC',
          date: date(),
          account: g.acc('331'),
          backReference: receipt.name,
        },
        [
          {
            item,
            account: g.acc('3389'),
            quantity: 1,
            rate: i % 2 ? 120000 : 100000,
            tax: 'VAT-10-IN',
          },
        ]
      );
      took.push(reads);
    }
    // Twice as many bills: about twice the reads, not four times.
    t.ok(took[23] < took[11] * 2.3, `${took[11]} reads, then ${took[23]}`);
    await closeAll();
  });

/*
 * A bill is credited in full while its goods are kept, one of them sold. The
 * rest goes back, and the new bill says that the sold one is the dearer.
 */
for (const method of METHODS)
  test(`${method}: billed again after the others went back`, async (t) => {
    const c = await delivery(method, [
      [2, 120],
      [2, 100],
    ]);
    await c.run(['bill', [[1, 120]]]);
    await c.run(['sell', 1]);
    await c.run(['note', 0, [[1, 120]]]);
    await c.run(['send', [[2, 100]]]);
    await c.run(['send', [[1, 120]]]);
    await c.run(['bill', [[1, 120]]]);
    t.deepEqual(await c.now(), [0, 132, 0]);
    await closeAll();
  });

test('close', closeAll);
