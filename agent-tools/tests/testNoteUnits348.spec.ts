/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 348: a debit note takes a bill's VAT or discount off units that are
 * gone only where they have one, and no other note took it. 10 units at
 * 100,000, 10% VAT that isn't deducted. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { NoteFrom } from 'models/inventory/noteUnits';
import { noteBackParts } from 'models/inventory/receiptBilling';
import { unitsGone } from 'models/inventory/receiptUnits';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day as goodsDay, goods, METHODS } from './vatGoods287';

type Method = typeof METHODS[number];
type Kind = 'household' | 'tt133';
const NAMES = ['632', '6422', '1561', '3389'];

const start = async (method: Method, kind: Kind = 'household') => {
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
  const note = (b: Doc, n: number, date = '2026-12-05') =>
    g.noteOf(b, date, { [a]: n }) as Promise<Doc>;
  const now = async () => {
    const b = await g.balances(...NAMES);
    return NAMES.map((n) => b[n] ?? 0);
  };
  const costs = async () => (await now()).slice(0, 2);
  return { g, a, r, bill, note, now, costs };
};
type Start = Awaited<ReturnType<typeof start>>;

/** Three ways to post notes for 6 units. */
const SIX = [[6], [3, 3], [2, 2, 2], [1, 5]];

for (const method of METHODS) {
  test(`${method}: 2 used, 8 sold: several notes post what one does`, async (t) => {
    for (const notes of SIX) {
      const x = await start(method);
      const b = await x.bill(10, '2026-12-02');
      await x.g.issue(x.a, '2026-12-03', 2);
      await x.g.ship(x.a, '2026-12-03', 8);
      for (const n of notes) await x.note(b, n);
      t.deepEqual(await x.now(), [840000, 200000, 0, -600000], `${notes}`);
      await x.note(b, 4, '2026-12-06');
      t.deepEqual(await x.costs(), [800000, 200000], 'then the others');
    }
  });

  test(`${method}: the used units had none of the bill's VAT`, async (t) => {
    for (const notes of [[5], [2, 3]]) {
      const x = await start(method);
      await x.g.issue(x.a, '2026-12-02', 2);
      await x.g.ship(x.a, '2026-12-02', 3);
      const b = await x.bill(5, '2026-12-03');
      await x.g.ship(x.a, '2026-12-04', 5);
      t.deepEqual(await x.costs(), [850000, 200000]);
      for (const n of notes) await x.note(b, n);
      t.deepEqual(await x.costs(), [800000, 200000], `${notes}`);
    }
    // 6 of 10 billed: at average cost the used ones have 12,000 of it.
    for (const notes of SIX) {
      const x = await start(method);
      const b = await x.bill(6, '2026-12-02');
      await x.g.issue(x.a, '2026-12-03', 2);
      await x.g.ship(x.a, '2026-12-03', 8);
      const used = method === 'FIFO' ? 200000 : 212000;
      t.deepEqual(await x.costs(), [1060000 - used, used]);
      for (const n of notes) await x.note(b, n);
      t.deepEqual(await x.costs(), [800000, 200000], `6 billed: ${notes}`);
    }
  });

  test(`${method}: a discount, where VAT is deducted`, async (t) => {
    for (const notes of SIX) {
      const x = await start(method, 'tt133');
      const b = await x.bill(10, '2026-12-02', { itemDiscountPercent: 10 });
      await x.g.issue(x.a, '2026-12-03', 2);
      await x.g.ship(x.a, '2026-12-03', 8);
      t.deepEqual(await x.costs(), [720000, 180000]);
      for (const n of notes) await x.note(b, n);
      t.deepEqual(await x.costs(), [760000, 200000], `${notes}`);
    }
  });

  test(`${method}: a customer brings goods back between two notes`, async (t) => {
    const run = async (notes: [number, number]) => {
      const x = await start(method);
      const b = await x.bill(10, '2026-12-02');
      await x.g.issue(x.a, '2026-12-03', 2);
      const s = (await x.g.ship(x.a, '2026-12-03', 8)) as Doc;
      await x.note(b, notes[0]);
      const was = await x.now();
      await x.g.post(
        'Shipment',
        { party: 'KH', date: goodsDay('2026-12-06'), returnAgainst: s.name },
        [{ item: x.a, location: x.g.location, quantity: -2, rate: 150000 }]
      );
      const then = await x.now();
      if (notes[1]) await x.note(b, notes[1], '2026-12-07');
      return { was, then, now: await x.now() };
    };
    const { was, then, now } = await run([4, 4]);
    // The 2 used units and 2 of the sold ones.
    t.deepEqual(was.slice(0, 2), [860000, 200000]);
    t.equal(then[0] + then[2], was[0], 'what came back is in stock');
    t.equal(now[1], 200000, 'nothing more off the used ones');
    t.equal(
      now.slice(0, 3).reduce((a, n) => a + n, 0) + now[3],
      then.slice(0, 3).reduce((a, n) => a + n, 0) + then[3] - 440000,
      'and the note is all in the books'
    );
    t.comment(`${method}: ${then.join(' / ')} -> ${now.join(' / ')}`);
  });

  test(`${method}: billed again, and noted again`, async (t) => {
    const x = await start(method);
    const b = await x.bill(10, '2026-12-02');
    await x.g.issue(x.a, '2026-12-03', 2);
    await x.g.ship(x.a, '2026-12-03', 8);
    await x.note(b, 3);
    const again = await x.bill(3, '2026-12-08');
    t.deepEqual(await x.now(), [880000, 220000, 0, 0], 'all billed');
    await x.note(again, 3, '2026-12-09');
    t.deepEqual(await x.costs(), [870000, 200000], 'the used ones again');
    await x.note(b, 3, '2026-12-10');
    t.deepEqual(await x.costs(), [840000, 200000]);
  });

  test(`${method}: noted in stock, then sold: their VAT went with them`, async (t) => {
    const x = await start(method);
    const b = await x.bill(10, '2026-12-02');
    await x.note(b, 3, '2026-12-03');
    await x.g.ship(x.a, '2026-12-04', 10);
    t.deepEqual(await x.now(), [1100000, 0, 0, -330000]);
    const y = await start(method);
    const c = await y.bill(10, '2026-12-02');
    await y.note(c, 3, '2026-12-03');
    await y.g.ship(y.a, '2026-12-04', 10);
    await x.bill(3, '2026-12-08');
    t.deepEqual(await x.now(), [1100000, 0, 0, 0], 'billed again');
    // A second note for others, then a bill: it is for those.
    await y.note(c, 3, '2026-12-05');
    t.deepEqual(await y.now(), [1070000, 0, 0, -630000]);
    await y.bill(3, '2026-12-08');
    t.deepEqual(await y.now(), [1100000, 0, 0, -330000]);
  });

  test(`${method}: the first of two notes is cancelled`, async (t) => {
    const x = await start(method);
    const b = await x.bill(10, '2026-12-02');
    await x.g.issue(x.a, '2026-12-03', 2);
    await x.g.ship(x.a, '2026-12-03', 8);
    const first = await x.note(b, 3);
    const second = await x.note(b, 3);
    const read = async (n: Doc) =>
      (await noteBackParts(n as Any)).map((p) => [
        p.toSales.neg().float,
        (p.issued ?? []).map((i) => i.amount.neg().float),
      ]);
    t.deepEqual(await read(first), [[30000, [20000]]], 'read as it posted');
    t.deepEqual(await read(second), [[30000, []]]);
    await first.cancel();
    t.deepEqual(
      await x.costs(),
      [850000, 220000],
      'the second keeps its units'
    );
    await x.note(b, 3, '2026-12-08');
    t.deepEqual(
      await x.costs(),
      [840000, 200000],
      'and a new one completes it'
    );
  });
}

