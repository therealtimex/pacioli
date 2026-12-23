/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 346: named cases of a delivery billed in parts. 10 units at 100,000,
 * 10% VAT that isn't deducted. The random ones: testBillInParts346.spec.ts.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { gonePartsOf } from 'models/inventory/goneGoods';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { receiptDiscountParts } from 'models/inventory/receiptDiscount';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day as goodsDay, goods, METHODS } from './vatGoods287';

type Method = typeof METHODS[number];
const FIFO = METHODS.find((m) => m === 'FIFO')!;
const AVERAGE = METHODS.find((m) => m !== 'FIFO')!;
const ACCOUNTS = ['632', '6422', '1561'];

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
  const now = async (...names: string[]) => {
    const b = await g.balances(...(names.length ? names : ACCOUNTS));
    return (names.length ? names : ACCOUNTS).map((n) => b[n] ?? 0);
  };
  /** What a step puts on each account. */
  const puts = async (step: () => Promise<unknown>) => {
    const before = await now();
    await step();
    return (await now()).map((n, i) => n - before[i]);
  };
  const sell = (n: number, date: string, at?: string) => g.ship(a, date, n, at);
  const move = (n: number, date: string, from: string, to: string) =>
    g.post(
      'StockMovement',
      { movementType: 'MaterialTransfer', date: goodsDay(date) },
      [
        {
          item: a,
          fromLocation: from,
          toLocation: to,
          quantity: n,
          rate: 100000,
        },
      ]
    );
  return { g, a, r, bill, now, puts, sell, move };
};
type Start = Awaited<ReturnType<typeof start>>;
const said = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};

/** A sale with its invoice: it has to stay, and keeps its cost. */
async function invoiced(g: Any, item: string, date: string, n: number) {
  const sale = (await g.ship(item, date, n)) as Doc;
  const d = await draftInvoiceFromStockTransfer(g.fyo, {
    transferType: 'Shipment',
    transfer: sale.name!,
    date,
  });
  await ((await g.fyo.doc.getDoc('SalesInvoice', d.name)) as Doc).submit();
}

/** What the last bill puts on 632, 6422 and 1561: finance-architect's table. */
const TABLE: [string, Method, (x: Start) => Promise<unknown>, number[]][] = [
  [
    '6 billed, 5 sold',
    AVERAGE,
    async (x) => {
      await x.bill(6, '2026-12-02');
      await x.sell(5, '2026-12-03');
    },
    [20000, 0, 20000],
  ],
  [
    '5 sold, 6 billed',
    AVERAGE,
    async (x) => {
      await x.sell(5, '2026-12-02');
      await x.bill(6, '2026-12-03');
    },
    [40000, 0, 0],
  ],
  [
    '2 sold, 6 billed, 3 sold',
    AVERAGE,
    async (x) => {
      await x.sell(2, '2026-12-02');
      await x.bill(6, '2026-12-03');
      await x.sell(3, '2026-12-04');
    },
    [27500, 0, 12500],
  ],
  [
    '6 billed, 3 sold, 2 used',
    AVERAGE,
    async (x) => {
      await x.bill(6, '2026-12-02');
      await x.sell(3, '2026-12-03');
      await x.g.issue(x.a, '2026-12-04', 2);
    },
    [12000, 8000, 20000],
  ],
  [
    '3 sold, 4 used, 6 billed',
    FIFO,
    async (x) => {
      await x.sell(3, '2026-12-02');
      await x.g.issue(x.a, '2026-12-03', 4);
      await x.bill(6, '2026-12-04');
    },
    [30000, 10000, 0],
  ],
  [
    '6 billed, 5 sold',
    FIFO,
    async (x) => {
      await x.bill(6, '2026-12-02');
      await x.sell(5, '2026-12-03');
    },
    [40000, 0, 0],
  ],
];
for (const [label, method, steps, right] of TABLE)
  test(`${method}: ${label}, then the last 4 are billed`, async (t) => {
    const x = await start(method);
    await steps(x);
    t.deepEqual(await x.puts(() => x.bill(4, '2026-12-08')), right);
    t.deepEqual(await x.now('3389'), [0]);
  });

