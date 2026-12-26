/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 346: goods that no bill was for go back to the supplier. They clear
 * goods received, not yet invoiced at the receipt's price; what they carried
 * of a bill's VAT goes to the units that stay. 10 units at 100,000, 10% VAT
 * that isn't deducted. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { gonePartsOf } from 'models/inventory/goneGoods';
import { NeverBilled } from 'models/inventory/neverBilledBack';
import { receiptBilling } from 'models/inventory/receiptBilling';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { withoutRest } from './linePrices358';
import { Any, closeAll } from './vatCompany287';
import { day as goodsDay, goods, METHODS } from './vatGoods287';

type Method = typeof METHODS[number];
const FIFO = METHODS.find((m) => m === 'FIFO')!;
const NAMES = ['632', '6422', '1561', '3389'];

const start = async (
  method: Method,
  kind: 'household' | 'tt133' = 'household'
) => {
  const g = (await goods(method, kind)) as Any;
  const a = (await g.item()) as string;
  const r = (await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  )) as Doc;
  const bill = (n: number, date: string, line: Any = {}) =>
    g.post(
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
    ) as Promise<Doc>;
  const back = (n: number, date: string) =>
    g.sendBack(r, a, date, n) as Promise<Doc>;
  const now = async () => {
    const b = await g.balances(...NAMES);
    return NAMES.map((n) => b[n] ?? 0);
  };
  const cost = async (date: string) => {
    const [was] = await now();
    await g.ship(a, date, 1);
    return (await now())[0] - was;
  };
  return { g, a, r, bill, back, now, cost };
};

