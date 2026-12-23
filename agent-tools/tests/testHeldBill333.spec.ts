/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 333: a bill's entry waits in the replay until the first row that was
 * entered after it. Each rule by itself, on the replay alone: the smallest
 * rows that give another result without it. Synthetic.
 */
import test from 'tape';
import { keyOf, sourceOf, Valuer } from 'models/inventory/valuation';
import { Any, closeAll } from './vatCompany287';
import { goods, METHODS } from './vatGoods287';

const KEY = keyOf('A', 'K', '');
const R = sourceOf('PurchaseReceipt', 'R');
/** Units that go on or off, or a value on the lot's last units. */
type Row = { entered: number } & (
  | { units: number; value: number }
  | { out: number }
  | { on: number; value: number; note?: boolean; noted?: boolean }
);

async function replay(method: typeof METHODS[number], rows: Row[]) {
  const { fyo } = await goods(method, 'household');
  const v = new Valuer(fyo);
  const costs: number[] = [];
  for (const x of rows) {
    const { entered } = x;
    if ('units' in x)
      v.apply(KEY, x.units, fyo.pesa(x.value), { source: R, entered });
    else if ('out' in x) {
      const cost = v.cost(KEY, x.out, entered);
      costs.push(cost.float);
      v.apply(KEY, -x.out, cost.neg(), { source: 'S', entered });
    } else {
      const noted = x.noted ? { noted: x.on } : {};
      v.apply(KEY, 0, fyo.pesa(x.value), {
        source: 'B',
        entered,
        lots: [{ source: R, quantity: x.on, ...noted }],
        note: x.note ?? false,
      });
    }
  }
  const layers = (s: Any) =>
    s.layers.map((l: Any) => [l.quantity, l.value.float]);
  return { v, costs, layers };
}

for (const m of METHODS) {
  test(`${m}: goods that had left cost what they did without the bill`, async (t) => {
    // The bill is entered at 91, for units that went out at 12 on a later day.
    const { v, costs } = await replay(m, [
      { units: 4, value: 480, entered: 1 },
      { on: 1, value: 49, entered: 91 },
      { out: 4, entered: 12 },
    ]);
    t.deepEqual(costs, [480], 'all of them, without its 49');
    t.equal(v.balance(KEY).value.float, 49, 'the stock has it');
    t.equal(v.settled().get(KEY)!.waiting.float, 49, 'and says it waits');
  });

  test(`${m}: at the end, or for a row entered later, it is on its units`, async (t) => {
    const { v, layers } = await replay(m, [
      { units: 4, value: 680, entered: 20 },
      { out: 1, entered: 30 },
      { on: 3, value: 42, entered: 72 },
    ]);
    t.deepEqual(layers(v.copyOf(KEY, 45)), [[3, 510]], 'entered before it');
    t.deepEqual(layers(v.settled().get(KEY)), [[3, 552]], 'at the end');
  });

  test(`${m}: two that wait go on in the order they were entered`, async (t) => {
    // By day the debit note is second; it was entered first.
    const { v, layers } = await replay(m, [
      { units: 2, value: 340, entered: 1 },
      { on: 1, value: -7, entered: 41 },
      { on: 2, value: 28, entered: 32, note: true },
    ]);
    t.deepEqual(layers(v.settled().get(KEY)), [
      [1, 184],
      [1, 177],
    ]);
  });

  test(`${m}: a bill that waited is still a bill, not a note`, async (t) => {
    // A note would raise the units with a discount first.
    const { v, layers } = await replay(m, [
      { units: 6, value: 1080, entered: 1 },
      { on: 2, value: -98, entered: 31 },
      { on: 5, value: 175, entered: 72 },
    ]);
    t.deepEqual(layers(v.settled().get(KEY)), [
      [1, 180],
      [3, 645],
      [2, 332],
    ]);
  });

  test(`${m}: units marked by a debit note don't wait`, async (t) => {
    const { v, layers } = await replay(m, [
      { units: 5, value: 550, entered: 1 },
      { on: 2, value: 0, entered: 71, noted: true },
    ]);
    t.notOk(v.held.size, 'nothing waits');
    t.deepEqual(layers(v.settled().get(KEY)), [[5, 550]], 'nothing splits');
  });
}

test('close', closeAll);
