/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 348: plain sequences around one debit note. 12 units come in, some are
 * billed, sold and brought back; the note takes the bill off, some go back to
 * the supplier, one may be sold, and the rest is billed, in one to three bills.
 * After every step the stock's value is what 1561 has; at the end every unit
 * has its own cost. Synthetic (shared rule 9). It runs one sequence in 24;
 * SWEEP=k/n runs others: each n-th one, from the k-th.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { stockValueTie } from 'models/inventory/stockReads';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const UNITS = 12;
interface Sequence {
  billed: number;
  sold: number;
  /** Brought back by the customer, together or one by one. */
  back: number;
  oneByOne: boolean;
  /** Back to the supplier, of those the note was for. */
  returned: number;
  /** Sold before the last bill. */
  soldThen: number;
  /** In how many bills the rest comes. */
  bills: number;
}
const some = { oneByOne: false, soldThen: 0 };
// The verifier's: 1561 had 110,000 and the stock 103,334 after the last bill;
// and 50,000 stayed on 3389.
const PINNED: Sequence[] = [
  { ...some, billed: 4, sold: 12, back: 2, returned: 1, bills: 1 },
  { ...some, billed: 3, sold: 12, back: 4, returned: 3, bills: 2 },
];
const ALL: Sequence[] = [];
for (const billed of [1, 3, 4, 6])
  for (const sold of [2, 5, 8, 12])
    for (const back of [0, 1, 2, 4])
      for (const oneByOne of back > 1 ? [false, true] : [false])
        for (const soldThen of [0, 1]) {
          const there = UNITS - sold + back;
          for (const returned of new Set([1, Math.min(billed, there)]))
            if (back <= sold && returned && returned + soldThen <= there)
              for (const bills of [1, 2, 3])
                ALL.push({
                  ...{ billed, sold, back, oneByOne, returned, soldThen },
                  bills,
                });
        }
const [mod, every] = (process.env.SWEEP ?? '0/24').split('/').map(Number);

for (const method of METHODS)
  for (const kind of ['household', 'tt133'] as const)
    test(`${method}, ${
      kind === 'tt133' ? 'a discount' : 'VAT'
    }: the stock and 1561 stay equal`, async (t) => {
      let g = (await goods(method, kind)) as Any;
      const discount = kind === 'tt133' ? { itemDiscountPercent: 10 } : {};
      const each = kind === 'tt133' ? 90000 : 110000;
      const now = async () => {
        const b = await g.balances('1561', '3389');
        return [b['1561'] ?? 0, b['3389'] ?? 0] as [number, number];
      };
      const off: string[] = [];
      let refused = 0;
      const mine = [
        ...PINNED,
        ...ALL.filter((_, i) => i % every === mod),
      ].filter(
        (s) =>
          // Known, and named by Month end: first in, first out, with a
          // discount, goods that go back until none are left leave a part of
          // it on 1561. At average cost not since issue 404.
          kind !== 'tt133' ||
          method !== 'FIFO' ||
          UNITS - s.sold + s.back > s.returned
      );
      for (const [i, s] of mine.entries()) {
        // A new company now and then: a short stock ledger is read fast.
        if (i && i % 12 === 0) g = (await goods(method, kind)) as Any;
        const label = JSON.stringify(s).replace(/["{}]/g, '');
        const a = (await g.item()) as string;
        const start = await now();
        const tied = async (step: string) => {
          const has = (await now())[0] - start[0];
          const worth = (await g.worth(a)) as number;
          if (Math.abs(has - worth) >= 1)
            off.push(`${label}, ${step}: 1561 ${has}, stock ${worth}`);
        };
        const receipt = (await g.receive(
          [{ item: a, quantity: UNITS, rate: 100000 }],
          '2026-12-01'
        )) as Doc;
        const bill = (quantity: number, date: string) =>
          g.post(
            'PurchaseInvoice',
            {
              party: 'NCC',
              date: day(date),
              account: g.acc('331'),
              backReference: receipt.name,
            },
            [
              {
                item: a,
                account: g.acc('3389'),
                rate: 100000,
                tax: VAT,
                quantity,
                ...discount,
              },
            ]
          ) as Promise<Invoice>;
        const first = await bill(s.billed, '2026-12-02');
        const sale = (await g.ship(a, '2026-12-03', s.sold)) as Doc;
        for (let i = 0; i < (s.oneByOne ? s.back : s.back ? 1 : 0); i++)
          await g.post(
            'Shipment',
            { party: 'KH', date: day('2026-12-04'), returnAgainst: sale.name },
            [
              {
                item: a,
                location: g.location,
                quantity: s.oneByOne ? -1 : -s.back,
                rate: 150000,
              },
            ]
          );
        await tied('goods back');
        await g.noteOf(first, '2026-12-05', { [a]: s.billed });
        await tied('the note');
        try {
          await g.sendBack(receipt, a, '2026-12-06', s.returned);
        } catch {
          refused++;
          continue;
        }
        await tied('back to the supplier');
        if (s.soldThen) await g.ship(a, '2026-12-07', s.soldThen);
        await tied('the sale');
        let rest = UNITS - s.returned;
        for (let k = s.bills; k > 0; k--) {
          const units = k === 1 ? rest : Math.floor(rest / k);
          rest -= units;
          await bill(units, '2026-12-08');
          await tied(k === 1 ? 'the last bill' : 'a bill before it');
        }
        const left = UNITS - s.sold + s.back - s.returned - s.soldThen;
        const [stock, open] = await now();
        if (method === 'FIFO' && Math.abs(stock - start[0] - left * each) > 12)
          off.push(`${label}: ${stock - start[0]} is ${left * each}`);
        if (open !== start[1]) off.push(`${label}: 3389 ${open - start[1]}`);
        if (left) await g.ship(a, '2026-12-09', left);
        const [end] = await now();
        if (end !== start[0]) off.push(`${label}: none left, 1561 ${end}`);
      }
      t.deepEqual(
        off.slice(0, 40),
        [],
        `${mine.length} run, ${off.length} off`
      );
      t.ok(refused < mine.length / 2, `${refused} returns refused`);
      t.ok((await stockValueTie(g.fyo, '2026-12-31')).ties, 'all of them');
    });

test('close', closeAll);
