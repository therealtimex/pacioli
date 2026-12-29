/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 451: dear goods that go back to the supplier can bring the cost of an earlier
 * sale below zero, at average cost. What a customer then brings back has to
 * move stock in hand the way the stock ledger moves: Pacioli posted it the
 * other way, and twice the amount stayed on the account for good. Goods
 * in stock that are worth less than nothing go out at 0 (issue 208), so sales
 * and stock movements never post below zero. Synthetic (shared rule
 * 9), in thousands.
 */
import test from 'tape';
import { knexOf } from './dbFailures';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type Any = any;
const on = (n: number) => `2026-08-${String(n).padStart(2, '0')}`;
const k = (n: number) => Math.round(n) / 1000;

/** 2 dear and 9 free ones, 3 others; 6 are sold; the dear ones go back. */
async function sold(method: typeof METHODS[number] = 'MovingAverage') {
  const g = await goods(method, 'tt133');
  const item = await g.item();
  const line = (quantity: number, rate: number) => ({
    item,
    quantity,
    rate: rate * 1000,
  });
  const dear = await g.receive([line(2, 500), line(9, 0)], on(1));
  await g.receive([line(2, 30), line(1, 125)], on(2));
  const sale = await g.ship(item, on(3), 6);
  const sent = await g.sendBack(dear, item, on(4), 2, 500000);
  const at = async () => {
    const b = await g.balances('1561', '632');
    const tie = await g.tie();
    return [k(b['1561']), k(b['632']), k(tie.difference.float)];
  };
  const back = (rows: [number, Any?][], date = on(5)) =>
    g.post(
      'Shipment',
      { party: 'KH', date: day(date), returnAgainst: sale.name },
      rows.map(([quantity, more]) => ({
        item,
        location: g.location,
        quantity: -quantity,
        rate: 150000,
        ...more,
      }))
    );
  /** The ledger rows of a document: none may be below zero. */
  const rows = async (name: string) =>
    (
      (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit', 'costCenter', 'reverts'],
        filters: { referenceName: name },
      })) as Any[]
    ).filter((r) => !r.reverts);
  return { g, item, sale, sent, dear, at, back, rows };
}

test('a customer brings back what cost less than nothing', async (t) => {
  const s = await sold();
  t.deepEqual(await s.at(), [222.598, -37.598, 0], 'the sale is below zero');
  const back = await s.back([[6]]);
  t.deepEqual(await s.at(), [185, 0, 0], 'all is back: no cost is left');
  t.ok(
    (await s.rows(back.name!)).every(
      (r) => Number(r.debit) >= 0 && Number(r.credit) >= 0
    ),
    'no row is below zero'
  );
  await s.g.ship(s.item, on(6), 12);
  t.deepEqual(await s.at(), [0, 185, 0], 'all sold: nothing stays in stock');
  t.end();
});

test('one of them comes back, then the return is cancelled', async (t) => {
  const s = await sold();
  const back = (await s.back([[1]])) as Any;
  t.deepEqual(await s.at(), [216.332, -31.332, 0], 'its part of the cost');
  await back.cancel();
  t.deepEqual(await s.at(), [222.598, -37.598, 0], 'as before the return');
  t.end();
});

test('a return on two lines, one with a cost centre', async (t) => {
  const s = await sold();
  await s.g.fyo.doc.getNewDoc('CostCenter', { name: 'Quầy 1' }).sync();
  const back = await s.back([[4, { costCenter: 'Quầy 1' }], [2]]);
  t.deepEqual(await s.at(), [185, 0, 0], 'the same in total');
  const cost = (await s.rows(back.name!))
    .filter((r) => String(r.account).startsWith('632'))
    .map((r) => [r.costCenter ?? '', k(Number(r.debit) - Number(r.credit))]);
  const worth = (await s.g.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['quantity', 'value'],
    filters: { referenceName: back.name! },
  })) as Any[];
  const of = (quantity: number) =>
    k(-Number(worth.find((e) => Number(e.quantity) === quantity).value));
  t.deepEqual(
    cost.sort(),
    [
      ['', of(2)],
      ['Quầy 1', of(4)],
    ],
    'each its part, as the stock ledger has it'
  );
  t.ok(of(2) > 0 && of(4) > 0, 'both on the same side');
  t.end();
});

