/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 301: with its entries posted, a bill entered after its goods left in a
 * later year leaves the same books as one entered on its own day: each
 * year's costs, the stock on 31 December and at the end, and what the next
 * sale costs. Two companies with the same documents, one in the order of
 * their days, one with the bills last; by hand and at random.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { yearMovePlans } from 'models/inventory/yearMove';
import { postingYearMove } from 'models/inventory/yearMoveEntries';
import { Any, closeAll } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

type Method = typeof METHODS[number];
type Event =
  | { kind: 'receive'; id: string; date: string; units: number }
  | { kind: 'sell'; date: string; units: number }
  | { kind: 'issue'; date: string; units: number }
  | { kind: 'bill'; of: string; date: string; units: number; off: number }
  | { kind: 'note'; of: string; date: string; units: number };

/** Runs the documents in the order given; then the late bills' entries. */
async function company(method: Method, events: Event[], move = true) {
  const g = await goods(method, 'household');
  const a = await g.item();
  const receipts = new Map<string, Doc>();
  const sales: Doc[] = [];
  const bills = new Map<string, Invoice>();
  for (const e of events)
    if (e.kind === 'receive')
      receipts.set(
        e.id,
        await g.receive([{ item: a, quantity: e.units, rate: 100000 }], e.date)
      );
    else if (e.kind === 'sell') sales.push(await g.ship(a, e.date, e.units));
    else if (e.kind === 'issue') await g.issue(a, e.date, e.units);
    else if (e.kind === 'bill')
      bills.set(
        e.of,
        await g.billOf(receipts.get(e.of)!, e.date, {
          [a]: {
            quantity: e.units,
            ...(e.off ? { tax: null, itemDiscountPercent: e.off } : {}),
          },
        })
      );
    else await g.noteOf(bills.get(e.of)!, e.date, { [a]: e.units });
  let moved = 0;
  for (const plan of move ? await yearMovePlans(g.fyo) : []) {
    if (plan.left.length) throw new Error('nothing was moved or made here');
    const names = (
      await g.write('draft_late_bill_entries', { document: plan.document })
    ).drafts.map((d: Any) => d.name) as string[];
    await postingYearMove(g.fyo, names, async () => {
      for (const name of names)
        await (await g.fyo.doc.getDoc('JournalEntry', name)).submit();
    });
    moved++;
  }
  return { g, a, moved, sales, receipts };
}

/** Each year's change of the cost and stock accounts, and the stock's own. */
async function books(g: Goods, a: string) {
  const codes = new Map(
    ['1561', '632', '6422', '3389', '331'].map((c) => [g.acc(c), c])
  );
  const out: Record<string, number> = {};
  const add = (k: string, v: number) => {
    out[k] = Math.round(((out[k] ?? 0) + v) * 100) / 100;
  };
  for (const r of (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date', 'account', 'debit', 'credit'],
  })) as Any[]) {
    const code = codes.get(r.account);
    if (code)
      add(
        `${String(r.date).slice(0, 4)} ${code}`,
        Number(r.debit) - Number(r.credit)
      );
  }
  for (const r of (await g.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['date', 'value'],
    filters: { item: a },
  })) as Any[])
    add(`${String(r.date).slice(0, 4)} stock`, Number(r.value));
  return Object.fromEntries(
    Object.entries(out)
      .filter(([, v]) => v)
      .sort(([x], [y]) => (x < y ? -1 : 1))
  );
}

async function same(
  t: test.Test,
  method: Method,
  events: Event[],
  what: string,
  left: number,
  nextDay = '2028-06-30'
) {
  const isLate = (e: Event) =>
    e.kind === 'note' ||
    (e.kind === 'bill' && !events.some((x) => x.kind === 'note'));
  const late = [...events.filter((e) => !isLate(e)), ...events.filter(isLate)];
  const [inOrder, after] = [
    await company(method, events),
    await company(method, late),
  ];
  t.equal(inOrder.moved, 0, `${what}: in order, nothing to move`);
  t.deepEqual(
    await books(after.g, after.a),
    await books(inOrder.g, inOrder.a),
    `${what}: the same books, ${after.moved} moved`
  );
  // Unit by unit, not only in total: each next one costs the same.
  const next = async (x: typeof after) => {
    const out: number[] = [];
    for (let i = 0; i < left; i++) {
      const sale = await x.g.ship(x.a, nextDay, 1);
      out.push((await x.g.gl(sale))['632']);
    }
    return out;
  };
  t.deepEqual(await next(after), await next(inOrder), `${what}: the next ones`);
  return after.moved;
}

