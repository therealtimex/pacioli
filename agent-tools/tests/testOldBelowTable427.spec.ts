/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 427: [22] after a month from before the update that has VAT on an
 * account below 33311. Worked out by hand from form 01/GTGT, by how October
 * was filed; amounts in thousands. Synthetic companies.
 */
import test from 'tape';
import { company } from './below33311Company427';
import { file } from './vatFiled403';
import { Any, closeAll } from './vatCompany287';
import { at, belowAt } from './vatReturnMoment';

/** Updated on 26 November: October's return was the last to be filed. */
const BEFORE = '2026-11-25T03:00:00.000Z';
const UPDATE = '2026-11-26T03:00:00.000Z';
const thousand = (x: unknown) => (x === null ? null : Number(x) / 1000);

/** October: bills, sales on 33311, below it; by the return with or without. */
const OCTOBER = {
  // A credit either way.
  K: { rows: [8, 5, 1], with: [0, 200], without: [0, 300] },
  // Tax to pay with it, a credit without it.
  E: { rows: [5.5, 5, 1], with: [50, 0], without: [0, 50] },
  // Tax to pay either way.
  T: { rows: [0, 5, 1], with: [600, 0], without: [500, 0] },
} as const;
/** What is missing without it: to pay for October, and [37] once found. */
const MISSING = { K: [0, 100], E: [50, 50], T: [100, 0] } as const;
type Cell = keyof typeof OCTOBER;
/** A month's line in the calendar, by its [40] and [43]. */
const own = (period: string, [v40, v43]: readonly number[]) =>
  v40 ? ['obligations', period, v40, null] : ['credits', period, -v43, null];

const missingIn = (r: Any) => {
  const its = r.issues
    .find((i: Any) => i.code === 'FILED_LATER')
    ?.periods.find((x: Any) => x.period === '2026-10')?.below33311;
  return its ? [thousand(its.toPay), thousand(its.in37)] : null;
};

async function begin(cell: Cell, more = async (_: Any) => {}) {
  const c = (await company()) as Any;
  const [bills, main, below] = OCTOBER[cell].rows;
  await at(BEFORE, async () => {
    if (bills) await c.bill('2026-10-05', bills);
    await c.sale('2026-10-06', main, 'Chính');
    await c.sale('2026-10-07', below, 'Dưới');
    await more(c);
    // 600 more to carry on.
    await c.bill('2026-11-05', 9);
    await c.sale('2026-11-06', 3, 'Chính');
  });
  await c.update();
  await belowAt(c.fyo, UPDATE);
  const lines = async (period: string) => {
    const r = await c.read('get_vat_return', { period });
    const of = (id: string) =>
      thousand(r.indicators.find((i: Any) => i.id === id).value);
    return {
      v22: of('22'),
      v40: of('40'),
      v43: of('43'),
      asks: r.notFilled.find((n: Any) => n.below33311)?.period ?? null,
      missing: missingIn(r),
    };
  };
  const record = async (
    period: string,
    [v40, v43, v37, v38]: readonly number[],
    more = {}
  ) => {
    const out = (await file(
      c,
      period,
      {
        ...{ '40': v40 / 1000, '43': v43 / 1000 },
        ...{ '37': (v37 ?? 0) / 1000, '38': (v38 ?? 0) / 1000 },
      },
      more
    )) as Any;
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  };
  const calendar = async (asOf: string) => {
    const r = await c.read('get_tax_calendar', { asOf, horizon: '13weeks' });
    return Object.entries(r).flatMap(([list, all]) =>
      Array.isArray(all)
        ? all
            .filter((o: Any) => /^vn-vat/.test(String(o?.id)))
            .map((o: Any) => [
              list,
              o.id.replace('vn-vat-', ''),
              thousand(o.amount ?? null),
              /return filed for (\S+),/.exec(o.fact ?? '')?.[1] ?? null,
            ])
            // What is still missing first, whichever is due first.
            .sort(
              (a, b) =>
                Number(/supp/.test(String(b[1]))) -
                Number(/supp/.test(String(a[1])))
            )
        : []
    );
  };
  return { ...c, lines, record, calendar };
}

for (const cell of Object.keys(OCTOBER) as Cell[]) {
  const oct = OCTOBER[cell];
  test(`${cell}: nothing recorded`, async (t) => {
    const c = await begin(cell);
    const { v22, v40, v43, asks, missing } = await c.lines('2026-10');
    t.deepEqual(
      [v22, v40, v43, asks, missing],
      [0, ...oct.with, null, null],
      'as always'
    );
    for (const period of ['2026-11', '2026-12'])
      t.deepEqual(
        await c.lines(period),
        { v22: null, v40: null, v43: null, asks: '2026-10', missing: null },
        `${period} asks for the old one`
      );
    const october = own('2026-10', oct.with);
    t.deepEqual(await c.calendar('2026-12-05'), [
      october,
      ['unknown', '2026-11', null, '2026-10'],
    ]);
    t.deepEqual(
      await c.calendar('2027-01-05'),
      [october, ['unknown', '2026-12', null, '2026-10']],
      'one line asks'
    );
    t.end();
  });

  for (const how of ['with', 'without'] as const)
    test(`${cell}, filed ${how} it`, async (t) => {
      const right = oct[how][1];
      const c = await begin(cell);
      await c.record('2026-10', oct[how]);
      const nov = await c.lines('2026-11');
      t.deepEqual([nov.v22, nov.v43, nov.asks], [right, right + 600, null]);
      const missing = how === 'without' ? MISSING[cell] : null;
      // As long as [37] is to come, only the return right before says it.
      const isOpen = !!missing?.[1];
      const made = await c.lines('2026-12');
      t.deepEqual(
        [made.v22, made.asks],
        isOpen ? [null, '2026-11'] : [right + 600, null],
        'December, without a record of November'
      );
      t.deepEqual(nov.missing, missing, 'what is missing, in November');
      t.deepEqual((await c.lines('2026-10')).missing, missing, 'in October');
      const known = [
        ...(missing?.[0]
          ? [['obligations', '2026-10-supplementary', missing[0], null]]
          : []),
        own('2026-10', oct[how]),
        own('2026-11', [0, right + 600]),
      ];
      t.deepEqual(await c.calendar('2026-11-28'), known, 'the calendar');
      for (const day of ['2026-12-05', '2027-01-05'])
        t.deepEqual(await c.calendar(day), [
          ...known,
          ...(isOpen
            ? [['unknown', '2026-12', null, '2026-11']]
            : (day < '2027' ? ['2026-12'] : ['2026-12', '2027-01']).map((p) =>
                own(p, [0, right + 600])
              )),
        ]);
      await c.record('2026-11', [0, right + 600]);
      const dec = await c.lines('2026-12');
      t.deepEqual([dec.v22, dec.asks], [right + 600, null]);
      t.deepEqual(await c.calendar('2027-01-05'), [
        ...known,
        own('2026-12', [0, right + 600]),
        isOpen
          ? ['unknown', '2027-01', null, '2026-12']
          : own('2027-01', [0, right + 600]),
      ]);
      t.end();
    });
}

test('close', closeAll);
