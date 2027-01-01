/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 346: a supplier bills one delivery in parts, and goods are sold, used,
 * moved, brought back and sent back to the supplier in between. After each
 * bill every place has what the rule says, the posted bill reads as its draft
 * did, and once all is billed each unit has its VAT once, wherever it is; the
 * list of goods in the wrong place names none. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { BillParts, SOLD } from 'models/inventory/billParts';
import {
  ReceiptDiscountPart,
  receiptDiscountParts,
} from 'models/inventory/receiptDiscount';
import { receiptEvents } from 'models/inventory/receiptEvents';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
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

/** Rows for goods that are gone, added up: a posted bill may have them apart. */
const told = (parts: ReceiptDiscountPart[]) => {
  const rows = new Map<string, number[]>();
  for (const p of parts.filter((x) => x.units)) {
    const key = JSON.stringify([p.index, p.left ? p.location : '', p.lot]);
    const amounts = [p.units, p.left].concat(
      [p.discount, p.inStock, p.sold, p.back].map((m) => m.float)
    );
    const was = rows.get(key);
    rows.set(key, was ? was.map((n, i) => n + amounts[i]) : amounts);
  }
  const issued = parts.flatMap((p) =>
    (p.issued ?? []).map((x) => [x.account, x.amount.float])
  );
  return [...[...rows].map((r) => JSON.stringify(r)), ...issued].sort();
};

/** What a bill puts on each unit: its VAT, or a discount off it. */
const KINDS = [
  { kind: 'household', what: 'VAT', up: 10000, line: {} },
  {
    kind: 'tt133',
    what: 'discount',
    up: -10000,
    line: { itemDiscountPercent: 10 },
  },
] as const;