for (const method of METHODS) {
  test(`${method}: the last bill in the next year`, async (t) => {
    const x = await start(method);
    await x.bill(6, '2026-12-02');
    await x.sell(5, '2026-12-03');
    const right = method === FIFO ? [40000, 0, 0] : [20000, 0, 20000];
    t.deepEqual(await x.puts(() => x.bill(4, '2027-01-05')), right);
    t.deepEqual(await x.now('1561', '3389'), [550000, 0]);
  });

  test(`${method}: three bills, nothing gone: every unit costs the same`, async (t) => {
    const x = await start(method);
    await x.bill(2, '2026-12-02');
    await x.bill(3, '2026-12-03');
    await x.bill(5, '2026-12-04');
    for (let i = 0; i < 10; i++)
      t.deepEqual(
        await x.puts(() => x.sell(1, '2026-12-05')),
        [110000, 0, -110000]
      );
  });

  test(`${method}: a discount, where VAT is deducted`, async (t) => {
    const x = await start(method, 'tt133');
    const less = { itemDiscountPercent: 10 };
    await x.bill(6, '2026-12-02', less);
    await x.sell(5, '2026-12-03');
    const right = method === FIFO ? [-40000, 0, 0] : [-20000, 0, -20000];
    t.deepEqual(await x.puts(() => x.bill(4, '2026-12-04', less)), right);
    t.deepEqual(await x.now('1561', '3389'), [450000, 0]);
  });

  test(`${method}: VAT as much as the discount has no value, but its units`, async (t) => {
    const x = await start(method);
    // 100,000 less 9,091 a unit, and 10% on the rest, is 100,000 again.
    await x.bill(4, '2026-12-02', {
      setItemDiscountAmount: true,
      itemDiscountAmount: x.g.fyo.pesa('9091'),
    });
    await x.bill(6, '2026-12-03');
    await x.sell(10, '2026-12-04');
    const [sold, , stock] = await x.now();
    t.equal(stock, 0);
    t.ok(Math.abs(sold - 1060000) <= 2, `${sold}`);
  });

  test(`${method}: goods moved away and back, entered before the bill and dated after it`, async (t) => {
    const x = await start(method);
    const { location } = x.g;
    await x.bill(4, '2026-12-02');
    await x.move(3, '2026-12-10', location, 'Kho 2');
    await x.move(2, '2026-12-11', 'Kho 2', location);
    await x.bill(6, '2026-12-05');
    t.deepEqual(await x.now('1561', '3389'), [1100000, 0]);
    t.equal(await x.g.worth(x.a, location), 990000);
    for (let i = 0; i < 9; i++)
      t.deepEqual((await x.puts(() => x.sell(1, '2026-12-15')))[0], 110000);
  });

  test(`${method}: a sale entered after the bill and dated before it`, async (t) => {
    const x = await start(method);
    await x.bill(4, '2026-12-02');
    await x.bill(4, '2026-12-08');
    await x.sell(2, '2026-12-06');
    await x.bill(2, '2026-12-09');
    t.deepEqual(await x.now(), [220000, 0, 880000]);
    for (let i = 0; i < 8; i++)
      t.deepEqual((await x.puts(() => x.sell(1, '2026-12-15')))[0], 110000);
    t.deepEqual(await x.now('1561', '3389'), [0, 0]);
  });

  test(`${method}: units a customer brought back, dated after the bill`, async (t) => {
    const x = await start(method);
    await x.bill(4, '2026-12-02');
    const s = (await x.sell(3, '2026-12-03')) as Doc;
    await x.g.post(
      'Shipment',
      { party: 'KH', date: goodsDay('2026-12-10'), returnAgainst: s.name },
      [{ item: x.a, location: x.g.location, quantity: -2, rate: 150000 }]
    );
    await x.bill(6, '2026-12-05');
    t.deepEqual(await x.now(), [110000, 0, 990000]);
    for (let i = 0; i < 9; i++)
      t.deepEqual((await x.puts(() => x.sell(1, '2026-12-15')))[0], 110000);
    t.deepEqual(await x.now(), [1100000, 0, 0]);
  });

  test(`${method}: an outflow whose goods can't be told: refused, with a way`, async (t) => {
    const x = await start(method);
    await x.bill(6, '2026-12-02');
    const s = (await x.sell(5, '2026-12-03')) as Doc;
    // As before Pacioli recorded lots (issue 63).
    const [row] = (await x.g.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['name'],
      filters: { referenceName: s.name },
    })) as { name: string }[];
    await x.g.fyo.db.update('StockLedgerEntry', { name: row.name, lots: null });
    const before = await x.now();
    const why = await said(() => x.bill(4, '2026-12-08'));
    t.ok(
      /can't tell which ones this bill is for\. Enter the bill without/.test(
        why
      ),
      why
    );
    t.deepEqual(await x.now(), before);
  });
}

