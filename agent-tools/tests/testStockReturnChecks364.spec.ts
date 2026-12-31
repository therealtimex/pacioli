/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 364: what the readers asked to see: returns that together take more
 * than is left, a bill of the same day, free goods, Month end while the debit
 * note is to come, earlier years, and drafts that never post. Synthetic
 * (shared rule 9).
 */
import { companyToday } from 'models/companyTimeZone';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { withReturnReason } from 'tests/helpers';
import { goodsBackNote, returnedField } from '../goodsBackNote';
import { company, P, units } from './goodsBack364';
import type { Any } from './goodsBack364';
import { closeAll } from './vatCompany287';
import { day, METHODS } from './vatGoods287';

const S = 'Shipment';
const PI = 'PurchaseInvoice';

const fresh = async (g: Any, schemaName: string, name: string) =>
  (await g.fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  })) as Doc;

/** A posted debit note for `quantities` of the bill's lines, in their order. */
async function credit(
  g: Any,
  bill: string,
  date: string,
  quantities: number[]
) {
  const note = withReturnReason(
    (await ((await fresh(g, PI, bill)) as Any).getReturnDoc()) as Any
  ) as Any;
  await note.set('date', day(date));
  for (const [i, l] of [...note.items].entries())
    if (quantities[i]) await l.set('quantity', -quantities[i]);
    else await note.remove('items', note.items.indexOf(l));
  await note.sync();
  await note.submit();
  return note.name as string;
}

test('a batch with two returns that together take more than is left', async (t) => {
  for (const schemaName of [P, S]) {
    const { g, post, came } = await company('FIFO');
    const a = await g.item();
    await post(P, (await came([[a, 20, 100]], '2026-12-01')) as string).catch(
      () => null
    );
    const name = await came([[a, 5, 200]], '2026-12-02', schemaName);
    const drafts = [];
    for (let i = 0; i < 2; i++) {
      const doc = g.fyo.doc.getNewDoc(schemaName, {
        party: schemaName === P ? 'NCC' : 'KH',
        date: day('2026-12-10'),
        returnAgainst: name,
      });
      await doc.append('items', {
        ...{ item: a, location: g.location, quantity: -3 },
        rate: g.fyo.pesa(200000),
      });
      await doc.sync();
      drafts.push({ schemaName, name: doc.name as string });
    }
    let why = '';
    try {
      await g.write('request_batch_approval', { documents: drafts });
    } catch (err) {
      why = (err as Error).message;
    }
    // A supplier's goods: the stock itself hasn't got them.
    const said =
      schemaName === P ? /2 of .* left to return/ : /3 of .* would go back/;
    t.match(why, said, schemaName);
    if (schemaName === S) t.ok(why.includes(drafts[0].name), 'names the other');
    const one = await g.write('request_batch_approval', {
      documents: drafts.slice(0, 1),
    });
    t.ok(one.batch, 'one of them can be asked');
  }
});

for (const method of METHODS)
  test(`${method}: a bill of the return's day, posted before it`, async (t) => {
    const { g, post, came, back, bill, books } = await company(method);
    const a = await g.item();
    const receipt = await came([[a, 10, 100]], '2026-12-01');
    const its = await back(receipt, [{ item: a, quantity: 2 }]);
    const whole = await post(
      PI,
      (
        await bill(receipt, { date: '2026-12-10' })
      ).name
    );
    await post(P, its.name);
    await credit(g, whole.name!, '2026-12-15', [2]);
    t.deepEqual(await books('1561', '3389', '331'), [880, 0, -880]);
    t.deepEqual(await wrongAmounts(g.fyo, '2026-12-31'), []);
  });

for (const method of METHODS)
  test(`${method}: free goods went back before the bill`, async (t) => {
    const { g, post, came, back, bill, books } = await company(method);
    const a = await g.item();
    const receipt = await came(
      [
        [a, 10, 100],
        [a, 2, 0],
      ],
      '2026-12-01'
    );
    const row = (await fresh(g, P, receipt)) as Any;
    const lines = row.items.map((l: Doc) => l.name as string);
    await post(
      P,
      (
        await back(receipt, [{ line: lines[1], quantity: 2 }])
      ).name
    );
    const kept = await bill(receipt);
    t.deepEqual(units(kept), [10], 'the bill has the goods kept');
    const its = await post(PI, kept.name);
    const note = await credit(g, its.name!, '2026-12-15', [3]);
    const { drafts, notReturned } = await g.write(
      'draft_stock_return_for_note',
      { invoiceType: PI, note, date: '2026-12-16' }
    );
    t.deepEqual(notReturned, [], 'all of the note goes back');
    await post(P, drafts[0].name);
    t.deepEqual(await books('1561', '3389', '331'), [770, 0, -770]);
  });

