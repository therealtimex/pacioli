/**
 * Issue 348: which units a debit note takes a bill off, the rule alone: only
 * those that a bill is for, and that no note took before.
 */
import { Money, pesa } from 'pesa';
import test from 'tape';
import {
  BillParts,
  madePlace,
  PlacedBill,
  SOLD,
  UnitEvent,
} from '../billParts';
import { unitsTold } from '../noteUnits';

const S = 'stock';
const USED = '6422';
const start = (units = 10): UnitEvent => ({ kind: 'in', place: S, units });
const bill = (units: number): UnitEvent => ({ kind: 'bill', units });
const note = (units: number): UnitEvent => ({ kind: 'note', units });
const out = (units: number, to = SOLD, by = ''): UnitEvent => ({
  kind: 'out',
  place: S,
  units,
  to,
  by,
});
type Method = 'FIFO' | 'MovingAverage';
const METHODS: Method[] = ['FIFO', 'MovingAverage'];
const near = (n: number) => Math.round(n * 1000) / 1000;
const gone = (x: PlacedBill) =>
  Object.fromEntries([...x.gone].map(([k, v]) => [k, near(v.units)]));
/** Where each note took its units. */
const notes = (method: Method, ...events: UnitEvent[]) => {
  const parts = new BillParts(method);
  return [start(), ...events].flatMap((e) => {
    const x = parts.add(e);
    return x && e.kind === 'note' ? [gone(x)] : [];
  });
};

test('several notes take what one would', (t) => {
  for (const m of METHODS) {
    const sold = [bill(10), out(2, USED), out(8)];
    t.deepEqual(notes(m, ...sold, note(6)), [{ [USED]: 2, [SOLD]: 4 }]);
    t.deepEqual(notes(m, ...sold, note(3), note(3)), [
      { [USED]: 2, [SOLD]: 1 },
      { [SOLD]: 3 },
    ]);
    t.deepEqual(notes(m, ...sold, note(1), note(5)), [
      { [USED]: 1 },
      { [USED]: 1, [SOLD]: 4 },
    ]);
  }
  t.end();
});

test('units used before the bill, which had none of it: no note is for them', (t) => {
  for (const m of METHODS)
    t.deepEqual(
      notes(m, out(2, USED), out(3), bill(5), out(5), note(2), note(3)),
      [{ [SOLD]: 2 }, { [SOLD]: 3 }]
    );
  // At average cost each of them has a part of a bill.
  const part = [bill(6), out(2, USED), out(8), note(6)];
  t.deepEqual(notes('MovingAverage', ...part), [{ [USED]: 1.2, [SOLD]: 4.8 }]);
  t.deepEqual(notes('FIFO', ...part), [{ [SOLD]: 6 }]);
  t.end();
});

test('goods made come after used ones, and before sold ones', (t) => {
  const made = madePlace('SMOV-1');
  for (const m of METHODS)
    t.deepEqual(
      notes(m, bill(10), out(4), out(3, made), out(3, USED), note(4), note(4)),
      [
        { [USED]: 3, [made]: 1 },
        { [made]: 2, [SOLD]: 2 },
      ]
    );
  t.end();
});

test('a posted note is read as it posted; a new bill puts it back there', (t) => {
  for (const m of METHODS) {
    const parts = new BillParts(m);
    for (const e of [start(), bill(10), out(2, USED, 'a'), out(8, SOLD, 'b')])
      parts.add(e);
    const read = (units: number, issued: [string, number][] = []) =>
      gone(
        parts.add({
          kind: 'note',
          units,
          posted: { issued: new Map(issued), made: 0 },
        })!
      );
    t.deepEqual(read(3), { [SOLD]: 3 });
    t.equal(parts.billed, 7);
    t.deepEqual(gone(parts.add(bill(3))!), { [SOLD]: 3 });
    t.equal(parts.billed, 10);
    t.deepEqual(read(3, [[USED, 1]]), { [USED]: 1, [SOLD]: 2 });
    t.deepEqual(read(3, [[USED, 2]]), { [USED]: 1, [SOLD]: 2 }, 'twice');
  }
  t.end();
});

