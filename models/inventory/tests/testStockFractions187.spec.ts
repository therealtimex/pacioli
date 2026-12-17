/**
 * Issue 187: when the stock check says there is enough, the lots can give it
 * all, and what the lots hold plus the gap is what the stock ledger holds,
 * after every document. FIFO and moving average; made-up data.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import {
  floatError,
  isNothing,
  isShort,
  quantityText,
  shortBy,
  takeOf,
  Total,
} from '../quantities';
import { ValuationMethod } from '../types';
import { stockLots, valuationMethodOf } from '../valuation';
import {
  draft,
  fractionSetup,
  history,
  Line,
  newItem,
  PLACES,
  returnOf,
  setMethod,
  submit,
} from './fractionHistory';

let fyo: Fyo;

const [DOCK, SHOP] = PLACES;
const METHODS = [ValuationMethod.FIFO, ValuationMethod.MovingAverage];
let items = 0;
const item = () => newItem(fyo, `Grain ${++items}`);

const post = async (
  kind: 'receive' | 'ship' | 'issue' | 'move',
  on: number,
  ...lines: Line[]
) => await submit(await draft(fyo, kind, on, lines));

const lotsOf = async (name: string, place = DOCK) =>
  (await stockLots(fyo)).find((s) =>
    s.key.startsWith(`${name}\u0000${place}\u0000`)
  )!;

/** What is wrong with the lots of this item, anywhere; '' when nothing is. */
/**
 * What is wrong with an item's lots. The values agree in these histories, not
 * in every one: a place emptied by a document dated back can keep a little
 * value with no units, and no lot has it. So it was before issue 187.
 */
async function wrong(name: string): Promise<string> {
  const out: string[] = [];
  for (const s of await stockLots(fyo)) {
    if (!s.key.startsWith(`${name}\u0000`)) continue;
    const sum = new Total(s.gap);
    let value = s.waiting;
    for (const l of s.lots) {
      sum.add(l.quantity);
      value = value.add(l.value);
      if (l.quantity <= 0) out.push(`a lot of ${l.quantity}`);
    }
    if (Math.abs(sum.exact - s.quantity) > 1e-8)
      out.push(`lots and gap ${sum.exact}, ledger ${s.quantity}`);
    if (Number(value.sub(s.value).round(2)) !== 0)
      out.push(`lots worth ${value.float}, stock ${s.value.float}`);
    if (isShort(0, s.gap)) out.push(`a gap of ${s.gap}`);
  }
  return out.join('; ');
}

test('quantities: two sizes', (t) => {
  t.ok(3.8 + 1.8 + 4.3 < 9.9, 'the sum of the parts is below 9.9 in floats');
  t.notOk(isShort(9.9, 3.8 + 1.8 + 4.3), 'and not short');
  t.ok(isShort(9.900001, 9.9), 'a millionth is');
  t.equal(shortBy(9.900001, 9.9), 0.000001);
  t.equal(shortBy(9.9, 10), 0);
  t.equal(
    takeOf(9.9, 9.900000000000002),
    9.900000000000002,
    'float error goes'
  );
  t.equal(takeOf(9.9, 9.9000003), 9.9, 'a real 0.0000003 stays');
  t.equal(takeOf(12, 9.9), 9.9, 'all there is');
  t.equal(floatError(5e9), 1e-7, 'and it never comes near a real shortage');
  t.notOk(isNothing(0.000003, 5e6), '3 millionths of 5,000,000 are something');
  t.equal(quantityText(2.5), '2.5');
  t.equal(Number(quantityText(3e-7)), 3e-7);
  t.notOk(quantityText(3e-7).includes('e'));
  for (const part of [1 / 3, 1 / 12]) {
    for (const n of [3000, 20000]) {
      const total = new Total();
      for (let i = 0; i < n; i++) total.add(part);
      t.ok(
        Math.abs(total.value - part * n) < 1e-9,
        `${n} of ${part.toFixed(4)} add up`
      );
      total.add(-Number((part * n).toFixed(6)));
      t.notOk(isShort(0, total.value), 'all can go out');
      t.ok(isShort(0.000001, total.value), 'and not a millionth more');
    }
  }
  t.end();
});