for (const method of METHODS)
  test(`${method}: the list of goods in the wrong place, with a sale entered late`, async (t) => {
    const x = await start(method);
    await x.bill(4, '2026-12-05');
    await x.bill(4, '2026-12-06');
    await x.sell(5, '2026-12-03');
    await x.bill(2, '2026-12-08');
    const [sold, stock, open] = await x.now('632', '1561', '3389');
    t.deepEqual(
      [sold, stock, open],
      method === 'FIFO' ? [520000, 580000, 0] : [520000, 580000, 0]
    );
    // As with one bill: what the 5 cost lacks is named, with its amount.
    const [w, ...more] = await wrongAmounts(x.g.fyo);
    t.deepEqual([w?.cant, more.length], [null, 0]);
    t.deepEqual(
      [w.cost.map((c) => c.amount.float), w.stock[0].right.float],
      [[sold - 550000], 550000]
    );
    // Once all is sold there is nothing to name.
    await x.sell(5, '2026-12-20');
    t.deepEqual(await x.now('632', '1561', '3389'), [1100000, 0, 0]);
    t.deepEqual(await wrongAmounts(x.g.fyo), []);
  });

for (const kind of ['household', 'tt133'] as const)
  test(`${kind}: the agent drafts each bill of a delivery from its receipt`, async (t) => {
    const { g, a, r, now, sell } = (await start('FIFO', kind)) as Any;
    const draft = (number: string, date: string) =>
      g.write('draft_invoice_from_receipt', {
        receipt: r.name,
        date,
        invoiceSeries: '1C26TAA',
        invoiceNumber: number,
        lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
      });
    const post = async (d: Any, quantity: number, date: string) => {
      await g.write('update_draft_invoice', {
        schemaName: 'PurchaseInvoice',
        name: d.name,
        party: 'NCC',
        date,
        items: [{ item: a, quantity, rate: '100000', tax: 'VAT-10-IN' }],
      });
      await (await g.fyo.doc.getDoc('PurchaseInvoice', d.name)).submit();
    };
    const unitsOf = (d: Any) =>
      (d.items ?? d.lines).map((l: Any) => Number(l.quantity));
    const first = await draft('1', '2026-12-02');
    t.deepEqual(unitsOf(first), [10]);
    await post(first, 5, '2026-12-02');
    await sell(3, '2026-12-03');
    await g.sendBack(r, a, '2026-12-04', 1);
    const second = await draft('2', '2026-12-05');
    t.deepEqual(unitsOf(second), [4], 'less those sent back');
    await post(second, 1, '2026-12-05');
    const third = await draft('3', '2026-12-06');
    t.deepEqual(unitsOf(third), [3]);
    await post(third, 3, '2026-12-06');
    const each = kind === 'household' ? 110000 : 100000;
    t.deepEqual(await now('632', '1561', '3389'), [3 * each, 6 * each, 0]);
    let said = '';
    await draft('4', '2026-12-07').catch((e: Error) => (said = e.message));
    t.ok(/is invoiced already by .*, .*, PINV-\d+$/.test(said), said);
  });

test('a second bill typed without the receipt: the agent is told of the receipt', async (t) => {
  const { g, a, r, bill } = (await start('FIFO')) as Any;
  await bill(6, '2026-12-02');
  const typed = await g.write('create_draft_purchase_invoice', {
    party: 'NCC',
    date: '2026-12-05',
    invoiceSeries: '1C26TAA',
    invoiceNumber: '2',
    items: [{ item: a, quantity: 4, rate: '100000', tax: 'VAT-10-IN' }],
  });
  const { left, message } = typed.vatInCost;
  t.deepEqual([left[0].kind, left[0].receipts], ['billed', [r.name]]);
  t.ok(/from the receipt with draft_invoice_from_receipt/.test(message));
  await g.write('discard_draft', {
    schemaName: 'PurchaseInvoice',
    name: typed.name,
  });
  const made = await g.write('draft_invoice_from_receipt', {
    receipt: r.name,
    date: '2026-12-05',
    invoiceSeries: '1C26TAA',
    invoiceNumber: '2',
    lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
  });
  t.deepEqual(made.vatInCost.left, [], 'nothing stays on 3389');
});

