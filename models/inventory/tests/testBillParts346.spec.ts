/**
 * Issue 346: which units each bill of one delivery is for, the rule alone.
 * The figures are finance-architect's, in units.
 */
import test from 'tape';
import { BillParts, madePlace, SOLD, UnitEvent } from '../billParts';

const S = 'stock';
const start = (units = 10): UnitEvent => ({ kind: 'in', place: S, units });
const bill = (units: number): UnitEvent => ({ kind: 'bill', units });
const out = (units: number, to = '632'): UnitEvent => ({
  kind: 'out',
  place: S,
  units,
  to,
});
type Method = 'FIFO' | 'MovingAverage';
const METHODS: Method[] = ['FIFO', 'MovingAverage'];
/** The last bill's units per place. */
const last = (method: Method, ...events: UnitEvent[]) => {
  const { bills } = BillParts.of(method, [start(), ...events]);
  const at = bills[bills.length - 1];
  const near = (n: number) => Math.round(n * 1000) / 1000;
  return Object.fromEntries([
    ...[...at.stock].map(([k, v]) => [k, near(v.units)]),
    ...[...at.gone].map(([k, v]) => [k, near(v.units)]),
  ]) as Record<string, number>;
};

test("the last bill of two: finance-architect's table", (t) => {
  const a = 'MovingAverage';
  t.deepEqual(last(a, bill(6), out(5), bill(4)), { [S]: 2, 632: 2 });
  t.deepEqual(last(a, out(5), bill(6), bill(4)), { 632: 4 });
  t.deepEqual(last(a, out(2), bill(6), out(3), bill(4)), {
    [S]: 1.25,
    632: 2.75,
  });
  t.deepEqual(last(a, bill(6), out(3), out(2, '6422'), bill(4)), {
    [S]: 2,
    632: 1.2,
    6422: 0.8,
  });
  t.deepEqual(last('FIFO', bill(6), out(5), bill(4)), { 632: 4 });
  t.deepEqual(last('FIFO', bill(6), bill(4), out(5)), { [S]: 4 });
  t.end();
});

test('on the stock: the units that no bill is for, not the last ones', (t) => {
  const runs = (...events: UnitEvent[]) => {
    const { bills } = BillParts.of('FIFO', [start(), ...events]);
    return bills[bills.length - 1].stock
      .get(S)
      ?.runs.map((r) => [r.units, r.behind, ...(r.back ? [r.back] : [])]);
  };
  t.deepEqual(runs(bill(6)), [[6, 0]], 'the first: the last 6');
  t.deepEqual(runs(bill(6), bill(3)), [[3, 6]]);
  t.deepEqual(runs(bill(6), out(2), bill(3)), [[2, 6]]);
  t.deepEqual(
    runs(
      bill(6),
      out(3),
      { kind: 'back', place: S, units: 2, from: '632', with: 'B' },
      bill(4)
    ),
    [
      [1, 6],
      [2, 0, 'B'],
    ],
    'units a customer brought back are counted apart'
  );
  t.end();
});

test('one bill for a part: the stock first, then used, made, sold', (t) => {
  const made = madePlace('SMOV-1');
  const events = [out(3, SOLD), out(2, made), out(2, '6422')];
  for (const method of METHODS) {
    t.deepEqual(last(method, ...events, bill(2)), { [S]: 2 }, method);
    t.deepEqual(last(method, ...events, bill(4)), { [S]: 3, 6422: 1 });
    t.deepEqual(last(method, ...events, bill(8)), {
      [S]: 3,
      6422: 2,
      [made]: 2,
      [SOLD]: 1,
    });
    t.deepEqual(
      last(
        method,
        { kind: 'move', place: S, units: 2, to: 'shop' },
        { kind: 'out', place: 'shop', units: 1, to: SOLD },
        bill(5)
      ),
      { [S]: 5 },
      'on the stock there is, not on the unit sold'
    );
  }
  t.end();
});

test('a place that has more than its part keeps it; more than there is isn’t placed', (t) => {
  t.deepEqual(last('MovingAverage', bill(6), out(5), bill(1)), { [S]: 1 });
  t.deepEqual(last('FIFO', bill(8), out(5), bill(6)), { 632: 2 });
  t.end();
});