for (const method of METHODS) {
  test(`${method}: 6 billed, 2 sold, the 4 never billed go back`, async (t) => {
    const x = await start(method);
    await x.bill(6, '2026-12-02');
    await x.g.ship(x.a, '2026-12-03', 2);
    const before = await x.now();
    const back = await x.back(4, '2026-12-04');
    t.deepEqual(await x.now(), [220000, 0, 440000, 0]);
    t.equal(await x.g.worth(x.a, x.g.location), 440000, 'the stock book too');
    const { receiptDiscount } = await withReceiptDiscount(x.g.fyo, {
      schemaName: 'PurchaseReceipt',
      name: back.name!,
    });
    t.deepEqual(
      [receiptDiscount?.kind, receiptDiscount?.vat, receiptDiscount?.carried],
      ['return', true, method === FIFO ? '20000.00' : '8000.00'],
      'the approval says it'
    );
    const read = (await x.g.fyo.doc.getDoc('PurchaseReceipt', back.name, {
      skipDocumentCache: true,
    })) as Any;
    const sums: Record<string, number> = {};
    for (const e of (await read.getPosting()).entries as Any[]) {
      const at = String(e.account).split(' ')[0];
      sums[at] =
        (sums[at] ?? 0) + (e.debit?.float ?? 0) - (e.credit?.float ?? 0);
    }
    const [sold, , stock, open] = await x.now();
    t.deepEqual(
      [sums['632'], sums['1561'], sums['3389']],
      [sold - before[0], stock - before[2], open - before[3]],
      'read again, it is what it posted'
    );
    const [s] = [
      ...(await receiptBilling(x.g.fyo, x.r.name!, '9999-12-31')).values(),
    ];
    t.deepEqual([s.unbilled, s.never, s.atNet], [0, 0, 0], 'nothing is open');
    await back.cancel();
    t.deepEqual(await x.now(), before, 'cancelled, as before it');
    await x.back(4, '2026-12-04');
    for (let i = 0; i < 4; i++) t.equal(await x.cost('2026-12-05'), 110000);
    t.deepEqual(await x.now(), [660000, 0, 0, 0]);
  });

  test(`${method}: used and sold, a part goes back, then the rest is billed`, async (t) => {
    const x = await start(method);
    await x.g.issue(x.a, '2026-12-02', 2);
    await x.bill(5, '2026-12-03');
    await x.g.ship(x.a, '2026-12-04', 2);
    await x.back(3, '2026-12-05');
    const [, , , open] = await x.now();
    t.equal(open, -200000, '2 are still to be billed');
    await x.bill(2, '2026-12-06');
    t.deepEqual(await x.now(), [220000, 220000, 330000, 0]);
    for (let i = 0; i < 3; i++) t.equal(await x.cost('2026-12-07'), 110000);
  });

  test(`${method}: a discount, where VAT is deducted`, async (t) => {
    const x = await start(method, 'tt133');
    await x.bill(6, '2026-12-02', { itemDiscountPercent: 10 });
    await x.g.ship(x.a, '2026-12-03', 2);
    await x.back(4, '2026-12-04');
    t.deepEqual(await x.now(), [180000, 0, 360000, 0]);
  });

  test(`${method}: 5 of the billed sold`, async (t) => {
    const x = await start(method);
    await x.bill(6, '2026-12-02');
    await x.g.ship(x.a, '2026-12-03', 5);
    await x.back(4, '2026-12-04');
    t.deepEqual(await x.now(), [550000, 0, 110000, 0]);
  });

  test(`${method}: cancelled after a later sale, which keeps its cost`, async (t) => {
    const x = await start(method);
    await x.bill(6, '2026-12-02');
    await x.g.ship(x.a, '2026-12-03', 2);
    const back = await x.back(4, '2026-12-04');
    await x.g.ship(x.a, '2026-12-05', 3);
    await back.cancel();
    const [sold, , stock, open] = await x.now();
    t.deepEqual([sold + stock, open], [1060000, -400000]);
    t.equal(await x.g.worth(x.a, x.g.location), stock);
    for (let i = 0; i < 5; i++) await x.cost('2026-12-06');
    t.deepEqual(await x.now(), [1060000, 0, 0, -400000], 'even at the end');
  });

  test(`${method}: all units left go back`, async (t) => {
    const x = await start(method);
    await x.bill(6, '2026-12-02');
    await x.g.ship(x.a, '2026-12-03', 6);
    await x.back(4, '2026-12-04');
    t.deepEqual(await x.now(), [660000, 0, 0, 0]);
    t.equal(await x.g.worth(x.a, x.g.location), 0);
  });

  test(`${method}: nothing sold, and no bill: as before`, async (t) => {
    const x = await start(method);
    await x.back(1, '2026-12-02');
    await x.bill(6, '2026-12-03');
    await x.back(3, '2026-12-04');
    t.deepEqual(await x.now(), [0, 0, 660000, 0]);
    for (let i = 0; i < 6; i++) t.equal(await x.cost('2026-12-05'), 110000);
  });

  test(`${method}: billed units moved to another place`, async (t) => {
    const x = await start(method);
    await x.bill(6, '2026-12-02');
    await x.g.move(x.a, '2026-12-03', 3);
    await x.back(4, '2026-12-04');
    t.deepEqual(await x.now(), [0, 0, 660000, 0]);
    t.equal(await x.g.worth(x.a, 'Kho 2'), 330000);
    t.equal(await x.g.worth(x.a, x.g.location), 330000);
    await x.g.ship(x.a, '2026-12-05', 3, 'Kho 2');
    t.deepEqual(await x.now(), [330000, 0, 330000, 0]);
  });

  test(`${method}: a customer brings goods back that a return put VAT on`, async (t) => {
    const x = await start(method);
    await x.bill(6, '2026-12-02');
    const sale = (await x.g.ship(x.a, '2026-12-03', 2)) as Doc;
    await x.back(4, '2026-12-04');
    await x.g.post(
      'Shipment',
      { party: 'KH', date: goodsDay('2026-12-05'), returnAgainst: sale.name },
      [{ item: x.a, location: x.g.location, quantity: -1, rate: 150000 }]
    );
    t.deepEqual(await x.now(), [110000, 0, 550000, 0]);
    for (let i = 0; i < 5; i++) t.equal(await x.cost('2026-12-06'), 110000);
  });

  test(`${method}: some of the billed goods made into others`, async (t) => {
    const x = await start(method);
    const b = (await x.g.item()) as string;
    await x.bill(6, '2026-12-02');
    await x.g.post(
      'StockMovement',
      { movementType: 'Manufacture', date: goodsDay('2026-12-03') },
      [
        { item: x.a, fromLocation: x.g.location, quantity: 2, rate: 100000 },
        { item: b, toLocation: x.g.location, quantity: 1, rate: 200000 },
      ]
    );
    await x.back(4, '2026-12-04');
    t.deepEqual(await x.now(), [0, 0, 660000, 0]);
    t.equal(await x.g.worth(b, x.g.location), 220000, 'the goods made');
    t.equal(await x.g.worth(x.a, x.g.location), 440000);
  });

  test(`${method}: on two lines of the receipt, and two goods in one return`, async (t) => {
    const x = await start(method);
    const b = (await x.g.item()) as string;
    const r = (await x.g.receive(
      [
        { item: x.a, quantity: 5, rate: 100000 },
        { item: b, quantity: 10, rate: 50000 },
        { item: x.a, quantity: 5, rate: 100000 },
      ],
      '2026-12-10'
    )) as Doc;
    await x.back(10, '2026-12-10');
    const line = { account: x.g.acc('3389'), tax: 'VAT-10-IN' };
    await x.g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: goodsDay('2026-12-11'),
        account: x.g.acc('331'),
        backReference: r.name,
      },
      [
        { ...line, item: x.a, rate: 100000, quantity: 6 },
        { ...line, item: b, rate: 50000, quantity: 5 },
      ]
    );
    await x.g.ship(x.a, '2026-12-12', 2);
    await x.g.ship(b, '2026-12-12', 3);
    await x.g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: goodsDay('2026-12-13'), returnAgainst: r.name },
      [
        { item: x.a, location: x.g.location, quantity: -4, rate: 100000 },
        { item: b, location: x.g.location, quantity: -5, rate: 50000 },
      ]
    );
    t.deepEqual(await x.now(), [385000, 0, 550000, 0]);
    t.equal(await x.g.worth(x.a, x.g.location), 440000);
    t.equal(await x.g.worth(b, x.g.location), 110000);
    // Goods on two lines aren't followed first in, first out, but every unit is
    // worth what its line cost, and 3389 has nothing left (issue 358).
    t.deepEqual(await wrongAmounts(x.g.fyo), []);
  });

  test(`${method}: which goods a return put a bill's VAT on`, async (t) => {
    const x = await start(method);
    await x.bill(5, '2026-12-02');
    await x.g.ship(x.a, '2026-12-03', 2);
    await x.g.issue(x.a, '2026-12-03', 1);
    const back = await x.back(5, '2026-12-04');
    const parts = (await gonePartsOf(x.g.fyo, x.r.name!)).filter(
      (p) => p.referenceName === back.name
    );
    const now = await x.now();
    t.deepEqual(now, [220000, 110000, 220000, 0]);
    t.deepEqual(
      parts.map((p) => [
        p.out.referenceType,
        Math.round(p.units * 100) / 100,
        p.amount.float,
      ]),
      method === FIFO
        ? [
            ['Shipment', 2, 20000],
            ['StockMovement', 1, 10000],
          ]
        : [
            ['Shipment', 1, 10000],
            ['StockMovement', 0.5, 5000],
          ]
    );
  });

  test(`${method}: dated back, before a sale`, async (t) => {
    const x = await start(method);
    await x.bill(6, '2026-12-02');
    await x.g.ship(x.a, '2026-12-03', 2);
    await x.g.ship(x.a, '2026-12-10', 1);
    await x.back(4, '2026-12-04');
    const [sold, , stock, open] = await x.now();
    t.deepEqual([sold + stock, open], [660000, 0]);
    t.equal(await x.g.worth(x.a, x.g.location), stock);
    t.comment(`${method}: ${sold} / ${stock}`);
    for (let i = 0; i < 3; i++) await x.cost('2026-12-15');
    t.deepEqual(await x.now(), [660000, 0, 0, 0]);
  });

  test(`${method}: sold in one year, sent back in the next`, async (t) => {
    const x = await start(method);
    await x.bill(6, '2026-12-02');
    await x.g.ship(x.a, '2026-12-03', 2);
    await x.back(4, '2027-01-05');
    t.deepEqual(await x.now(), [220000, 0, 440000, 0]);
  });
}