/** One receipt with the same goods on several lines, and one bill made of it. */
const oneBill = async (
  method: Method,
  lines: { quantity: number; rate: number; location?: string }[],
  before: (g: Any, a: string, r: Doc) => Promise<unknown> = async () =>
    undefined,
  billed = lines
) => {
  const g = (await goods(method, 'household')) as Any;
  const a = (await g.item()) as string;
  const r = (await g.receive(
    lines.map((l) => ({ item: a, ...l })),
    '2026-12-01'
  )) as Doc;
  await before(g, a, r);
  const bill = (await g.post(
    'PurchaseInvoice',
    {
      party: 'NCC',
      date: goodsDay('2026-12-05'),
      account: g.acc('331'),
      backReference: r.name,
    },
    billed.map(({ quantity, rate }) => ({
      item: a,
      account: g.acc('3389'),
      rate,
      tax: 'VAT-10-IN',
      quantity,
    }))
  )) as Doc;
  /** What each of the next `n` sold costs. */
  const costs = async (n: number, at?: string) => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const was = (await g.balances('632'))['632'] ?? 0;
      await g.ship(a, '2026-12-15', 1, at);
      out.push(((await g.balances('632'))['632'] ?? 0) - was);
    }
    return out;
  };
  return { g, a, r, bill, costs };
};

test('the same goods on two lines of a receipt: each unit has its own VAT', async (t) => {
  for (const second of [100000, 80000]) {
    const each = Math.round(second * 1.1);
    const two = [
      { quantity: 5, rate: 100000 },
      { quantity: 5, rate: second },
    ];
    const x = await oneBill(FIFO, two);
    const parts = await receiptDiscountParts(x.bill as Invoice);
    t.deepEqual(
      parts.map((p) => [p.index, p.left, p.inStock.float]).sort(),
      [
        [0, 5, -50000],
        [1, 5, -second / 2],
      ],
      'read as posted'
    );
    t.deepEqual(await x.costs(10), [
      ...Array(5).fill(110000),
      ...Array(5).fill(each),
    ]);
    // Some sold before the bill: they are the first line's.
    const y = await oneBill(FIFO, two, (g, a) => g.ship(a, '2026-12-03', 3));
    t.equal((await y.g.balances('632'))['632'], 330000, `${second}: 3 sold`);
    t.deepEqual(await y.costs(7), [
      ...Array(2).fill(110000),
      ...Array(5).fill(each),
    ]);
    t.deepEqual(await y.g.balances('1561', '3389'), { '1561': 0, '3389': 0 });
    // A customer brought 2 of 4 back: they are the lot's last units.
    const z = await oneBill(FIFO, two, async (g, a) => {
      const s = (await g.ship(a, '2026-12-02', 4)) as Doc;
      await g.post(
        'Shipment',
        {
          party: 'KH',
          date: goodsDay('2026-12-03'),
          returnAgainst: s.name,
        },
        [{ item: a, location: g.location, quantity: -2, rate: 150000 }]
      );
    });
    const [sold, stock, open] = Object.values(
      await z.g.balances('632', '1561', '3389')
    ) as number[];
    t.deepEqual([sold + stock, open], [550000 + 5 * each, 0], 'all of it');
    t.deepEqual(await z.costs(8), [
      110000,
      ...Array(5).fill(each),
      ...Array(2).fill(110000),
    ]);
  }
});