test('random histories: a note never takes more than is there', (t) => {
  let seed = 348;
  const r = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 2147483648;
  };
  const upTo = (n: number) => 1 + Math.floor(r() * n);
  const wrong = { over: 0, below: 0, count: 0, split: 0, short: 0 };
  let asked = 0;
  for (let k = 0; k < 4000; k++) {
    const method = METHODS[k % 2];
    const n = 1 + upTo(11);
    const events: UnitEvent[] = [start(n)];
    const parts = new BillParts(method);
    parts.add(events[0]);
    const add = (e: UnitEvent) => (events.push(e), parts.add(e));
    const total = () => parts.places().reduce((a, p) => a + p.billed, 0);
    for (let i = 0; i < 12; i++) {
      const here = parts.places().find((p) => p.inStock)?.units ?? 0;
      const open = Math.round(n - total());
      const away = parts
        .places()
        .reduce((a, p) => a + (p.inStock ? 0 : p.billed), 0);
      const x = r();
      if (x < 0.3 && open > 0) add(bill(upTo(open)));
      else if (x < 0.6 && here > 0)
        add(out(upTo(here), [SOLD, USED, '2412'][Math.floor(r() * 3)]));
      else if (away >= 1) {
        const units = upTo(Math.floor(away + 1e-6));
        const was = total();
        const first = Math.floor(r() * units);
        // In two notes, and in one.
        const one = BillParts.of(method, [...events, note(units)]).parts;
        if (first) add(note(first));
        add(note(units - first));
        asked++;
        if (Math.abs(was - total() - units) > 1e-4) wrong.count++;
        const at = (y: BillParts) =>
          y.places().map((p) => Math.round(p.billed * 1e3));
        if (at(one).some((y, j) => Math.abs(y - at(parts)[j]) > 1))
          wrong.split++;
      }
      for (const p of parts.places()) {
        if (p.billed > p.units + 1e-4) wrong.over++;
        if (p.billed < -1e-4) wrong.below++;
      }
    }
    add(bill(Math.round(n - total())));
    if (parts.places().some((p) => Math.abs(p.billed - p.units) > 1e-3))
      wrong.short++;
  }
  t.ok(asked > 3000, `${asked} times notes`);
  t.deepEqual(wrong, { over: 0, below: 0, count: 0, split: 0, short: 0 });
  t.end();
});

test('a posted note whose amount on goods sold is for more than were billed', (t) => {
  for (const m of METHODS) {
    const parts = new BillParts(m);
    for (const e of [start(), bill(10), out(8, USED), out(2)]) parts.add(e);
    const posted = { issued: new Map<string, number>(), made: 0 };
    parts.add({ kind: 'note', units: 2, posted });
    t.notOk(parts.unsure, 'the 2 that were sold');
    parts.add({ kind: 'note', units: 2, posted });
    t.ok(parts.unsure, 'none of those sold has a bill any more');
  }
  t.end();
});

test('the units of a note, from its amounts', (t) => {
  const told = (issued: number, more: Record<string, unknown> = {}) => {
    const to = { account: USED, costCenter: '', project: '' };
    const part = {
      index: 0,
      rated: 5,
      extra: pesa(50000) as Money,
      issued: [{ ...to, amount: pesa(issued) }],
      ...more,
    };
    type Parts = Parameters<typeof unitsTold>[0];
    return unitsTold([part] as unknown as Parts, () => 'a').get('a')!;
  };
  t.deepEqual(
    [[...told(20000).issued.values()], told(20000).unknown],
    [[2], false]
  );
  t.ok(told(60000).unknown, 'more than it is for');
  t.ok(told(20000, { stockUnits: 1 }).unknown, 'and off goods in stock');
  t.end();
});