for (const method of METHODS)
  for (const kind of ['household', 'tt133'] as const)
    test(`${method}, ${kind}: the list of goods in the wrong place`, async (t) => {
      const line = kind === 'tt133' ? { itemDiscountPercent: 10 } : {};
      for (const [sold, years] of [
        [2, false],
        [5, false],
        [6, false],
        [2, true],
      ] as const) {
        const x = await start(method, kind);
        await x.bill(6, '2026-12-02', line);
        await x.g.ship(x.a, '2026-12-03', sold);
        await x.back(4, years ? '2027-01-05' : '2026-12-04');
        t.deepEqual(await wrongAmounts(x.g.fyo), [], `${sold} sold`);
      }
    });

for (const method of METHODS)
  test(`${method}: the list names a return posted before issue 346`, async (t) => {
    const today = NeverBilled.prototype.of;
    for (const [sold, stock] of [
      [2, 440000],
      [5, 110000],
    ]) {
      const x = await start(method);
      await x.bill(6, '2026-12-02');
      await x.g.ship(x.a, '2026-12-03', sold);
      NeverBilled.prototype.of = () => Promise.resolve(0);
      try {
        await withoutRest(() => x.back(4, '2026-12-04'));
      } finally {
        NeverBilled.prototype.of = today;
      }
      const was = await x.now();
      const [w, ...more] = await wrongAmounts(x.g.fyo);
      t.comment(JSON.stringify([was, w]));
      t.deepEqual([w.cant, more.length], [null, 0], `${sold} sold`);
      t.deepEqual(
        w.cost.map((c) => c.amount.float),
        [was[0] - sold * 110000],
        'the cost lacks it'
      );
      t.deepEqual(
        [w.stock[0]?.right.float ?? was[2], w.open[0]?.amount.float ?? 0],
        [stock, was[3]],
        'where it is'
      );
    }
  });

