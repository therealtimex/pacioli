/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 337: the same goods on two lines of a receipt, some sent back to the
 * supplier before its bill, whose VAT isn't deducted. As long as nothing is
 * sold or used, nothing of it is a cost. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

interface Line {
  quantity: number;
  rate: number;
  /** In percent; none for a line without VAT. */
  vat?: 8 | 10;
}
const PAID: Line = { quantity: 5, rate: 100000, vat: 10 };
const RECEIPTS: [string, Line[]][] = [
  [
    'free goods',
    [
      { ...PAID, quantity: 10 },
      { quantity: 2, rate: 0 },
    ],
  ],
  ['a line without VAT', [PAID, { quantity: 5, rate: 100000 }]],
  ['10% and 8%', [PAID, { ...PAID, vat: 8 }]],
  ['two prices', [PAID, { ...PAID, rate: 120000 }]],
];

for (const method of METHODS)
  for (const [label, lines] of RECEIPTS)
    test(`${method}, ${label}: 2 sent back, then the bill: no cost of sales`, async (t) => {
      const g = (await goods(method, 'household')) as Any;
      const a = (await g.item()) as string;
      const r = (await g.receive(
        lines.map(({ quantity, rate }) => ({ item: a, quantity, rate })),
        '2026-12-01'
      )) as Doc;
      await g.sendBack(r, a, '2026-12-03', 2);
      const before = await g.balances('1561', '3389');
      await g.post(
        'PurchaseInvoice',
        {
          party: 'NCC',
          date: day('2026-12-05'),
          account: g.acc('331'),
          backReference: r.name,
        },
        lines.map(({ quantity, rate, vat }) => ({
          item: a,
          account: g.acc('3389'),
          rate,
          quantity,
          ...(vat ? { tax: `VAT-${vat}-IN` } : {}),
        }))
      );
      const now = await g.balances('632', '6422', '1561', '3389');
      t.deepEqual([now['632'] ?? 0, now['6422'] ?? 0], [0, 0], 'no cost');
      const billed = lines.reduce(
        (n, l) => n + (l.quantity * l.rate * (100 + (l.vat ?? 0))) / 100,
        0
      );
      t.equal(
        now['1561'] + now['3389'] - before['1561'] - before['3389'],
        billed,
        'the bill is in the stock, or waits for the debit note'
      );
    });

test('close', closeAll);