const runs = methods.flatMap((method) => KINDS.map((k) => ({ method, ...k })));
for (const { method, kind, what, up, line } of runs)
  test(`${method}: billed in parts, each unit has its ${what} once`, async (t) => {
    const g = (await goods(method, kind)) as Any;
    let was: Record<string, number> = {};
    for (let k = first; k <= end; k++) {
      const r = random(k);
      const upTo = (n: number) => 1 + Math.floor(r() * n);
      const a = (await g.item()) as string;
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
      let toBill = 10;
      let sent = 0;
      const bill = async (day: string, n: number) => {
        toBill -= n;
        said.push(`bill ${n}`);
        const doc = g.fyo.doc.getNewDoc('PurchaseInvoice', {
          party: 'NCC',
          date: goodsDay(day),
          account: g.acc('331'),
          backReference: receipt.name,
        }) as Invoice;
        await doc.append('items', {
          item: a,
          account: g.acc('3389'),
          rate: 100000,
          tax: 'VAT-10-IN',
          quantity: n,
          ...line,
        });
        await doc.sync();
        const draft = told(await receiptDiscountParts(doc));
        await doc.submit();
        const read = told(await receiptDiscountParts(doc));
        if (JSON.stringify(draft) !== JSON.stringify(read))
          t.fail(`${k}: ${said.join(', ')}: ${draft} read as ${read}`);
        await check();
      };
      const check = async () => {
        const events = await receiptEvents(g.fyo, receipt.name!, [a]);
        const { parts } = BillParts.of(method, events!.get(`${a}\u0000`)!);
        const all = (is: (p: Any) => boolean) =>
          parts
            .places()
            .filter(is)
            .reduce((n, p) => n + p.units * 100000 + p.billed * up, 0);
        const now = await g.balances('632', '6422', '1561');
        const of = (n: string) => (now[n] ?? 0) - (was[n] ?? 0);
        const got = [
          all((p) => p.place === SOLD),
          all((p) => !p.inStock && p.place !== SOLD),
          all((p) => p.inStock),
          all((p) => p.inStock && p.place.includes('Kho 2')),
        ];
        const has = [
          of('632'),
          of('6422'),
          of('1561'),
          Number(await g.worth(a, 'Kho 2')),
        ];
        if (!got.every((n, i) => Math.abs(n - has[i]) <= 4))
          t.fail(`${k}: ${said.join(', ')}: rule ${got} ledger ${has}`);
        return parts.places();
      };
      const sold: { name: string; at: string; left: number }[] = [];
      const sell = async (day: string, n: number, at: string) => {
        const s = (await g.ship(a, day, n, at)) as Doc;
        sold.push({ name: s.name!, at, left: n });
      };
      let i = 0;
      const date = () => `2026-12-${String(3 + i).padStart(2, '0')}`;
      for (; i < 9; i++) {
        const day = date();
        const x = r();
        const n = upTo(3);
        if (toBill && r() < 0.35) {
          await bill(day, Math.min(toBill, 1 + upTo(5)));
          continue;
        }
        // Every second history has goods that no bill was for sent back.
        if (k % 2 === 0 && toBill && r() < 0.25) {
          const units = Math.min(n, toBill);
          try {
            await g.sendBack(receipt, a, day, units);
          } catch {
            continue; // Not so many there.
          }
          toBill -= units;
          sent += units;
          said.push(`send back ${units}`);
          await check();
          continue;
        }
        const from = sold.find((s) => s.left > 0);
        // Every third history has sales entered late, dated days before.
        if (k % 3 === 0 && i > 2 && r() < 0.3) {
          const past = `2026-12-${String(1 + i).padStart(2, '0')}`;
          try {
            await sell(past, n, g.location);
            said.push(`sell ${n} two days ago`);
          } catch {
            // Not so many there.
          }
          continue;
        }
        if (from && r() < 0.25) {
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
          const what = ['sell', 'use', 'move', 'sell there'];
          said.push(
            `${what[x < 0.4 ? 0 : x < 0.6 ? 1 : x < 0.8 ? 2 : 3]} ${n}`
          );
        } catch {
          // Not so many there.
        }
      }
      if (toBill) await bill(date(), toBill);
      const places = await check();
      const now = await g.balances('632', '6422', '1561', '3389');
      // A sale entered late leaves at its own day's cost, so what it lacks
      // stays where the goods were: one place has more, but never the total.
      const late = said.some((x) => x.includes('days ago'));
      const uneven = places.filter(
        (p) => !late && Math.abs(p.units - p.billed) > 1e-3
      );
      const all = places.reduce((n, p) => n + p.billed, 0);
      t.ok(
        !uneven.length &&
          Math.abs(all - (10 - sent)) < 1e-3 &&
          Math.abs((now['3389'] ?? 0) - (was['3389'] ?? 0)) < 1,
        `${k}: ${said.join(', ')}: every unit once, 3389 at 0`
      );
      const named = (await wrongAmounts(g.fyo)).filter((w) =>
        w.receipts.includes(receipt.name!)
      );
      if (!late && named.some((w) => !w.cant))
        t.fail(`${k}: ${said.join(', ')}: named ${JSON.stringify(named)}`);
      if (named.length)
        t.comment(`${k}: ${said.join(', ')}: ${named[0].cant ?? 'an amount'}`);
      // What is left sells at its one cost.
      for (const at of [g.location, 'Kho 2'] as string[]) {
        const left = places
          .filter((p) => p.inStock && p.place.includes(JSON.stringify(at)))
          .reduce((n, p) => n + p.units, 0);
        for (let j = 0; j < Math.round(left); j++) {
          const before = (await g.balances('632'))['632'] ?? 0;
          await g.ship(a, '2026-12-20', 1, at);
          const cost = ((await g.balances('632'))['632'] ?? 0) - before;
          if (!late && Math.abs(cost - 100000 - up) > 4)
            t.fail(`${k}: ${said.join(', ')}: one from ${at} costs ${cost}`);
        }
      }
      was = await g.balances('632', '6422', '1561', '3389');
    }
  });

test('close', closeAll);
