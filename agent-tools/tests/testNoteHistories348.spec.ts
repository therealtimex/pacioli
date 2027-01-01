/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 348: random histories of one delivery: billed in parts, debit notes,
 * goods sent back, used, sold and brought back, in any order. After each step
 * the ledger is what the rule for the units says; once all is billed each unit
 * has its VAT once. HISTORIES=1-40 and METHOD=FIFO run a part of them.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { BillParts, SOLD } from 'models/inventory/billParts';
import { noteBackParts } from 'models/inventory/receiptBilling';
import { receiptEvents } from 'models/inventory/receiptEvents';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day as goodsDay, goods, METHODS } from './vatGoods287';

const short = (w: Any) =>
  [
    ...w.cost.map((c: Any) => `${c.account.slice(0, 4)} ${c.amount.float}`),
    ...w.stock.map((c: Any) => `stock ${c.booked.float} not ${c.right.float}`),
    ...w.open.map((c: Any) => `open ${c.amount.float}`),
  ].join(' | ');

const [FROM, TO] = (process.env.HISTORIES ?? '1-5').split('-').map(Number);
const RUN = METHODS.filter((m) => (process.env.METHOD ?? m) === m);
const NAMES = ['632', '6422', '1561', '3389'];

for (const method of RUN)
  test(`${method}: histories ${FROM} to ${TO} with debit notes`, async (t) => {
    const g = (await goods(method, 'household')) as Any;
    let refused = 0;
    let notes = 0;
    const cant = new Map<string, number>();
    const named: string[] = [];
    for (let k = FROM; k <= TO; k++) {
      let seed = 7919 * k + (method === 'FIFO' ? 1 : 2);
      const r = () => {
        seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
        return seed / 2147483648;
      };
      const upTo = (n: number) => 1 + Math.floor(r() * n);
      const a = (await g.item()) as string;
      const was = await g.balances(...NAMES);
      const receipt = (await g.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-12-01'
      )) as Doc;
      const said: string[] = [];
      const bills: { doc: Doc; left: number }[] = [];
      let sent = 0;
      const billed = () => bills.reduce((n, b) => n + b.left, 0);
      const of = async (n: string) =>
        ((await g.balances(n))[n] ?? 0) - (was[n] ?? 0);
      const fail = (what: string) =>
        t.fail(`${method} ${k}: ${said.join(', ')}: ${what}`);
      const story = async () => {
        const all = await receiptEvents(g.fyo, receipt.name!, [a], {
          notes: true,
        });
        return BillParts.of(method, all.get(`${a}\u0000`)!).parts.places();
      };
      const list = async () =>
        (await wrongAmounts(g.fyo)).filter((w) =>
          w.receipts.includes(receipt.name!)
        );
      const check = async () => {
        const places = await story();
        const all = (is: (p: Any) => boolean) =>
          places
            .filter(is)
            .reduce((n, p) => n + p.units * 100000 + p.billed * 10000, 0);
        const rule = [
          all((p) => p.place === SOLD),
          all((p) => !p.inStock && p.place !== SOLD),
          all((p) => p.inStock),
        ];
        const has = [await of('632'), await of('6422'), await of('1561')];
        if (!rule.every((n, i) => Math.abs(n - has[i]) <= 6))
          fail(`rule ${rule}, ledger ${has}`);
        if (
          places.some(
            (p) => p.billed > p.units + 1e-3 || (!p.inStock && p.billed < -1e-3)
          )
        )
          fail(JSON.stringify(places));
      };
      const bill = async (day: string, n: number) => {
        said.push(`bill ${n}`);
        const doc = (await g.post(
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
              quantity: n,
            },
          ]
        )) as Doc;
        bills.push({ doc, left: n });
      };
      const sold: { name: string; left: number }[] = [];
      let i = 0;
      const date = () => `2026-12-${String(3 + i).padStart(2, '0')}`;
      const open = () => 10 - sent - billed();
      const tried = async (what: string, run: () => Promise<unknown>) => {
        try {
          await run();
          said.push(what);
          return true;
        } catch (e) {
          if (
            !/Insufficient|more than the|left to return|less than nothing/.test(
              `${e}`
            )
          )
            fail(`${what}: ${String(e).slice(0, 200)}`);
          refused++;
          return false;
        }
      };
      for (; i < 10; i++) {
        const day = date();
        const x = r();
        const n = upTo(3);
        const some = bills.filter((b) => b.left > 0);
        if (x < 0.25 && open() > 0) {
          const units = Math.min(open(), 1 + upTo(5));
          const why = await refusal(() => bill(day, units));
          // Some noted here and some gone, for fewer than all (issue 343).
          if (why) {
            said.pop();
            if (!/can't tell which ones this bill is for/.test(why)) fail(why);
            refused++;
          }
        } else if (x < 0.5 && some.length) {
          const b = some[Math.floor(r() * some.length)];
          const units = Math.min(b.left, upTo(4));
          const note = (await g.noteOf(b.doc, day, { [a]: units })) as Any;
          b.left -= units;
          notes++;
          said.push(`note ${units}`);
          const parts = await noteBackParts(note);
          if (!parts.length) fail('a note that posted nothing');
        } else if (x < 0.62) {
          if (
            n <= open() &&
            (await tried(`send back ${n}`, () =>
              g.sendBack(receipt, a, day, n)
            ))
          )
            sent += n;
        } else if (x < 0.72 && sold.some((s) => s.left > 0)) {
          const s = sold.find((y) => y.left > 0)!;
          const units = Math.min(n, s.left);
          s.left -= units;
          await g.post(
            'Shipment',
            { party: 'KH', date: goodsDay(day), returnAgainst: s.name },
            [{ item: a, location: g.location, quantity: -units, rate: 150000 }]
          );
          said.push(`brought back ${units}`);
        } else if (x < 0.85) await tried(`use ${n}`, () => g.issue(a, day, n));
        else
          await tried(`sell ${n}`, async () => {
            const s = (await g.ship(a, day, n)) as Doc;
            sold.push({ name: s.name!, left: n });
          });
        await check();
        const its = await list();
        if (!its.length) cant.set('right', (cant.get('right') ?? 0) + 1);
        for (const w of its)
          if (w.cant) cant.set(w.cant, (cant.get(w.cant) ?? 0) + 1);
          else named.push(`${k}: ${said.join(', ')}: ${short(w)}`);
      }
      if (open() > 0) await bill(date(), open());
      await check();
      const places = await story();
      const left = await of('3389');
      t.ok(
        places.every((p) => Math.abs(p.units - p.billed) < 1e-3) &&
          Math.abs(left) < 1,
        `${method} ${k}: ${said.join(', ')}: every unit once, 3389 at ${left}`
      );
    }
    t.comment(`${method}: ${notes} notes, ${refused} steps refused`);
    t.comment(`${method}: the list says ${JSON.stringify([...cant])}`);
    // Every unit was posted by the rule, so there is nothing to name.
    t.deepEqual(named, [], `${method}: the list names nothing`);
  });

async function refusal(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
}

test('close', closeAll);