test('when the books can’t tell: as before, less what other notes took', async (t) => {
  for (const method of METHODS) {
    const x = await start(method);
    const b = await x.bill(10, '2026-12-02');
    await x.g.issue(x.a, '2026-12-03', 2);
    await x.g.ship(x.a, '2026-12-03', 8);
    const ask = async () => {
      const gone = await unitsGone(x.g.fyo, x.r.name!, [x.a]);
      const draft = (await (b as Any).getReturnDoc()) as Any;
      const from = new NoteFrom(draft, x.r.name!, gone, [x.a]) as Any;
      from.read = () => Promise.resolve(null);
      const of = (await from.of(`${x.a}\u0000`, 3)) as typeof gone;
      return { gone, of };
    };
    const first = await ask();
    t.equal(first.of, first.gone, `${method}: one note`);
    await x.note(b, 1);
    const second = await ask();
    const used = second.of.issued.get(`${x.a}\u0000`)!;
    t.deepEqual(
      used.map((u) => u.units),
      [1],
      `${method}: one of the two is taken`
    );
  }
});

test('goods used in two departments: each has its own', async (t) => {
  const x: Start = await start(METHODS[0]);
  const { g, a } = x;
  for (const name of ['CC 1', 'CC 2'])
    await g.fyo.doc.getNewDoc('CostCenter', { name }).sync();
  const b = await x.bill(10, '2026-12-02');
  for (const costCenter of ['CC 1', 'CC 2'])
    await g.post(
      'StockMovement',
      { movementType: 'MaterialIssue', date: goodsDay('2026-12-03') },
      [
        {
          item: a,
          fromLocation: g.location,
          quantity: 2,
          rate: 100000,
          account: g.acc('6422'),
          costCenter,
        },
      ]
    );
  await g.ship(a, '2026-12-03', 6);
  const by = async () => {
    const out: Record<string, number> = {};
    for (const e of (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['costCenter', 'debit', 'credit'],
      filters: { account: g.acc('6422'), reverted: false },
    })) as Any[])
      out[e.costCenter ?? ''] =
        (out[e.costCenter ?? ''] ?? 0) + Number(e.debit) - Number(e.credit);
    return out;
  };
  await x.note(b, 3);
  t.deepEqual(await by(), { 'CC 1': 200000, 'CC 2': 210000 });
  await x.note(b, 3);
  t.deepEqual(await by(), { 'CC 1': 200000, 'CC 2': 200000 });
  t.deepEqual(await x.costs(), [640000, 400000]);
});

for (const method of METHODS)
  test(`${method}: a note that took more off goods sold than a bill put there`, async (t) => {
    const x = await start(method);
    const b = await x.bill(10, '2026-12-02');
    await x.g.issue(x.a, '2026-12-03', 8);
    await x.g.ship(x.a, '2026-12-03', 2);
    // Made by hand: two notes for 2, both wholly on the 2 that were sold.
    const today = NoteFrom.prototype.of;
    NoteFrom.prototype.of = function (this: Any) {
      return Promise.resolve({ ...this.gone, issued: new Map() });
    };
    try {
      await x.note(b, 2);
      await x.note(b, 2);
    } finally {
      NoteFrom.prototype.of = today;
    }
    t.deepEqual(await x.costs(), [180000, 880000], 'less than their price');
    t.deepEqual(
      (await wrongAmounts(x.g.fyo)).map((w) => w.cant),
      ['returned'],
      'the list says that it cannot tell'
    );
    // What the used goods have can't be told either: as before issue 348,
    // less what other notes took off them, which is nothing.
    await x.note(b, 3, '2026-12-06');
    t.deepEqual(await x.costs(), [180000, 850000], 'the used ones first');
  });

test('close', closeAll);
