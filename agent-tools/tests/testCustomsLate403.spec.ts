/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): what is entered after a return was filed is named just
 * as in a company that imports nothing, whether that return had an import with
 * papers or not, and on whichever day it was recorded. Million đồng; synthetic
 * (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { company, MONTHLY } from './carCompany381';
import { book, declare, slip } from './customsPapers403';
import { Any, closeAll } from './vatCompany287';
import { vatFiledPage } from '../vat/setVatFiled';
import { Company, fileSaid as file } from './vatFiled403';

const VAT = 33;
type Papers = 'none' | 'before' | 'after';
interface Way {
  papers: Papers;
  /** Whether the filed [24a] had the import. */
  filed: boolean;
}
const WAYS: Way[] = [
  { papers: 'before', filed: true },
  { papers: 'before', filed: false },
  { papers: 'after', filed: true },
  { papers: 'after', filed: false },
];

/** What comes in late for July: its own bill, 100 of VAT, is `was`. */
type Late = (
  c: Company,
  was: Any,
  again: (more43: number) => Promise<void>
) => Promise<unknown>;
const bill = (c: Company, vat: number) =>
  c.buy([[vat * 10, 1, '6422']], '2026-07-20');
const LATE: Record<string, { does: Late; named: [number, number] | null }> = {
  nothing: { does: async () => undefined, named: null },
  'a bill': { does: (c) => bill(c, 7), named: [7, 0] },
  'a bill as high as the import': { does: (c) => bill(c, VAT), named: [33, 0] },
  'a debit note': {
    does: (c, was) => c.giveBack(was, 0.4, '2026-07-28'),
    named: [0, 40],
  },
  'its bill cancelled': { does: (_, was) => was.cancel(), named: [0, 100] },
  'a sale': { does: (c) => c.sell(9, '2026-07-21'), named: [0, 9] },
  'a bill, on a second return, and one more': {
    does: async (c, _, again) => {
      await bill(c, 7);
      await again(7);
      await bill(c, 4);
    },
    named: [11, 0],
  },
};

interface Calendar {
  settings: Any;
  july: string;
  next: string;
  recorded: string[];
  later: string;
}
const MONTHS: Calendar = {
  settings: MONTHLY,
  july: '2026-07',
  next: '2026-08',
  // In time, on its last day, and after it.
  recorded: ['2026-08-12', '2026-08-20', '2026-08-25'],
  later: '2026-09-12',
};
const QUARTERS: Calendar = {
  settings: {
    taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
  },
  july: '2026-Q3',
  next: '2026-Q4',
  recorded: ['2026-10-12'],
  later: '2026-11-12',
};

/** What the return after says of July, and July's own once it is recorded. */
async function said(cal: Calendar, on: string, does: Late, way: Way) {
  pinClock(`${on}T03:00:00Z`);
  const c = await company(cal.settings);
  const was = await c.buy([[1000, 1, '6422']], '2026-07-02');
  const papers = async () => {
    const entry = await c.entry('2026-07-10', [
      ['1331', VAT],
      ['33312', -VAT],
    ]);
    const paid = await c.entry('2026-07-10', [
      ['33312', VAT],
      ['1121', -VAT],
    ]);
    const goods = [{ value: VAT * 10, vat: VAT }];
    const d = await declare(c, 1, '2026-07-10', goods);
    await book(c, d, entry);
    await slip(c, d, 'S1', '2026-07-10', VAT, paid);
  };
  if (way.papers === 'before') await papers();
  const f = {
    '40': 0,
    '43': 100 + (way.filed ? VAT : 0),
    ...(way.papers === 'none' ? {} : { '24a': way.filed ? VAT : 0 }),
  };
  const errors: string[] = [];
  const save = async (figures: Record<string, number>, more: Any) => {
    const r = await file(c, cal.july, figures, more);
    if (r.status !== 200) errors.push(JSON.stringify(r.payload));
  };
  await save(f, { filedOn: on });
  pinClock(`${cal.later}T03:00:00Z`);
  if (way.papers === 'after') await papers();
  await does(c, was, (more43) =>
    save(
      { ...f, '43': f['43'] + more43 },
      { kind: 'supplementary', record: 1, filedOn: cal.later }
    )
  );
  const of = async (period: string) =>
    ((await c.read(period)).issue('FILED_LATER')?.periods ?? []).map(
      (x: Any) => [
        x.period,
        Number(x.favour) / 1e6,
        Number(x.against) / 1e6,
        Number(x.other ?? 0) / 1e6,
      ]
    );
  const all = { next: await of(cal.next), own: await of(cal.july), errors };
  await closeAll();
  return all;
}

for (const [name, cal] of Object.entries({
  months: MONTHS,
  quarters: QUARTERS,
}))
  test(`403: entered after filing, with an import, ${name}`, async (t) => {
    for (const on of cal.recorded)
      for (const [what, { does, named }] of Object.entries(LATE)) {
        // All of them on the first day; the other days change only the slips.
        if (on !== MONTHS.recorded[0] && !what.startsWith('a bill, ')) continue;
        const plain = await said(cal, on, does, {
          papers: 'none',
          filed: false,
        });
        t.deepEqual(plain.errors, [], `${on}, ${what}: recorded`);
        t.deepEqual(
          plain.next,
          named ? [[cal.july, ...named, 0]] : [],
          `${on}, ${what}: named without an import`
        );
        for (const way of WAYS)
          t.deepEqual(
            await said(cal, on, does, way),
            plain,
            `${on}, ${what}: the same with papers ${way.papers}, ` +
              `[24a] filed ${way.filed ? 'with' : 'without'} it`
          );
      }
    t.end();
  });

/** From a seed, whole numbers below k; the same ones each time. */
function dice(seed: number) {
  let a = seed * 7919 + 17;
  return (k: number) => {
    a = (a * 48271) % 2147483647;
    return Math.floor((a / 2147483647) * k);
  };
}
const PERIODS = ['2026-07', '2026-08', '2026-09', '2026-10'];
const DAYS = ['12', '20', '25'];

/**
 * Four months of a company that enters bills, debit notes and sales late, files
 * what the page asks, and makes a return again now and then. With `imports`
 * it also has imports with papers, in time, late, or left out of [24a]: what
 * is said of everything else has to be the same.
 */
async function months(seed: number, imports: boolean) {
  const next = dice(seed);
  const own = dice(seed + 5000);
  const says: string[] = [];
  const errors: string[] = [];
  pinClock('2026-08-01T03:00:00Z');
  const c = await company(MONTHLY);
  const last: { f: Record<string, number>; record: number }[] = [];
  const bills: Any[] = [];
  const papers: { at: number; give: () => Promise<void> }[] = [];
  let records = 0;
  let n = 0;
  const later = async (period: string) =>
    ((await c.read(period)).issue('FILED_LATER')?.periods ?? []).map(
      (x: Any) => ({
        period: x.period,
        net: (Number(x.favour) - Number(x.against)) / 1e6,
        other: Number(x.other ?? 0) / 1e6,
      })
    );
  const save = async (k: number, given: Record<string, number>, more: Any) => {
    const { asks } = ((await vatFiledPage(c.fyo, PERIODS[k])) as Any).now;
    const f = { ...given };
    // What it is asked for since and did not have: 0.
    for (const line of ['37', '38']) if (Number(asks[line] ?? 0)) f[line] ??= 0;
    const r = await file(c, PERIODS[k], f, more);
    if (r.status !== 200) errors.push(JSON.stringify(r.payload));
    records += 1;
    last[k] = { f, record: records };
  };
  for (let k = 0; k < PERIODS.length; k++) {
    const month = PERIODS[k];
    bills[k] = await c.buy([[1000, 1, '6422']], `${month}-02`);
    let claimed = 0;
    for (let i = imports ? own(3) : 0; i > 0; i--) {
      const vat = [7, 10, 33][own(3)];
      const day = `${month}-1${own(9)}`;
      const no = ++n;
      const entry = await c.entry(day, [
        ['1331', vat],
        ['33312', -vat],
      ]);
      const paid = await c.entry(day, [
        ['33312', vat],
        ['1121', -vat],
      ]);
      papers.push({
        at: k + own(2),
        give: async () => {
          const d = await declare(c, no, day, [{ value: vat * 10, vat }]);
          await book(c, d, entry);
          await slip(c, d, `S${no}`, day, vat, paid);
        },
      });
      if (own(3)) claimed += vat;
    }
    const on = `2026-${String(k + 8).padStart(2, '0')}-${DAYS[next(3)]}`;
    pinClock(`${on}T03:00:00Z`);
    for (const x of papers.filter((x) => x.at === k)) await x.give();
    for (let i = k ? next(3) : 0; i > 0; i--) {
      const j = next(k);
      const vat = [7, 10, 33, 4][next(4)];
      const what = next(4);
      const day = `${PERIODS[j]}-2${next(8)}`;
      if (what === 3) await c.sell(vat, day);
      else if (what === 2) await c.giveBack(bills[j], vat / 100, day);
      else await c.buy([[vat * 10, 1, '6422']], day);
    }
    if (k && !next(3)) {
      const j = next(k);
      const its = (await later(PERIODS[j])).find(
        (x: Any) => x.period === PERIODS[j]
      );
      if (its?.net) {
        const { f, record } = last[j];
        const again = { ...f, '43': f['43'] + its.net };
        await save(j, again, { kind: 'supplementary', record, filedOn: on });
      }
    }
    says.push(`${month}: ${JSON.stringify(await later(month))}`);
    const { asks } = ((await vatFiledPage(c.fyo, month)) as Any).now;
    const ask = (line: string) => Number(asks[line] ?? 0) / 1e6;
    const before = k ? last[k - 1].f['43'] : 0;
    const f = {
      '40': 0,
      '43': before + 100 + claimed + ask('38') - ask('37'),
      ...(imports ? { '24a': claimed } : {}),
      ...(ask('38') ? { '38': ask('38') } : {}),
      ...(ask('37') ? { '37': ask('37') } : {}),
    };
    await save(k, f, { filedOn: on });
    if (on.endsWith('12') && next(2)) {
      // One more bill, and the return sent again, by its last day.
      const day = on.replace(/12$/, '18');
      pinClock(`${day}T03:00:00Z`);
      const vat = [7, 10, 33][next(3)];
      await c.buy([[vat * 10, 1, '6422']], `${month}-28`);
      const { record } = last[k];
      const again = { ...f, '43': f['43'] + vat };
      await save(k, again, { kind: 'resent', record, filedOn: day });
    }
  }
  await closeAll();
  return { says, errors };
}

// More of them, or one by its number: LATE=<from>-<to>. In the five after the
// first six a return is made again with the [38] it had, after more was named.
const { LATE: asked } = process.env;
const [from, to] = (asked ?? '0-6').split('-').map(Number);
const seeds = Array.from({ length: to - from }, (_, k) => from + k);
if (!asked) seeds.push(1155, 1665, 1727, 2126, 2167);
for (const seed of seeds)
  test(`403: late entries beside imports, company ${seed}`, async (t) => {
    const plain = await months(seed, false);
    t.deepEqual(plain.errors, [], 'recorded');
    t.deepEqual(await months(seed, true), plain, 'the same with imports');
    t.end();
  });
