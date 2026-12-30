/**
 * Issues 459 and 460: "Goods received, not yet invoiced" names as wrong only
 * what is. Goods receipts whose bills belong together are one entry, prices are
 * compared by the units of each item, and a difference that a posted entry has
 * corrected to exactly 0 says by which. All made up.
 */
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';
type Row = [number, number, number?];
/** How many receipts, open, corrected by how many, the price differences. */
type Listed = [number, number, number, [number, number][]];

async function company(kind: string) {
  const g = (await goods('MovingAverage', kind as Any)) as Any;
  const items = [await g.item(), await g.item()];
  const account = g.acc('3389');
  /** Units, price, and 1 for the second item. */
  const lines = (rows: Row[]) =>
    rows.map(([quantity, rate, i = 0]) => ({ item: items[i], quantity, rate }));
  const receive = (rows: Row[], date = '2026-08-01') =>
    g.receive(lines(rows), date);
  const bill = (receipt: Any, rows: Row[], date = '2026-08-05') =>
    g.post(
      PI,
      {
        party: 'NCC',
        date: day(date),
        account: g.acc('331'),
        ...(receipt ? { backReference: receipt.name } : {}),
      },
      lines(rows).map((l) => ({ ...l, account, tax: VAT }))
    );
  const entry = async (amount: number, more: Any, date = '2026-08-31') => {
    const doc = g.fyo.doc.getNewDoc('JournalEntry', {
      date: day(date),
      entryType: 'Journal Entry',
      ...more,
    });
    const [debit, credit] = [amount, 0];
    await doc.append('accounts', { account: g.acc('632'), debit, credit });
    await doc.append('accounts', { account, debit: credit, credit: debit });
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** Out and in again at a dearer price, as #460 has it. */
  const outAndIn = async (units: number, more: number, date = '2026-08-31') => {
    for (const [movementType, place, rate] of [
      ['MaterialIssue', 'fromLocation', 80000],
      ['MaterialReceipt', 'toLocation', 80000 + more],
    ] as const)
      await g.post('StockMovement', { movementType, date: day(date) }, [
        {
          ...{ item: items[0], quantity: units, rate, account },
          [place]: g.location,
        },
      ]);
  };
  const list = async () => {
    const v = await g.read('get_received_not_billed', { asOf: '2026-12-31' });
    const rows = v.receipts.map((x: Any) => [
      x.receipts.length,
      Number(x.open),
      x.correctedBy.length,
      x.priceDifferences.map((p: Any) => [p.quantity, Number(p.difference)]),
    ]) as Listed[];
    return { rows, ties: v.ties as boolean, left: v.unattributed.length };
  };
  return { g, items, receive, bill, entry, outAndIn, list };
}
type Company = Awaited<ReturnType<typeof company>>;

/** 8 at 80,000, billed at 90,000: open, with the VAT where it is a cost. */
const DEARER: [number, number][] = [[8, 80000]];
const ONE: Row[] = [[8, 80000]];
const HIGH: Row[] = [[8, 90000]];

type Case = {
  what: string;
  run: (c: Company, full: number) => Promise<unknown>;
  /** What is listed; `full` is the whole difference of DEARER. */
  is: (full: number, vat: boolean) => Listed[];
  left?: number;
};
const wrong = (full: number): Listed => [1, -full, 0, DEARER];
const corrected: Listed = [1, 0, 1, []];
const named = (what: string, more: (name: string) => Any): Case => ({
  what,
  run: async (c, full) => {
    const r = await c.receive(ONE);
    await c.bill(r, HIGH);
    await c.entry(full, more(r.name));
  },
  is: () => [corrected],
});

const CASES: Case[] = [
  {
    what: 'two goods receipts of one bill',
    run: async ({ g, items, bill }) => {
      const b = await bill(null, ONE);
      for (const quantity of [5, 3])
        await g.post(
          PR,
          { party: 'NCC', date: day('2026-08-06'), backReference: b.name },
          [{ item: items[0], quantity, rate: 80000, location: g.location }]
        );
    },
    // Typed without the VAT that a household's bill has in the cost (#460).
    is: (_, vat) => (vat ? [[2, -64000, 0, [[8, 64000]]]] : []),
  },
  // An entry can name one goods receipt of the bill, or all.
  ...[1, 2].map(
    (many): Case => ({
      what: `two of one bill, corrected by an entry that names ${many}`,
      run: async ({ g, items, bill, entry }, full) => {
        const b = await bill(null, HIGH);
        const names: string[] = [];
        for (const quantity of [5, 3]) {
          const { name } = await g.post(
            PR,
            { party: 'NCC', date: day('2026-08-06'), backReference: b.name },
            [{ item: items[0], quantity, rate: 80000, location: g.location }]
          );
          names.push(name);
        }
        const userRemark = `For ${names.slice(0, many).join(', ')}`;
        await entry(full, { userRemark });
      },
      is: () => [[2, 0, 1, []]],
    })
  ),
  {
    what: 'one item at two prices, billed the same',
    run: async (c) => {
      const rows: Row[] = [
        [5, 80000],
        [3, 100000],
      ];
      await c.bill(await c.receive(rows), rows);
    },
    is: () => [],
  },
  {
    what: 'billed with two more at the dearer price',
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
    is: (_, vat) => [[1, vat ? -114000 : -40000, 0, [[2, 40000]]]],
  },
  {
    what: 'two items that even out stay',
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
    is: (_, vat) => [
      [
        1,
        vat ? -70000 : 0,
        0,
        [
          [5, 50000],
          [5, -50000],
        ],
      ],
    ],
  },
  {
    what: 'one item that evens out in one place',
    run: async (c) =>
      c.bill(
        await c.receive([
          [1, 80000],
          [1, 100000],
        ]),
        [[2, 90000]]
      ),
    is: () => [],
  },
  {
    what: 'one item that evens out over two places',
    run: async ({ g, items, bill }) => {
      const other = 'Another place';
      await g.fyo.doc.getNewDoc('Location', { name: other }).sync();
      const its = { item: items[0], quantity: 1 };
      const r = await g.post(PR, { party: 'NCC', date: day('2026-08-01') }, [
        { ...its, rate: 80000, location: g.location },
        { ...its, rate: 100000, location: other },
      ]);
      await bill(r, [[2, 90000]]);
    },
    // Its VAT, where it is a cost, is in the goods.
    is: () => [
      [
        1,
        0,
        0,
        [
          [1, 10000],
          [1, -10000],
        ],
      ],
    ],
  },
  // 8.79 dollars are 222,738.6 đồng: received at 222,739, or at 2 đồng more.
  ...[0, 2].map(
    (more): Case => ({
      what: `a bill in dollars, ${more} đồng apart`,
      run: async ({ g, items, receive }) => {
        const party = { name: 'Abroad', role: 'Supplier', currency: 'USD' };
        await g.fyo.doc
          .getNewDoc('Party', { ...party, defaultAccount: g.acc('331') })
          .sync();
        const r = await receive([[10, 222739 + more]]);
        await g.post(
          PI,
          {
            ...{ party: 'Abroad', date: day('2026-08-05') },
            ...{ account: g.acc('331'), backReference: r.name },
            ...{ currency: 'USD', exchangeRate: 25340 },
          },
          [
            {
              ...{ item: items[0], quantity: 10, rate: g.fyo.pesa(8.79) },
              account: g.acc('3389'),
            },
          ]
        );
      },
      // What rounding leaves stays open, but isn't another price.
      is: () => [[1, 4 + more * 10, 0, more ? [[10, -24]] : []]],
    })
  ),
  ...[
    { parts: [8], bills: [8] },
    { parts: [5, 3], bills: [8] },
    // The order doesn't tell which bill is for which: one entry.
    { parts: [5, 3], bills: [5, 2] },
  ].map(
    ({ parts, bills }): Case => ({
      what: `${parts.length} from an order, and its bills: ${bills.length}`,
      run: async ({ g, items }) => {
        const order = await g.write('create_draft_purchase_order', {
          party: 'NCC',
          date: '2026-08-01',
          items: [{ item: items[0], quantity: 8, rate: '80000', tax: VAT }],
        });
        await g.write('confirm_order', { order: order.name });
        const [line] = (await g.fyo.db.getAllRaw('PurchaseOrderItem', {
          fields: ['name'],
          filters: { parent: order.name },
        })) as Any[];
        const draft = async (tool: string, type: string, quantity: number) => {
          const { location } = g;
          const made = await g.write(tool, {
            ...{ order: order.name, date: '2026-08-05' },
            ...(type === PR ? { location } : {}),
            lines: [{ orderItem: line.name, quantity }],
          });
          await (await g.fyo.doc.getDoc(type, made.draft.name)).submit();
        };
        for (const n of parts) await draft('draft_receipt_from_order', PR, n);
        for (const n of bills) await draft('draft_invoice_from_order', PI, n);
      },
      is: (_, vat) => {
        const billed = bills.reduce((a, n) => a + n, 0);
        const open = 640000 - billed * (vat ? 88000 : 80000);
        return open ? [[parts.length, open, 0, []]] : [];
      },
    })
  ),
  named('named in the remark', (name) => ({ userRemark: `Price (${name}).` })),
  named('named as the reference', (name) => ({ referenceNumber: name })),
  {
    what: 'the exact way: out, in and an entry',
    run: async (c, full) => {
      const r = await c.receive(ONE);
      await c.bill(r, HIGH);
      await c.g.ship(c.items[0], '2026-08-10', 5);
      await c.outAndIn(3, full / 8);
      await c.entry((full / 8) * 5, { userRemark: `For ${r.name}` });
    },
    is: () => [[1, 0, 3, []]],
  },
  {
    what: 'two entries, 0 together',
    run: async (c, full) => {
      const r = await c.receive(ONE);
      await c.bill(r, HIGH);
      const more = { userRemark: `For ${r.name}` };
      await c.entry(full - 20000, more);
      await c.entry(20000, more, '2026-09-30');
    },
    is: () => [[1, 0, 2, []]],
  },
  {
    what: 'corrected before the bill came',
    run: async (c, full) => {
      const r = await c.receive(ONE);
      await c.entry(full, { userRemark: `For ${r.name}` });
      await c.bill(r, HIGH, '2026-09-10');
    },
    is: () => [corrected],
  },
  {
    what: 'the same entry twice',
    run: async (c, full) => {
      const r = await c.receive(ONE);
      await c.bill(r, HIGH);
      for (let i = 0; i < 2; i++)
        await c.entry(full, { userRemark: `For ${r.name}` });
    },
    is: (full) => [wrong(full)],
    left: 2,
  },
  {
    ...named('another amount', (name) => ({ userRemark: `For ${name}` })),
    run: async (c, full) => {
      const r = await c.receive(ONE);
      await c.bill(r, HIGH);
      await c.entry(full - 1000, { userRemark: `For ${r.name}` });
    },
    is: (full) => [wrong(full)],
    left: 1,
  },
  {
    ...named('the number of others', (name) => ({
      userRemark: `For ${name}5 and X-${name}`,
    })),
    is: (full) => [wrong(full)],
    left: 1,
  },
  {
    ...named('no number', () => ({ userRemark: 'Price' })),
    is: (full) => [wrong(full)],
    left: 1,
  },
  ...[1, 2].map(
    (times): Case => ({
      what: `one entry that names two, for ${times}`,
      run: async (c, full) => {
        const names: string[] = [];
        for (const i of [0, 1]) {
          const r = await c.receive([[8, 80000, i]]);
          await c.bill(r, [[8, 90000, i]]);
          names.push(r.name);
        }
        await c.entry(full * times, {
          userRemark: `For ${names.join(' and ')}`,
        });
      },
      is: (full) => [wrong(full), wrong(full)],
      left: 1,
    })
  ),
  {
    what: 'an entry from before the goods came',
    run: async (c, full) => {
      const r = await c.receive(ONE);
      await c.bill(r, HIGH);
      await c.entry(full, { userRemark: `For ${r.name}` }, '2026-07-31');
    },
    is: (full) => [wrong(full)],
    left: 1,
  },
  {
    what: 'goods out and in from before they came',
    run: async (c, full) => {
      const { g, items } = c;
      const its = { item: items[0], quantity: 8, rate: 80000 };
      await g.post(
        'StockMovement',
        { movementType: 'MaterialReceipt', date: day('2026-07-01') },
        [{ ...its, account: g.acc('632'), toLocation: g.location }]
      );
      await c.outAndIn(3, full / 8, '2026-07-15');
      const r = await c.receive(ONE);
      await c.bill(r, HIGH);
      await c.entry((full / 8) * 5, { userRemark: `For ${r.name}` });
    },
    is: (full) => [wrong(full)],
    left: 3,
  },
  {
    what: 'a cancelled entry',
    run: async (c, full) => {
      const r = await c.receive(ONE);
      await c.bill(r, HIGH);
      await (await c.entry(full, { referenceNumber: r.name })).cancel();
    },
    is: (full) => [wrong(full)],
  },
  {
    what: 'goods back after the correction',
    run: async (c, full) => {
      const r = await c.receive(ONE);
      await c.bill(r, HIGH);
      await c.entry(full, { referenceNumber: r.name });
      const { location } = c.g;
      await c.g.post(
        PR,
        { party: 'NCC', date: day('2026-09-01'), returnAgainst: r.name },
        [{ item: c.items[0], quantity: -2, rate: 80000, location }]
      );
    },
    is: (full) => [[1, -full - 160000, 0, DEARER]],
    left: 1,
  },
  {
    what: 'goods out and in that fit two',
    run: async (c, full) => {
      const r = await c.receive(ONE);
      await c.bill(r, HIGH);
      await c.bill(await c.receive(ONE, '2026-08-02'), HIGH);
      await c.outAndIn(3, full / 8);
      await c.entry((full / 8) * 5, { userRemark: `For ${r.name}` });
    },
    is: (full) => [wrong(full), wrong(full)],
    left: 3,
  },
];

for (const kind of ['tt133', 'household'])
  for (const { what, run, is, left = 0 } of CASES)
    test(`${kind}: ${what}`, async (t) => {
      const c = await company(kind);
      const vat = kind === 'household';
      const full = vat ? 152000 : 80000;
      await run(c, full);
      const now = await c.list();
      t.deepEqual(now.rows, is(full, vat));
      t.equal(now.left, left, 'not explained by a receipt');
      t.ok(now.ties, 'adds up to the balance');
      await closeAll();
    });

test('several goods receipts: from the first day to the last', async (t) => {
  const { g, items, bill } = await company('household');
  const b = await bill(null, ONE);
  for (const [quantity, date] of [
    [5, '2026-08-09'],
    [3, '2026-08-06'],
  ] as const)
    await g.post(PR, { party: 'NCC', date: day(date), backReference: b.name }, [
      { item: items[0], quantity, rate: 80000, location: g.location },
    ]);
  const { receipts } = await g.read('get_received_not_billed', {
    asOf: '2026-12-31',
  });
  t.deepEqual(
    receipts.map((x: Any) => [x.receipts.length, x.date, x.lastDate]),
    [[2, '2026-08-06', '2026-08-09']]
  );
  await closeAll();
});