for (const method of METHODS) {
  test(`${method}: units brought back later, more than the bill leaves in stock`, async (t) => {
    const x = await start(method);
    await x.bill(4, '2026-12-02');
    const s = (await x.sell(6, '2026-12-03')) as Doc;
    const sold = method === FIFO ? 100000 : 104000;
    // At average cost what is there that day has the whole bill's part.
    const [early, late] = method === FIFO ? [110000, 110000] : [113000, 109400];
    t.deepEqual(await x.now('632'), [6 * sold]);
    await x.g.post(
      'Shipment',
      { party: 'KH', date: goodsDay('2026-12-10'), returnAgainst: s.name },
      [{ item: x.a, location: x.g.location, quantity: -2, rate: 150000 }]
    );
    await x.bill(6, '2026-12-05');
    t.deepEqual(await x.now('632', '1561', '3389'), [440000, 660000, 0]);
    // One that leaves before they are back.
    t.deepEqual((await x.puts(() => x.sell(1, '2026-12-08')))[0], early);
    for (let i = 0; i < 5; i++)
      t.deepEqual((await x.puts(() => x.sell(1, '2026-12-15')))[0], late);
  });

  test(`${method}: a bill is corrected after a sale kept its VAT`, async (t) => {
    const cases: [number[], number, number[], number][] = [
      // Bills before the sale, units sold, bills after, the last cancelled.
      [[10], 5, [6, 4], 5],
      [[6, 4], 5, [4], 5],
      [[6, 4], 8, [4], 2],
    ];
    for (const [first, n, then, rest] of cases) {
      const x = await start(method);
      let bill: Doc | undefined;
      for (const b of first) bill = await x.bill(b, '2026-12-02');
      await invoiced(x.g, x.a, '2026-12-03', n);
      await (
        (await x.g.fyo.doc.getDoc('PurchaseInvoice', bill!.name!)) as Doc
      ).cancel();
      const why = await said(async () => {
        for (const b of then) await x.bill(b, '2026-12-08');
      });
      const label = `${first.join(' + ')}, ${n} sold`;
      t.equal(why, '', `${label}: it posts`);
      const [sold, , stock, open] = await x.now(...ACCOUNTS, '3389');
      t.deepEqual([sold + stock, open], [1100000, 0], label);
      t.comment(`${method} ${label}: ${sold} / ${stock}`);
      await x.sell(rest, '2026-12-20');
      t.deepEqual(await x.now('632', '1561'), [1100000, 0], `${label}: all`);
    }
  });

  test(`${method}: which sales a bill is on, beside a bill of other goods`, async (t) => {
    const read: unknown[] = [];
    for (const other of [false, true]) {
      const g = (await goods(method, 'household')) as Any;
      const [b, a] = [await g.item(), await g.item()] as string[];
      const line = (item: string, quantity: number) => ({
        item,
        quantity,
        rate: 100000,
      });
      const r = (await g.receive(
        [line(b, 10), line(a, 10)],
        '2026-12-01'
      )) as Doc;
      const bill = async (item: string, n: number, date: string) =>
        (await g.post(
          'PurchaseInvoice',
          {
            party: 'NCC',
            date: goodsDay(date),
            account: g.acc('331'),
            backReference: r.name,
          },
          [{ ...line(item, n), account: g.acc('3389'), tax: 'VAT-10-IN' }]
        )) as Doc;
      if (other) {
        await g.ship(b, '2026-12-02', 1);
        await bill(b, 10, '2026-12-02');
      }
      await bill(a, 6, '2026-12-03');
      // At average cost each has a part of the first bill already.
      await g.ship(a, '2026-12-04', 3);
      await g.ship(a, '2026-12-04', 3);
      await bill(a, 4, '2026-12-05');
      read.push(
        (await gonePartsOf(g.fyo, r.name!))
          .filter((p) => p.item === a)
          .map((p) => [p.out.date, p.units, p.amount.float])
      );
    }
    t.deepEqual(
      (read[0] as number[][]).map((x) => x[1]),
      method === FIFO ? [3, 1] : [1.2, 1.2]
    );
    t.deepEqual(read[1], read[0]);
  });
}

for (const method of METHODS)
  test(`${method}: goods in two places, some sent back before the bill`, async (t) => {
    const second = 'Kho 2';
    const two = (g: Any) => [
      { quantity: 5, rate: 100000, location: String(g.location) },
      { quantity: 5, rate: 100000, location: second },
    ];
    const run = async (back: number, n: number, late = false) => {
      const g = (await goods(method, 'household')) as Any;
      const a = (await g.item()) as string;
      const r = (await g.post(
        'PurchaseReceipt',
        { party: 'NCC', date: goodsDay('2026-12-01') },
        two(g).map((l) => ({ item: a, ...l }))
      )) as Doc;
      const send = () =>
        g.post(
          'PurchaseReceipt',
          {
            party: 'NCC',
            date: goodsDay('2026-12-02'),
            returnAgainst: r.name,
          },
          [{ item: a, location: g.location, quantity: -back, rate: 100000 }]
        );
      if (!late) await send();
      const bill = (await g.post(
        'PurchaseInvoice',
        {
          party: 'NCC',
          date: goodsDay('2026-12-05'),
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
          },
        ]
      )) as Doc;
      const split = async () =>
        (await receiptDiscountParts(bill as Invoice)).map((p) => [
          p.location === second ? 2 : 1,
          p.units,
          p.inStock.neg().float,
          p.sold.neg().float,
        ]);
      return { g, a, split, send };
    };
    const all = await run(3, 7);
    t.deepEqual(await all.g.balances('632', '1561', '3389'), {
      '632': 0,
      '1561': 770000,
      '3389': 0,
    });
    t.equal(await all.g.worth(all.a, all.g.location), 220000);
    t.equal(await all.g.worth(all.a, second), 550000);
    t.deepEqual(await all.split(), [
      [1, 2, 20000, 0],
      [2, 5, 50000, 0],
    ]);
    // A part of them: the first place has 2 to bill.
    const some = await run(3, 5);
    t.deepEqual(await some.split(), [
      [1, 2, 20000, 0],
      [2, 3, 30000, 0],
    ]);
    // What goes back after the bill doesn't change how it is read.
    const late = await run(3, 5, true);
    const posted = await late.split();
    t.deepEqual(posted, [[1, 5, 50000, 0]]);
    await late.send();
    t.deepEqual(await late.split(), posted, 'read as it posted');
  });

test('close', closeAll);