for (const m of METHODS)
  for (const off of [0, 10]) {
    const kind = off ? 'discount' : 'VAT';
    test(`#301 ${m}, ${kind}: goods that left in two later years`, async (t) => {
      const moved = await same(
        t,
        m,
        [
          { kind: 'receive', id: 'A', date: '2026-12-01', units: 10 },
          { kind: 'sell', date: '2026-12-05', units: 1 },
          { kind: 'bill', of: 'A', date: '2026-12-20', units: 10, off },
          { kind: 'sell', date: '2026-12-28', units: 1 },
          { kind: 'sell', date: '2027-01-03', units: 2 },
          { kind: 'issue', date: '2027-02-03', units: 1 },
          { kind: 'sell', date: '2028-01-04', units: 2 },
        ],
        'two years',
        3
      );
      t.equal(moved, 1, 'one set of three');
    });

    test(`#301 ${m}, ${kind}: a debit note entered after goods left in the next year`, async (t) => {
      // Issue 323: the 6 in stock keep their value, and 3389 has it. The 4
      // sold lose the bill's part, in the year they left: its entries move it.
      const each = off ? 90000 : 110000;
      const { g, a, moved, receipts } = await company(m, [
        { kind: 'receive', id: 'A', date: '2026-12-01', units: 10 },
        { kind: 'bill', of: 'A', date: '2026-12-10', units: 10, off },
        { kind: 'sell', date: '2027-01-03', units: 4 },
        { kind: 'note', of: 'A', date: '2026-12-30', units: 10 },
      ]);
      t.equal(moved, 1);
      const x = await books(g, a);
      t.equal(
        x['2026 1561'],
        400000 + 6 * each,
        '31 December: 4 at their price, 6 as they were'
      );
      t.equal(x['2026 3389'], -(400000 + 6 * each), 'and 3389 has the same');
      t.equal(x['2026 632'], undefined, "and no cost in the bill's year");
      t.equal(x['2027 632'], 400000);
      await g.ship(a, '2027-02-01', 6);
      t.equal((await books(g, a))['2027 632'], 400000 + 6 * each);
      // None went back: the supplier bills them again, and all is in the cost.
      await g.post(
        'PurchaseInvoice',
        {
          party: 'NCC',
          date: day('2027-02-02'),
          account: g.acc('331'),
          backReference: receipts.get('A')!.name,
        },
        [
          {
            item: a,
            account: g.acc('3389'),
            quantity: 10,
            rate: 100000,
            ...(off ? { itemDiscountPercent: off } : { tax: 'VAT-10-IN' }),
          },
        ]
      );
      const end = await books(g, a);
      t.equal(end['2027 632'], 10 * each, 'billed again: as if never noted');
      t.equal((end['2026 3389'] ?? 0) + (end['2027 3389'] ?? 0), 0);
    });
  }

for (const m of METHODS)
  for (const off of [0, 10])
    test(`#301 ${m}, ${
      off ? 'discount' : 'VAT'
    }: what comes back later`, async (t) => {
      const events: Event[] = [
        { kind: 'receive', id: 'A', date: '2026-12-01', units: 20 },
        { kind: 'sell', date: '2026-12-31', units: 2 },
        { kind: 'sell', date: '2027-01-03', units: 4 },
        { kind: 'sell', date: '2028-01-04', units: 3 },
        { kind: 'bill', of: 'A', date: '2026-12-30', units: 20, off },
      ];
      // The entries change no cost of a sale, so none of what comes back.
      const after = async (move: boolean) => {
        const { g, a, moved, sales, receipts } = await company(m, events, move);
        const out: unknown[] = [];
        for (const [i, date] of [
          [0, '2027-01-20'],
          [1, '2027-01-21'],
          [0, '2028-02-01'],
          [1, '2028-02-02'],
          [2, '2028-02-03'],
        ] as const) {
          const back = await g.post(
            'Shipment',
            { party: 'KH', date: day(date), returnAgainst: sales[i].name },
            [{ item: a, location: g.location, quantity: -1, rate: 150000 }]
          );
          out.push([i, date, await g.gl(back)]);
        }
        const sent = await g.sendBack(receipts.get('A')!, a, '2028-02-05', 2);
        out.push(await g.gl(sent));
        t.ok((await g.tie()).ties, 'the stock ties to its account');
        return { moved, out };
      };
      const [without, withThem] = [await after(false), await after(true)];
      t.deepEqual([without.moved, withThem.moved], [0, 1]);
      t.deepEqual(withThem.out, without.out);
    });

/** Numbers that are the same on every run. */
const random = (seed: number) => () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 2147483648;
};
for (const m of METHODS)
  test(`#301 ${m}: at random, the same books as in order`, async (t) => {
    let moved = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const r = random(seed * 7919);
      const int = (n: number) => Math.floor(r() * n);
      const dayFrom = (from: string, days: number) =>
        new Date(Date.parse(from) + int(days) * 86400000)
          .toISOString()
          .slice(0, 10);
      const off = int(2) * 10;
      const events: Event[] = [];
      // Each billed whole: which units a part is for depends on what had left.
      // An average mixes receipts, so it has one.
      const ids = m === 'FIFO' ? ['A', 'B'].slice(0, 1 + int(2)) : ['A'];
      for (const [i, id] of ids.entries()) {
        const units = 6 + int(8);
        events.push(
          { kind: 'receive', id, date: `2026-12-0${i + 1}`, units },
          {
            kind: 'bill',
            of: id,
            date: dayFrom('2026-12-08', 28),
            units,
            off,
          }
        );
      }
      let left = events.reduce(
        (a, e) => a + (e.kind === 'receive' ? e.units : 0),
        0
      );
      for (let i = 0; i < 6 && left > 1; i++) {
        const units = 1 + int(Math.min(4, left - 1));
        left -= units;
        events.push({
          kind: int(3) ? 'sell' : 'issue',
          date: dayFrom(int(2) ? '2026-12-08' : '2026-12-29', 28),
          units,
        });
      }
      // On one day: goods in, their bills, goods out.
      const rank = { receive: 0, bill: 1, note: 1, sell: 2, issue: 2 };
      events.sort(
        (a, b) =>
          (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
          rank[a.kind] - rank[b.kind]
      );
      moved += await same(t, m, events, `seed ${seed}`, left, '2027-06-30');
    }
    t.ok(moved > 5, `${moved} sets were drafted and posted`);
  });

test('close', closeAll);
