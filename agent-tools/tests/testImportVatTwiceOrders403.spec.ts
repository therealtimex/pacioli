/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: periods that are filed again in any order, in random companies.
 * In 2027, so that all that they file has been filed. Amounts in million đồng.
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { vatFiledPage } from '../vat/setVatFiled';
import { company, MONTHLY } from './carCompany381';
import { importOf, Kind, KINDS, M, named } from './importTwice403';
import { Any, closeAll } from './vatCompany287';
import { file } from './vatFiled403';

pinClock('2027-07-15T03:00:00Z');

/** The same numbers every time. */
const dice = (seed: number) => {
  let x = seed;
  return (n: number) => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return Math.floor((x / 2147483648) * n);
  };
};

/**
 * Two periods with an import in the first one, each filed again in any order,
 * with a late bill or without, as the page asks. Nothing is to pay
 * anywhere. So what the third period is told, [38] less [37], is what the books
 * have beyond [43] of the second one's first return, which its [22] goes by.
 */
const EVENTS = ['one', 'two', 'bill one', 'bill two', 'import'] as const;
type Event = typeof EVENTS[number];
const TIMES = {
  months: {
    filing: MONTHLY,
    periods: ['2026-07', '2026-08', '2026-09', '2026-10'],
    days: ['2026-07-10', '2026-08-10'],
  },
  quarters: {
    filing: {
      taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
    },
    periods: ['2026-Q3', '2026-Q4', '2027-Q1', '2027-Q2'],
    days: ['2026-08-10', '2026-11-10'],
  },
};

async function inOrder(
  t: test.Test,
  of: keyof typeof TIMES,
  kind: Kind,
  /** The import is on the first return, or left out of it. */
  had: boolean,
  events: Event[],
  /** Filed again, it has the [37] or [38] of its first one, asked or not. */
  keeps: boolean
) {
  const { filing, periods, days } = TIMES[of];
  const about = [
    of,
    kind,
    had ? 'had' : 'left out',
    keeps ? 'keeps' : 'as asked',
    ...events,
  ].join(', ');
  const c = await company(filing);
  await c.buy([[1000, 1, '6422']], days[0]);
  const its = await importOf(c, kind, 1, days[0]);
  let [credit, inBooks] = [110, 10];
  const last: Record<string, number> = {};
  const first: Record<string, number> = {};
  let record = 0;
  let day = 1;
  let imports = 1;
  const save = async (k: number) => {
    const page = (await vatFiledPage(c.fyo, periods[k])) as Any;
    const asked = (line: string) => {
      const now = Number(page.now.asks[line] ?? 0) / M;
      const was = (first[`${k} ${line}`] ??= now);
      // Another import since can take its place: then only what is asked.
      return keeps && !now && imports === 1 ? was : now;
    };
    const [in37, in38] = [asked('37'), asked('38')];
    // Its own [24a] as the books have it; what was left out stays so.
    const own = Number(page.now.own24a ?? 0) / M;
    const v24a = k ? 0 : last[0] === undefined && !had ? 0 : inBooks;
    const net = Number(page.now.net) / M + own - v24a + in37 - in38;
    const r = await file(
      c,
      periods[k],
      {
        '40': Math.max(net, 0),
        '43': Math.max(-net, 0),
        '24a': v24a,
        ...(in37 ? { '37': in37 } : {}),
        ...(in38 ? { '38': in38 } : {}),
      },
      last[k]
        ? {
            kind: 'supplementary',
            record: last[k],
            filedOn: `2027-06-${String((day += 1)).padStart(2, '0')}`,
          }
        : {}
    );
    if (r.status !== 200)
      t.fail(`${about}: ${periods[k]} ${String(r.payload?.error)}`);
    last[k] = record += 1;
    return -net;
  };
  await save(0);
  if (had) {
    await its.cancel();
    [credit, inBooks] = [100, 0];
  }
  const first43 = await save(1);
  for (const e of events)
    if (e === 'one') await save(0);
    else if (e === 'two') await save(1);
    else if (e === 'import') {
      // Another import of the first period, paid and entered late. With papers
      // Pacioli asks first which of the two the filed return had.
      if (kind === 'declared') continue;
      await importOf(c, kind, (imports += 1), days[0]);
      credit += 10;
      inBooks += 10;
    } else {
      const k = e === 'bill one' ? 0 : 1;
      await c.buy([[k ? 50 : 30, 1, '6422']], days[k]);
      credit += k ? 5 : 3;
    }
  const third = await named(c, periods[2]);
  t.equal(third.all, credit - first43, `${about}: ${third.words}`);
  await save(2);
  const { all, words } = await named(c, periods[3]);
  t.equal(all, 0, `${about}, and the period after: ${words}`);
  await closeAll();
}

/** More of them: ORDERS=100-200. */
const [low, high] = (process.env.ORDERS ?? '0-12').split('-').map(Number);
test('403 twice: filed again in any order, as the page asks', async (t) => {
  for (let seed = low; seed < high; seed++) {
    const roll = dice(seed * 7919 + 1);
    for (let k = 0; k < 5; k++) roll(2);
    const events = Array.from({ length: 1 + roll(5) }, () => {
      return EVENTS[roll(EVENTS.length)];
    });
    const of = roll(3) ? 'months' : 'quarters';
    await inOrder(t, of, KINDS[roll(2)], !!roll(2), events, !!roll(2));
  }
  // The second one again after the first: found by finance-architect.
  for (const kind of KINDS)
    for (const had of [true, false])
      for (const events of [
        ['one', 'bill two', 'two'],
        ['one', 'bill two', 'two', 'bill one', 'one'],
        ['bill two', 'two', 'one', 'two'],
      ] as Event[][])
        for (const keeps of [false, true])
          await inOrder(t, 'months', kind, had, events, keeps);
  t.end();
});