for (const how of [
  'before the bill',
  'sold, then after it',
  'after it, sold',
  'sold on a later day, then after it',
])
  test(`average cost: returned ${how}, the note is to come`, async (t) => {
    const { g, post, came, back, bill, books } = await company('MovingAverage');
    const a = await g.item();
    const receipt = await came([[a, 10, 100]], '2026-12-01');
    if (how === 'sold, then after it') await g.ship(a, '2026-12-05', 3);
    const its = await back(receipt, [{ item: a, quantity: 2 }]);
    if (how === 'before the bill') await post(P, its.name);
    const draft = await bill(receipt);
    const row = (await fresh(g, PI, draft.name)) as Any;
    await row.items[0].set('quantity', 10);
    await row.sync();
    const whole = await post(PI, draft.name);
    const silent = async () =>
      t.deepEqual(
        await wrongAmounts(g.fyo, '2026-12-31'),
        [],
        'no entry asked'
      );
    const isLater = how === 'sold on a later day, then after it';
    if (isLater) await g.ship(a, '2026-12-14', 3);
    if (how !== 'before the bill') {
      await post(P, its.name);
      await silent();
    }
    if (how !== 'sold, then after it' && !isLater)
      await g.ship(a, '2026-12-14', 3);
    await silent();
    await credit(g, whole.name!, '2026-12-15', [2]);
    const now = await books('1561', '632', '3389');
    if (how !== 'after it, sold') {
      t.deepEqual(now, [550, 330, 0]);
      await silent();
      return;
    }
    // The three were sold with a part of what the note takes off the others.
    t.deepEqual(now, [542.5, 337.5, 0]);
    const [line] = await wrongAmounts(g.fyo, '2026-12-31');
    t.equal(line.open.length, 0);
    t.deepEqual(
      line.stock.map((x) => [x.units, x.booked.float, x.right.float]),
      [[5, 542500, 550000]],
      'then Month end names it'
    );
  });

test('average cost: two late returns, one before a sale and one after', async (t) => {
  const { g, post, came, back, bill, books } = await company('MovingAverage');
  const a = await g.item();
  const receipt = await came([[a, 10, 100]], '2026-12-01');
  const its = [
    await back(receipt, [{ item: a, quantity: 2 }]),
    await back(receipt, [{ item: a, quantity: 1 }], { date: '2026-12-11' }),
  ];
  const draft = await bill(receipt);
  const row = (await fresh(g, PI, draft.name)) as Any;
  await row.items[0].set('quantity', 10);
  await row.sync();
  const whole = await post(PI, draft.name);
  const said = async () => await wrongAmounts(g.fyo, '2026-12-31');
  await post(P, its[0].name);
  t.deepEqual(await said(), []);
  await g.ship(a, '2026-12-14', 3);
  t.deepEqual(await said(), []);
  await post(P, its[1].name);
  t.deepEqual(await said(), [], 'none until the debit note');
  await credit(g, whole.name!, '2026-12-15', [3]);
  t.deepEqual(await books('3389'), [0]);
});

test('a return of an earlier year, for the accountant', async (t) => {
  const { g, came, back } = await company('FIFO');
  const a = await g.item();
  // By the company's today, so that the test holds in any year, also in the
  // hours in which Vietnam has the new year already.
  const today = await companyToday(g.fyo);
  const last = String(Number(today.slice(0, 4)) - 1);
  const receipt = await came([[a, 10, 100]], `${last}-12-20`);
  const sale = await came([[a, 4, 200]], `${last}-12-22`, S);
  const said = async (more: Any, name = receipt, schemaName = P) => {
    const its = await back(name, [{ item: a, quantity: 1 }], more, schemaName);
    return its.warnings
      .filter((w: Any) => w.code === 'EARLIER_YEAR')
      .map((w: Any) => w.message as string) as string[];
  };
  const [stock] = await said({ date: `${last}-12-28` });
  t.ok(stock.includes(`dated ${last}-12-28`), stock);
  t.ok(/ changes that year's closing stock\. /.test(stock));
  const [cost] = await said({ date: `${last}-12-28` }, sale, S);
  t.ok(/that year's closing stock and cost\. /.test(cost), cost);
  const [later] = await said({ date: today, wentBackOn: `${last}-12-28` });
  t.ok(later.includes(`went back on ${last}-12-28, in an earlier year`), later);
  t.deepEqual(await said({ date: today }), [], 'this year: nothing');
});

test("a draft return hasn't taken anything back", async (t) => {
  const { g, post, came, back } = await company('FIFO');
  const a = await g.item();
  const receipt = await came([[a, 10, 100]], '2026-12-01');
  const first = await back(receipt, [{ item: a, quantity: 2 }]);
  const other = await back(receipt, [{ item: a, quantity: 3 }]);
  const counts = async () => {
    const { returned } = await returnedField(await fresh(g, P, receipt));
    return [
      returned!.lines.map((l) => [l.came, l.back, l.notReturned]),
      returned!.returns.map((r) => [r.name, r.status]),
    ];
  };
  t.deepEqual(await counts(), [
    [[10, 0, 10]],
    [
      [first.name, 'Draft'],
      [other.name, 'Draft'],
    ],
  ]);
  const goes = async (name: string) =>
    (await goodsBackNote(await fresh(g, P, name)))!.goods.map((l) => [
      l.goes,
      l.notReturned,
    ]);
  t.deepEqual(await goes(first.name), [[2, 8]], 'without the other draft');
  await post(P, other.name);
  t.deepEqual(await goes(first.name), [[2, 5]], 'after the one that posted');
  t.deepEqual(await goes(other.name), [[3, 7]]);
  t.deepEqual((await counts())[0], [[10, 3, 7]]);
});

test('close', closeAll);