test('another account than 3389 since: an older return put nothing on goods gone', async (t) => {
  const { g, r, bill, back } = await start(FIFO);
  await bill(10, '2026-12-02');
  await g.ship((r.items as Any[])[0].item, '2026-12-03', 2);
  const sent = (await back(4, '2026-12-04')) as Any;
  const read = async (account = '3389') => [
    await sent.carriedOn(g.acc(account)),
    (await gonePartsOf(g.fyo, r.name!)).filter((p) => p.sentBack),
  ];
  t.deepEqual(await read(), [[], []]);
  const settings = await g.fyo.doc.getDoc('InventorySettings');
  await settings.setAndSync({ stockReceivedButNotBilled: g.acc('3388') });
  t.deepEqual(await read('3388'), [[], []], 'its row on 3389 is no cost');
});

/**
 * b: a bill for n, s: n sold, u: used, r: n never billed go back to the
 * supplier, c: the customer brings back n of the first sale, C: of the last,
 * |: the next year.
 */
const SEQUENCES = [
  'b6 s2 r4 c1',
  'b6 s2 r4 c2 s2',
  'b6 s5 r4 c2 s1',
  's2 b6 r4 c1',
  'b6 s2 u2 r4 c1',
  'b6 s2 r2 s1 r2 c1',
  'b6 s2 r2 s1 r2 C1',
  'b6 s2 r2 c1 r2 c1',
  'b6 s4 b2 r2 c1',
  'b6 s4 b2 c1 r2',
  'b6 s4 r2 b2 c1',
  'b3 s3 b3 s2 r4 C1',
  's2 b6 s3 b4 C1',
  // Which sale has the first part shows in the year it came back in.
  'b6 s3 s3 r2 C1 | r2',
  'b6 s3 s3 r2 c1 | r2',
];
const IN_PART = [
  'b6 s4 b2 c1 r2',
  'b6 s3 s3 r2 C1 | r2',
  'b6 s3 s3 r2 c1 | r2',
];
const play = async (
  method: Method,
  kind: 'household' | 'tt133',
  seq: string
) => {
  const line = kind === 'tt133' ? { itemDiscountPercent: 10 } : {};
  const each = kind === 'tt133' ? 90000 : 110000;
  const x = await start(method, kind);
  const sales: Any[] = [];
  let [left, sold, used, d] = [10, 0, 0, 2];
  let month = '2026-12';
  for (const step of seq.split(' ')) {
    if (step === '|') month = '2027-01';
    if (step === '|') continue;
    const n = Number(step.slice(1));
    const date = `${month}-${String(d++).padStart(2, '0')}`;
    if (step[0] === 'b') await x.bill(n, date, line);
    else if (step[0] === 'r') await x.back(n, date);
    else if (step[0] === 'u') await x.g.issue(x.a, date, n);
    else if (step[0] === 's') sales.push(await x.g.ship(x.a, date, n));
    else
      await x.g.post(
        'Shipment',
        {
          party: 'KH',
          date: goodsDay(date),
          returnAgainst: sales[step[0] === 'c' ? 0 : sales.length - 1].name,
        },
        [{ item: x.a, location: x.g.location, quantity: -n, rate: 150000 }]
      );
    if (step[0] === 's') sold += n;
    if (step[0] === 'u') used += n;
    if (/c/i.test(step)) sold -= n;
    if (step[0] !== 'b') left += /c/i.test(step) ? n : -n;
  }
  const right = [sold * each, used * each, left * each, 0];
  return { x, right, named: await wrongAmounts(x.g.fyo) };
};