/** Every kind of stock document posts, before and after `on`. */
async function goesOn(t: test.Test, name: string, on: number, what: string) {
  const said: string[] = [];
  const keep = async (outcome: Promise<string>) => {
    const o = await outcome;
    if (o !== 'posted') said.push(o);
  };
  const receipt = await draft(fyo, 'receive', on + 1, [
    { item: name, quantity: 7.7, from: DOCK },
  ]);
  await keep(submit(receipt));
  await keep(post('receive', 1, { item: name, quantity: 1.1, from: DOCK }));
  const shipment = await draft(fyo, 'ship', on + 2, [
    { item: name, quantity: 2.2, from: DOCK },
  ]);
  await keep(submit(shipment));
  for (const [doc, quantity] of [
    [shipment, 1.1],
    [receipt, 1.1],
  ] as [Doc, number][]) {
    const back = await returnOf(fyo, doc, on + 3, quantity);
    if (back) await keep(submit(back));
  }
  await keep(post('issue', on + 4, { item: name, quantity: 0.4, from: DOCK }));
  await keep(
    post('move', on + 4, { item: name, quantity: 0.3, from: DOCK, to: SHOP })
  );
  await keep(post('issue', on + 5, { item: name, quantity: 0.3, from: SHOP }));
  t.deepEqual(said, [], `${what}: every later document posts`);
  t.equal(await wrong(name), '', `${what}: and the lots are the ledger's`);
}

