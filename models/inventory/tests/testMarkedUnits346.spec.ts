import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import test from 'tape';
import { UnitsAt, Valuer } from '../valuation';

/** Issue 346: a bill's stock entry on the units it says, not the last ones. */
const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const LOT = 'PurchaseReceipt:R';
/** 10 units at 100, then these entries; what each unit is worth, in order. */
const worth = (
  entries: { value: number; at?: UnitsAt[]; units: number }[],
  before: (v: Valuer) => void = () => undefined
) => {
  const v = new Valuer(fyo);
  v.apply('k', 10, fyo.pesa(1000), { source: LOT });
  before(v);
  for (const e of entries)
    v.apply('k', 0, fyo.pesa(e.value), {
      lots: [{ source: LOT, quantity: e.units, ...(e.at ? { at: e.at } : {}) }],
      note: false,
    });
  const s = v.state('k');
  const each = s.layers.flatMap((l) =>
    Array.from({ length: Math.round(l.quantity) }, () =>
      Math.round(l.value.float / l.quantity)
    )
  );
  return { each, waiting: s.waiting.float, value: s.value.float };
};
const row = (...n: number[]) => n;

test('marked units: a second bill beside the first', (t) => {
  const got = worth([
    { value: 40, units: 4 },
    { value: 60, units: 6, at: [{ behind: 4, units: 6 }] },
  ]);
  t.deepEqual(got.each, Array(10).fill(110), 'each unit once');
  t.equal(got.value, 1100);
  t.end();
});

test('marked units: without the mark, the last ones as before', (t) => {
  const got = worth([
    { value: 40, units: 4 },
    { value: 60, units: 6 },
  ]);
  t.deepEqual(got.each, row(100, 100, 100, 100, 110, 110, 120, 120, 120, 120));
  t.end();
});

test('marked units: in two runs, whatever their order in the row', (t) => {
  for (const at of [
    [
      { behind: 1, units: 2 },
      { behind: 6, units: 3 },
    ],
    [
      { behind: 6, units: 3 },
      { behind: 1, units: 2 },
    ],
  ])
    t.deepEqual(
      worth([{ value: 50, units: 5, at }]).each,
      row(100, 110, 110, 110, 100, 100, 100, 110, 110, 100)
    );
  t.end();
});

test('marked units: another lot and a customer’s return aren’t counted', (t) => {
  const got = worth(
    [{ value: 20, units: 2, at: [{ behind: 0, units: 2 }] }],
    (v) => {
      v.apply('k', 3, fyo.pesa(600), { source: 'PurchaseReceipt:OTHER' });
      v.apply('k', 1, fyo.pesa(100), {
        source: 'Shipment:BACK',
        lots: [{ source: LOT, quantity: 1 }],
      });
    }
  );
  t.deepEqual(
    got.each,
    row(100, 100, 100, 100, 100, 100, 100, 100, 110, 110, 200, 200, 200, 100)
  );
  t.end();
});

test('marked units: those a customer brought back, there or not yet', (t) => {
  const back = 'Shipment:BACK';
  const at = [
    { behind: 0, units: 2, back },
    { behind: 4, units: 4 },
  ];
  const sold = (v: Valuer) => v.apply('k', -2, fyo.pesa(-200), {});
  const returned = (v: Valuer) =>
    v.apply('k', 2, fyo.pesa(200), {
      source: back,
      lots: [{ source: LOT, quantity: 2 }],
    });
  const got = worth([{ value: 60, units: 6, at }], (v) => {
    sold(v);
    returned(v);
  });
  t.deepEqual(got.each, row(110, 110, 110, 110, 100, 100, 100, 100, 110, 110));
  const v = new Valuer(fyo);
  v.apply('k', 10, fyo.pesa(1000), { source: LOT });
  sold(v);
  v.apply('k', 0, fyo.pesa(60), {
    lots: [{ source: LOT, quantity: 6, at }],
    note: false,
  });
  t.equal(v.state('k').waiting.float, 20, 'their part waits for them');
  returned(v);
  t.deepEqual(
    v.state('k').layers.map((l) => [l.quantity, l.value.float]),
    [
      [4, 440],
      [4, 400],
      [2, 220],
    ]
  );
  t.end();
});

test('marked units: what is not there waits, and the value adds up', (t) => {
  const got = worth(
    [{ value: 60, units: 6, at: [{ behind: 4, units: 6 }] }],
    (v) => v.apply('k', -3, fyo.pesa(-300), {})
  );
  t.equal(got.value, 760, 'the stock has all of it');
  t.equal(
    got.each.reduce((a, n) => a + n, 0) + got.waiting,
    760,
    'its lots and what waits too'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