for (const method of METHODS)
  for (const kind of ['household', 'tt133'] as const)
    test(`${method}, ${kind}: a customer brings goods back, and the list names nothing`, async (t) => {
      for (const seq of SEQUENCES) {
        const { x, right, named } = await play(method, kind, seq);
        const now = await x.now();
        const off = Math.max(...now.map((n, i) => Math.abs(n - right[i])));
        // First in, first out, a unit billed in part that the customer brings
        // back stays so: the books are off, and the list says it.
        if (method === FIFO && IN_PART.includes(seq))
          t.deepEqual([off > 1, named.length], [true, 1], `${seq}: named`);
        else t.deepEqual([off <= 1, named], [true, []], seq);
      }
    });

test('average cost: an old return, then a customer brings goods back', async (t) => {
  const method = METHODS.find((m) => m !== FIFO)!;
  const today = NeverBilled.prototype.of;
  NeverBilled.prototype.of = () => Promise.resolve(0);
  try {
    const { x, right, named } = await withoutRest(() =>
      play(method, 'household', 'b6 s2 r4 c1')
    );
    const now = await x.now();
    // What the 4 carried stayed on the goods in stock, not on the 2 sold.
    t.deepEqual(now, [106000, 0, 554000, 0], 'the books are wrong');
    t.deepEqual(
      [
        named.length,
        named[0].cant,
        named[0].cost.map((c) => c.amount.float),
        named[0].stock.map((s) => [s.booked.float, s.right.float]),
        named[0].open,
      ],
      [1, null, [now[0] - right[0]], [[now[2], right[2]]], []],
      'and named by what is right for every unit'
    );
  } finally {
    NeverBilled.prototype.of = today;
  }
});

test('close', closeAll);
