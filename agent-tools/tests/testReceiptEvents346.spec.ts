/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 346: what the books say of a receipt's units, against the ledger. One
 * bill for a part of a delivery posts right, so what is billed in each place,
 * at 10,000 VAT a unit, is what the account has beyond the units' price.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { BillParts, SOLD } from 'models/inventory/billParts';
import { receiptEvents } from 'models/inventory/receiptEvents';
import { Any, closeAll } from './vatCompany287';
import { day as goodsDay, goods, METHODS } from './vatGoods287';

const random = (from: number) => {
  let seed = from * 7919;
  return () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 2147483648;
  };
};

// More of them: METHOD=FIFO HISTORIES=13-60.
const [first, end] = (process.env.HISTORIES ?? '1-12').split('-').map(Number);
const methods = METHODS.filter((m) => m === (process.env.METHOD ?? m));

for (const method of methods)
  test(`${method}: what is billed in each place is what the ledger has`, async (t) => {
    const g = (await goods(method, 'household')) as Any;
    const before = { sold: 0, used: 0, stock: 0 };
    for (let k = first; k <= end; k++) {
      const r = random(k);
      const upTo = (n: number) => 1 + Math.floor(r() * n);
      const a = (await g.item()) as string;
      // Every other time in two places, some of it sent back from one.
      const rows =
        k % 2
          ? [[g.location, 10]]
          : [
              [g.location, 5],
              ['Kho 2', 5],
            ];
      const receipt = (await g.receive(
        rows.map(([location, quantity]) => ({
          item: a,
          location,
          quantity,
          rate: 100000,
        })),
        '2026-12-01'
      )) as Doc;
      const said: string[] = [];
      const billAt = Math.floor(r() * 5);
      const billed = 3 + upTo(7);
      const sold: { name: string; at: string; left: number }[] = [];
      const sell = async (day: string, n: number, at: string) => {
        const s = (await g.ship(a, day, n, at)) as Doc;
        sold.push({ name: s.name!, at, left: n });
      };
      for (let i = 0; i < 7; i++) {
        const day = `2026-12-${String(5 + i).padStart(2, '0')}`;
        if (i === billAt) {
          await g.post(
            'PurchaseInvoice',
            {
              party: 'NCC',
              date: goodsDay(day),
              account: g.acc('331'),
              backReference: receipt.name,
            },
            [
              {
                item: a,
                account: g.acc('3389'),
                rate: 100000,
                tax: 'VAT-10-IN',
                quantity: billed,
              },
            ]
          );
          said.push(`bill ${billed}`);
          continue;
        }
        const x = r();
        const n = upTo(3);
        const from = sold.find((s) => s.left > 0);
        if (from && r() < 0.3) {
          const units = Math.min(n, from.left);
          from.left -= units;
          await g.post(
            'Shipment',
            { party: 'KH', date: goodsDay(day), returnAgainst: from.name },
            [{ item: a, location: from.at, quantity: -units, rate: 150000 }]
          );
          said.push(`brought back ${units}`);
          continue;
        }
        try {
          if (x < 0.4) await sell(day, n, g.location);
          else if (x < 0.6) await g.issue(a, day, n);
          else if (x < 0.8) await g.move(a, day, n);
          else await sell(day, n, 'Kho 2');
          said.push(
            `${
              x < 0.4
                ? 'sell'
                : x < 0.6
                ? 'use'
                : x < 0.8
                ? 'move'
                : 'sell there'
            } ${n}`
          );
        } catch {
          said.push('refused');
        }
      }
      const events = await receiptEvents(g.fyo, receipt.name!, [a]);
      const { parts } = BillParts.of(method, events!.get(`${a}\u0000`)!);
      const all = (is: (p: Any) => boolean) =>
        parts
          .places()
          .filter(is)
          .reduce((n, p) => n + p.units * 100000 + p.billed * 10000, 0);
      const now = await g.balances('632', '6422', '1561');
      const got = {
        sold: all((p) => p.place === SOLD),
        used: all((p) => !p.inStock && p.place !== SOLD),
        stock: all((p) => p.inStock),
        shop: all((p) => p.inStock && p.place.includes('Kho 2')),
      };
      const want = {
        sold: (now['632'] ?? 0) - before.sold,
        used: (now['6422'] ?? 0) - before.used,
        stock: (now['1561'] ?? 0) - before.stock,
        shop: Number(await g.worth(a, 'Kho 2')),
      };
      Object.assign(before, {
        sold: now['632'] ?? 0,
        used: now['6422'] ?? 0,
        stock: now['1561'] ?? 0,
      });
      const near = (x: number, y: number) => Math.abs(x - y) <= 3;
      t.ok(
        near(got.sold, want.sold) &&
          near(got.used, want.used) &&
          near(got.stock, want.stock) &&
          near(got.shop, want.shop),
        `${k}: ${said.join(', ')}: ${JSON.stringify(got)} ${JSON.stringify(
          want
        )}`
      );
    }
  });

test('close', closeAll);