test('units never billed go back: what they carry goes to the units that stay', (t) => {
  const back = (units: number): UnitEvent => ({
    kind: 'returned',
    place: S,
    units,
  });
  const a = 'MovingAverage';
  t.deepEqual(last(a, bill(6), out(2), back(4)), { [S]: 1.6, 632: 0.8 });
  t.deepEqual(last(a, bill(6), out(5), back(4)), { [S]: 0.4, 632: 2 });
  t.deepEqual(last('FIFO', bill(6), out(2), back(4)), { 632: 2 });
  t.deepEqual(last('FIFO', bill(6), out(1), out(1, '6422'), back(4)), {
    632: 1,
    6422: 1,
  });
  for (const method of METHODS)
    for (const events of [
      [bill(6), out(2), back(4)],
      [bill(6), back(4), out(2)],
      [out(2), back(3), bill(6), back(1)],
    ]) {
      const { parts } = BillParts.of(method, [start(), ...events]);
      t.ok(
        parts.places().every((p) => Math.abs(p.units - p.billed) < 1e-4),
        `${method}: every unit kept has its bill`
      );
      t.equal(parts.billed, 6);
    }
  t.end();
});

test('random histories: once all is billed, each place has its units, none ever more', (t) => {
  let seed = 346;
  const r = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 2147483648;
  };
  const upTo = (n: number) => 1 + Math.floor(r() * n);
  let over = 0;
  let short = 0;
  let unplaced = 0;
  let fractions = 0;
  let lots = 0;
  for (let k = 0; k < 4000; k++) {
    const method = METHODS[k % 2];
    const n = 1 + upTo(11);
    const parts = new BillParts(method);
    parts.add(start(n));
    let left = n;
    while (left > 0) {
      const places = parts.places().filter((p) => p.units > 0);
      const p = places[Math.floor(r() * places.length)];
      const x = r();
      if (x < 0.4) {
        const units = upTo(left);
        left -= units;
        const at = parts.add(bill(units))!;
        const stock = [...at.stock.values()].reduce((a, y) => a + y.units, 0);
        const gone = [...at.gone.values()].reduce((a, y) => a + y.units, 0);
        if (Math.abs(stock + gone - units) > 1e-4) unplaced++;
        if (method === 'FIFO' && Math.abs(stock - Math.round(stock)) > 1e-4)
          fractions++;
      } else if (p.inStock)
        parts.add(
          x < 0.8
            ? {
                kind: 'out',
                place: p.place,
                units: upTo(p.units),
                to: ['632', '6422', '2412'][Math.floor(r() * 3)],
              }
            : {
                kind: 'move',
                place: p.place,
                units: upTo(p.units),
                to: `lot ${++lots}`,
              }
        );
      else
        parts.add({
          kind: 'back',
          place: S,
          units: upTo(p.units),
          from: p.place,
        });
      if (parts.places().some((y) => y.billed > y.units + 1e-4)) over++;
    }
    if (parts.places().some((y) => Math.abs(y.billed - y.units) > 1e-3))
      short++;
  }
  t.deepEqual({ over, short, unplaced }, { over: 0, short: 0, unplaced: 0 });
  t.comment(
    `first in, first out, with a part of a unit in stock: ${fractions}`
  );
  t.end();
});

test('what one return left a place short of, no other settles (issue 404)', (t) => {
  const [X, Y] = ['x', 'y'];
  const at = (place: string, units: number, of: string): UnitEvent => ({
    ...{ kind: 'billedBack', noted: true, place, units, of },
    ...(place === Y ? { settled: { units: 1, from: SOLD } } : {}),
  });
  const its = (...back: UnitEvent[]) => {
    const { bills } = BillParts.of('MovingAverage', [
      { kind: 'in', place: Y, units: 8 },
      { kind: 'in', place: X, units: 4 },
      bill(4),
      { ...{ kind: 'out', place: X, units: 3, to: SOLD } },
      { ...{ kind: 'out', place: Y, units: 4, to: SOLD } },
      ...back,
      bill(8),
    ]);
    const { stock, gone } = bills[1];
    return [stock.get(Y)?.units ?? 0, gone.get(SOLD)?.units ?? 0];
  };
  // The bill was for 4 of the 8 at y. 1 leaves x with a unit's part that x never
  // had: that stays without a place. 3 leave y, and take 1 unit's part off those
  // sold, back onto the 1 that stays.
  t.deepEqual(its(at(X, 1, 'old'), at(Y, 3, 'new')), [1, 6], 'an older one');
  t.deepEqual(its(at(X, 1, 'new'), at(Y, 3, 'new')), [1, 6], 'another place');
  t.end();
});
