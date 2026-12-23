/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issues 301, 312: the list of a receipt's units that left the stock names
 * the document that took each, the lot they were in and where they went. Read
 * only: what a bill posts for them stays as it was (testVatInCost*287).
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { unitsGone } from 'models/inventory/receiptUnits';
import { closeAll } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const listOf = async (g: Goods, receipt: string, item: string) =>
  (
    (await unitsGone(g.fyo, receipt, [item])).out.get(`${item}\u0000`) ?? []
  ).map((x) => [
    x.date,
    `${x.referenceType}:${x.referenceName}`,
    x.lot,
    x.location,
    x.units,
    typeof x.went === 'string' ? x.went : x.went.account,
  ]);

for (const m of METHODS)
  test(`#301 ${m}: each unit gone names its document, its lot and where it went`, async (t) => {
    const g = await goods(m);
    const a = await g.item();
    const made = await g.item();
    const first = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-08-01'
    );
    const second = await g.receive(
      [{ item: a, quantity: 5, rate: 100000 }],
      '2026-08-02'
    );
    const s1 = await g.ship(a, '2026-08-03', 3);
    const moved = await g.move(a, '2026-08-04', 4);
    const s2 = await g.ship(a, '2026-08-05', 2, 'Kho 2');
    const used = await g.issue(a, '2026-08-06', 1);
    const make = await g.post(
      'StockMovement',
      { movementType: 'Manufacture', date: day('2026-08-07') },
      [
        { item: a, fromLocation: g.location, quantity: 1, rate: 100000 },
        { item: made, toLocation: g.location, quantity: 1, rate: 100000 },
      ]
    );
    // One left of the first receipt, then one of the second.
    const s3 = await g.ship(a, '2026-08-08', 2);
    const lot = `PurchaseReceipt:${first.name!}`;
    const there = `StockMovement:${moved.name!}`;
    const of = (d: { schemaName: string; name?: string }) =>
      `${d.schemaName}:${d.name!}`;
    const all = [
      ['2026-08-03', of(s1), lot, g.location, 3, 'sold'],
      ['2026-08-05', of(s2), there, 'Kho 2', 2, 'sold'],
      ['2026-08-06', of(used), lot, g.location, 1, g.acc('6422')],
      ['2026-08-07', of(make), lot, g.location, 1, 'made'],
      ['2026-08-08', of(s3), lot, g.location, 1, 'sold'],
    ];
    t.deepEqual(await listOf(g, first.name!, a), all, 'the first receipt');
    t.deepEqual(
      await listOf(g, second.name!, a),
      [
        [
          '2026-08-08',
          of(s3),
          `PurchaseReceipt:${second.name!}`,
          g.location,
          1,
          'sold',
        ],
      ],
      'one sale takes of two receipts: each has its own'
    );

    // A customer's return puts units back into the lot they left.
    await g.post(
      'Shipment',
      { party: 'KH', date: day('2026-08-09'), returnAgainst: s1.name },
      [{ item: a, location: g.location, quantity: -1, rate: 150000 }]
    );
    const now = await listOf(g, first.name!, a);
    t.equal(
      now.reduce((n, x) => n + Number(x[4]), 0),
      7,
      'one fewer is gone'
    );
    t.deepEqual(
      now.map((x) => x[1]),
      all.map((x) => x[1]),
      'by the same documents'
    );
  });

test('close', closeAll);