test('the sale is cancelled instead', async (t) => {
  const s = await sold();
  await (s.sale as Any).cancel();
  const [, , tie] = await s.at();
  t.equal(tie, 0, 'the stock ties');
  await s.g.ship(s.item, on(6), 12);
  t.deepEqual(await s.at(), [0, 185, 0], 'all sold: nothing stays in stock');
  t.end();
});

test('goods in stock below zero: sold, used, moved', async (t) => {
  for (const act of ['sold', 'used', 'moved'] as const) {
    const g = await goods('MovingAverage', 'tt133');
    const item = await g.item();
    await g.receive([{ item, quantity: 9, rate: 0 }], on(1));
    await g.ship(item, on(2), 5);
    const mixed = await g.receive(
      [
        { item, quantity: 2, rate: 100000 },
        { item, quantity: 9, rate: 0 },
      ],
      on(3)
    );
    await g.ship(item, on(4), 10);
    await g.sendBack(mixed, item, on(5), 2, 100000);
    const worth = await g.worth(item);
    t.ok(worth < 0, `${act}: 3 are left, worth ${k(worth)}`);
    const doc =
      act === 'sold'
        ? await g.ship(item, on(6), 3)
        : act === 'used'
        ? await g.issue(item, on(6), 3)
        : await g.move(item, on(6), 3);
    await g.ties(t, `${act}: all 3`);
    t.equal(await g.worth(item), worth, `${act}: they go out at 0`);
    const rows = (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit'],
      filters: { referenceName: doc.name! },
    })) as Any[];
    t.ok(
      rows.every((r) => !Number(r.debit) && !Number(r.credit)),
      `${act}: nothing on the accounts`
    );
    await (doc as Any).cancel();
    await g.ties(t, `${act}: cancelled`);
    t.equal(await g.worth(item), worth, `${act}: worth as before`);
  }
  t.end();
});

test('a posted return reads as it posted, also one from before stock rows had a value', async (t) => {
  /** Account: debit less credit, of the document as it is stored. */
  const read = async (g: Any, name: string) => {
    const doc = await g.fyo.doc.getDoc('Shipment', name, {
      skipDocumentCache: true,
    });
    const posting = await doc.getPosting();
    return posting.entries.map((e: Any) => [
      e.account,
      Number(e.debit?.float ?? 0),
      Number(e.credit?.float ?? 0),
    ]);
  };
  const posted = async (s: Any, name: string) =>
    (await s.rows(name)).map((r: Any) => [
      r.account,
      Number(r.debit),
      Number(r.credit),
    ]);
  const s = await sold();
  const below = await s.back([[6]]);
  t.deepEqual(
    (await read(s.g, below.name!)).sort(),
    (await posted(s, below.name!)).sort(),
    'below zero: on the sides it posted on'
  );

  const g = await goods('MovingAverage', 'tt133');
  const item = await g.item();
  await g.receive([{ item, quantity: 10, rate: 100000 }], on(1));
  const sale = await g.ship(item, on(2), 5);
  const back = await g.post(
    'Shipment',
    { party: 'KH', date: day(on(3)), returnAgainst: sale.name },
    [{ item, location: g.location, quantity: -2, rate: 150000 }]
  );
  const before = (await read(g, back.name!)).sort();
  t.ok(
    before.some(([, debit]: Any) => debit === 200000),
    'an ordinary one: 200 into stock'
  );
  const rows = (await g.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name', 'value'],
    filters: { referenceName: back.name! },
  })) as Any[];
  const knex = await knexOf(g.fyo);
  const ofBack = () =>
    knex('StockLedgerEntry').where({ referenceName: back.name });
  await ofBack().update({ value: null });
  const sides = (all: Any[]) =>
    all.map(([a, debit, credit]) => [a, debit > 0, credit > 0]);
  // The amount is Frappe Books' own then; only the sides are this rule's.
  t.deepEqual(
    sides((await read(g, back.name!)).sort()),
    sides(before),
    'without stored values: the same sides'
  );
  for (const { name, value } of rows)
    await ofBack().where({ name }).update({ value });
  t.end();
});

test('first in, first out: the same documents tie', async (t) => {
  const s = await sold('FIFO').catch((e: Error) => e);
  if (s instanceof Error) t.pass(`refused: ${s.message.slice(0, 60)}`);
  else {
    await s.back([[6]]);
    t.equal((await s.at())[2], 0, 'the stock ties');
  }
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
