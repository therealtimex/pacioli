/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 346: goods sold and goods used, then one bill for a part of the
 * delivery. Its VAT goes to the account of the goods used first, so a
 * customer's return of the goods sold doesn't take it. Synthetic (shared
 * rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { gonePartsOf } from 'models/inventory/goneGoods';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

for (const method of METHODS)
  for (const first of ['sold', 'used'])
    test(`${method}: 3 sold, 3 used (${first} first), 5 billed, the 3 come back`, async (t) => {
      const g = (await goods(method, 'household')) as Any;
      const a = (await g.item()) as string;
      const lines = [{ item: a, quantity: 10, rate: 100000 }];
      const receipt = (await g.receive(lines, '2026-12-01')) as Doc;
      if (first === 'used') await g.issue(a, '2026-12-05', 3);
      const sale = (await g.ship(a, '2026-12-05', 3)) as Doc;
      if (first === 'sold') await g.issue(a, '2026-12-05', 3);
      await g.billOf(receipt, '2026-12-07', { [a]: { quantity: 5 } });
      t.deepEqual(
        await g.balances('632', '6422', '1561'),
        { 632: 300000, 6422: 310000, 1561: 440000 },
        'four of the five are on the stock, one on the goods used'
      );
      await g.post(
        'Shipment',
        { party: 'KH', date: day('2026-12-08'), returnAgainst: sale.name },
        [{ item: a, location: g.location, quantity: -3, rate: 150000 }]
      );
      const after = await g.balances('632', '6422', '1561');
      t.equal(after['632'] ?? 0, 0, 'nothing is sold: no cost of goods sold');
      t.equal(after['6422'], 310000, 'the goods used keep their part');
      t.equal(after['1561'], 740000, 'and the rest is in stock');
      await g.ties(t, 'in the end');
    });

for (const method of METHODS)
  test(`${method}: two bills in parts, then the sold goods come back`, async (t) => {
    const g = (await goods(method, 'household')) as Any;
    const a = (await g.item()) as string;
    const receipt = (await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    )) as Doc;
    const sale = (await g.ship(a, '2026-12-05', 3)) as Doc;
    await g.issue(a, '2026-12-05', 3);
    await g.billOf(receipt, '2026-12-07', { [a]: { quantity: 5 } });
    // As the core, or an older file, has a second bill.
    await g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day('2026-12-08'),
        account: g.acc('331'),
        backReference: receipt.name,
      },
      [
        {
          item: a,
          account: g.acc('3389'),
          rate: 100000,
          tax: VAT,
          quantity: 5,
        },
      ]
    );
    const before = await g.balances('632', '6422');
    await g.post(
      'Shipment',
      { party: 'KH', date: day('2026-12-09'), returnAgainst: sale.name },
      [{ item: a, location: g.location, quantity: -3, rate: 150000 }]
    );
    const after = await g.balances('632', '6422');
    t.equal(
      after['632'] ?? 0,
      0,
      `what the bills put on the sale comes back, all of it: ${JSON.stringify(
        before
      )}`
    );
    t.equal(after['6422'], before['6422'], 'the goods used keep their part');
    await g.ties(t, 'in the end');
  });

test('goods used on two accounts, one of them twice: by account, as posted', async (t) => {
  const g = (await goods('FIFO', 'household')) as Any;
  const a = (await g.item()) as string;
  const receipt = (await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  )) as Doc;
  const use = async (account: string, date: string) =>
    (
      (await g.post(
        'StockMovement',
        { movementType: 'MaterialIssue', date: day(date) },
        [
          {
            item: a,
            fromLocation: g.location,
            quantity: 3,
            rate: 100000,
            account: g.acc(account),
          },
        ]
      )) as Doc
    ).name!;
  const uses = [
    await use('6422', '2026-12-02'),
    await use('6421', '2026-12-03'),
    await use('6422', '2026-12-04'),
  ];
  const bill = (await g.billOf(receipt, '2026-12-07', {
    [a]: { quantity: 6 },
  })) as Doc;
  t.deepEqual(
    await g.gl(bill),
    { 331: -660000, 1561: 10000, 3389: 600000, 6422: 50000 },
    'one unit in stock, and five on the first account'
  );
  const parts = await gonePartsOf(g.fyo, receipt.name!);
  t.deepEqual(
    parts.map((p) => [
      uses.indexOf(p.out.referenceName),
      p.units,
      p.amount.float,
    ]),
    [
      [0, 3, 30000],
      [2, 2, 20000],
    ],
    'read on the units issued to that account'
  );
  t.end();
});

test('close', closeAll);