for (const method of METHODS) {
  const own = getTestFyo();
  setupTestFyo(own, `${__filename} ${method}`);
  test(`${method}: setup`, async (t) => {
    fyo = own;
    await fractionSetup(fyo);
    await setMethod(fyo, method);
    t.equal(valuationMethodOf(fyo), method);
  });

  test(`${method}: all of it goes out, at its whole cost`, async (t) => {
    for (const kind of ['ship', 'issue', 'move'] as const) {
      const name = await item();
      for (const [i, quantity] of [3.8, 1.8, 4.3].entries())
        await post('receive', 2, { item: name, quantity, rate: 4 + i });
      const line = {
        item: name,
        from: DOCK,
        ...(kind === 'move' ? { to: SHOP } : {}),
      };
      const all = { ...line, quantity: 9.9 };
      t.match(
        await post(kind, 4, { ...line, quantity: 9.900001 }),
        /\(0\.000001\) required/,
        `${kind}: a millionth more is refused, with the true shortage`
      );
      t.equal(await post(kind, 4, all), 'posted', `${kind}: 9.9 of 9.9`);
      const { quantity, value, lots, waiting } = await lotsOf(name);
      t.deepEqual(
        [Math.abs(quantity) < 1e-9, value.float, lots, waiting.float],
        [true, 0, [], 0],
        `${kind}: nothing is left, in goods or money`
      );
      await goesOn(t, name, 5, kind);
    }
  });

  test(`${method}: dated back, to the last of it`, async (t) => {
    const name = await item();
    for (const quantity of [3.8, 1.8, 4.3])
      await post('receive', 2, { item: name, quantity });
    t.equal(await post('ship', 8, { item: name, quantity: 8.1 }), 'posted');
    t.match(
      await post('ship', 6, { item: name, quantity: 1.800001 }),
      /short by 0\.000001/,
      'a millionth too much'
    );
    t.equal(await post('ship', 6, { item: name, quantity: 1.8 }), 'posted');
    await goesOn(t, name, 9, 'dated back');
    const more = await item();
    for (const quantity of [3.8, 1.8, 4.3, 5])
      await post('receive', 2, { item: more, quantity });
    t.equal(await post('ship', 3, { item: more, quantity: 9.9 }), 'posted');
    t.equal((await lotsOf(more)).lots.length, 1, 'the lot of 5 is untouched');
    await goesOn(t, more, 4, '9.9 with 5 behind it');
  });

  test(`${method}: a large lot, and many small rests`, async (t) => {
    const large = await item();
    await post('receive', 2, { item: large, quantity: 5000000, rate: 1 });
    for (const quantity of [4999999.999997, 0.000003])
      t.equal(
        await post('ship', 3, { item: large, quantity }),
        'posted',
        `${quantity} of 5,000,000`
      );
    await goesOn(t, large, 4, 'a large lot');
    const small = await item();
    const rests = 12;
    for (let i = 0; i < rests; i++) {
      await post('receive', 2, { item: small, quantity: 0.001 });
      await post('issue', 2, {
        item: small,
        quantity: 0.000999999001,
        from: DOCK,
      });
    }
    const { gap, quantity } = await lotsOf(small);
    t.ok(
      Math.abs(gap - quantity) < 1e-12 || gap === 0,
      `${rests} rests of 0.000000000999 are kept: ${quantity}`
    );
    await goesOn(t, small, 4, 'small rests');
  });

  test(`${method}: what is owed, the next lot gives`, async (t) => {
    const third = 1 / 3;
    const short = async (name: string) => {
      for (let i = 0; i < 3; i++)
        await post('receive', 5, { item: name, quantity: third });
      return await post('ship', 6, { item: name, quantity: 1.0000003 });
    };
    const after = await item();
    t.equal(await short(after), 'posted', '1.0000003 of three thirds');
    await post('receive', 7, {
      item: after,
      quantity: 0.0000002,
      rate: 100000,
    });
    let s = await lotsOf(after);
    t.deepEqual(
      [s.lots, s.waiting.float, shortBy(0, s.gap)],
      [[], 0.02, 0],
      'a receipt smaller than what is owed: no lot, and its 0.02 waits'
    );
    await post('receive', 8, { item: after, quantity: 2 });
    s = await lotsOf(after);
    t.deepEqual(
      s.lots.map((l) => [l.quantity.toFixed(7), l.value.float]),
      [['1.9999999', 20.02]],
      'the next lot gives the rest, and has both values'
    );
    t.equal(await wrong(after), '');

    // The same history, the receipts posted in another order.
    const before = await item();
    await post('receive', 4, { item: before, quantity: 2 });
    await short(before);
    const back = await item();
    await short(back);
    await post('receive', 4, { item: back, quantity: 2 });
    const held = async (name: string) =>
      (await lotsOf(name)).lots.reduce((a, l) => a + l.quantity, 0).toFixed(7);
    t.deepEqual(
      [await held(back), await wrong(back)],
      [await held(before), ''],
      'dated back before the shortage: as if posted first'
    );
    await goesOn(t, back, 9, 'owed');
  });

  test(`${method}: ten places and two batches, each emptied`, async (t) => {
    const name = `Grain ${++items}`;
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: 10,
        trackItem: true,
        hasBatch: true,
      })
      .sync();
    const batches = [`${name} A`, `${name} B`];
    const places: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const place = `Bin ${i}`;
      places.push(place);
      if (!(await fyo.db.exists(ModelNameEnum.Location, place)))
        await fyo.doc.getNewDoc(ModelNameEnum.Location, { name: place }).sync();
    }
    const everywhere = (quantity: number, side: 'from' | 'to') =>
      places.flatMap((place) =>
        batches.map((batch) => ({ item: name, quantity, batch, [side]: place }))
      );
    const said: string[] = [];
    const keep = async (outcome: Promise<string>) => {
      const o = await outcome;
      if (o !== 'posted') said.push(o);
    };
    for (const quantity of [3.8, 1.8, 4.3])
      await keep(post('receive', 2, ...everywhere(quantity, 'to')));
    await keep(post('issue', 3, ...everywhere(9.9, 'from')));
    const state = async () =>
      (await stockLots(fyo)).filter((s) => s.key.startsWith(`${name}\u0000`));
    t.deepEqual(
      (await state()).filter((s) => s.lots.length || s.value.float),
      [],
      `${(await state()).length} of place and batch, all empty`
    );
    const [batch] = batches;
    const [first, second] = places;
    const line = { item: name, batch };
    await keep(post('receive', 4, { ...line, quantity: 2.5, to: first }));
    await keep(
      post('move', 5, { ...line, quantity: 1.1, from: first, to: second })
    );
    await keep(post('ship', 6, { ...line, quantity: 1.4, from: first }));
    await keep(post('ship', 6, { ...line, quantity: 1.1, from: second }));
    t.deepEqual([said, await wrong(name)], [[], ''], 'and each goes on');
  });

  test(`${method}: every document of random histories`, async (t) => {
    let posted = 0;
    const bad: string[] = [];
    // 2004 takes, dated back, exactly what later shipments leave.
    for (const seed of [1, 2, 3, 4, 5, 2004]) {
      const name = await item();
      await history(fyo, name, seed, 25, {
        after: async (doc, outcome, what) => {
          if (outcome === 'posted') posted++;
          for (const { debit, credit } of (await fyo.db.getAllRaw(
            ModelNameEnum.AccountingLedgerEntry,
            {
              fields: ['debit', 'credit'],
              filters: { referenceName: doc.name ?? '' },
            }
          )) as { debit: string; credit: string }[])
            for (const amount of [debit, credit])
              if (Number(amount) !== Number(Number(amount).toFixed(2)))
                bad.push(`${what}: ${amount} posted, below a cent`);
          const w = await wrong(name);
          if (w) bad.push(`${what}: ${w}`);
        },
      });
      for (const place of PLACES) {
        const s = await lotsOf(name, place);
        if (!s || s.quantity < 0.001) continue;
        const all = Number(s.quantity.toFixed(6));
        const said = [
          await post('issue', 60, {
            item: name,
            quantity: Number((all + 0.000001).toFixed(6)),
            from: place,
          }),
          await post('issue', 60, { item: name, quantity: all, from: place }),
        ];
        if (said[0] === 'posted' || said[1] !== 'posted')
          bad.push(`seed ${seed}, ${place}, all of ${s.quantity}: ${said}`);
        const end = await lotsOf(name, place);
        if (!isShort(0.000001, end.quantity) || (await wrong(name)))
          bad.push(`seed ${seed}, ${place}: ${end.quantity} left`);
      }
    }
    t.deepEqual(bad, [], 'the lots and the gap are the ledger’s each time');
    t.ok(posted > 80, `${posted} documents posted`);
  });

  test(`${method}: still the method`, (t) => {
    t.equal(valuationMethodOf(fyo), method, 'every case above used it');
    t.end();
  });
  closeTestFyo(own, `${__filename} ${method}`);
}
