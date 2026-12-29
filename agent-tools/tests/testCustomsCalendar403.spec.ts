/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): the tax calendar counts declared imports as the VAT
 * return does, by their slips. Million đồng; synthetic (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { taxCalendar } from '../finance/taxCalendar';
import { company, MONTHLY } from './carCompany381';
import { imported } from './customsPapers403';
import { Any, closeAll } from './vatCompany287';
import { Company, file } from './vatFiled403';

pinClock('2026-11-05T03:00:00Z');

const read = async (c: Company, asOf: string) => {
  const r = JSON.parse(
    JSON.stringify(
      await taxCalendar(
        { fyo: c.fyo } as Any,
        { horizon: '13weeks', asOf } as Any
      )
    )
  );
  const vat = r.obligations.filter((o: Any) => o.id.startsWith('vn-vat-'));
  const tie = r.ties.find((x: Any) => x.queue === 'vn-vat');
  return {
    of: Object.fromEntries(
      vat.map((o: Any) => [o.id.slice(7), Number(o.amount) / 1e6])
    ),
    ties: tie?.ties,
    left: Number(tie?.importVat ?? 0) / 1e6,
    asks: vat.map((o: Any) => o.ask).filter(Boolean),
  };
};
type Case = {
  about: string;
  sales: [number, string][];
  /** VAT, cleared and booked, paid. */
  import: [number, string, string | null];
  filed?: Record<string, number>;
  /** By the day it is read: the periods, what is on 1331 and in none. */
  want: Record<string, [Record<string, number>, number]>;
  names?: true;
};
const CASES: Case[] = [
  {
    about: 'cleared and paid in one month',
    sales: [[50, '2026-10-20']],
    import: [33, '2026-10-05', '2026-10-05'],
    want: {
      '2026-10-25': [{ '2026-10': 17 }, 0],
      '2026-11-05': [{ '2026-10': 17 }, 0],
    },
  },
  {
    about: 'paid in the next month',
    sales: [
      [50, '2026-09-20'],
      [40, '2026-10-20'],
    ],
    import: [33, '2026-09-28', '2026-10-05'],
    want: {
      '2026-09-30': [{ '2026-09': 50 }, 33],
      '2026-10-25': [{ '2026-09': 50, '2026-10': 7 }, 0],
      '2026-11-05': [{ '2026-09': 50, '2026-10': 7 }, 0],
    },
  },
  {
    about: 'paid later in the month',
    sales: [[50, '2026-10-02']],
    import: [33, '2026-10-05', '2026-10-28'],
    want: {
      '2026-10-10': [{ '2026-10': 50 }, 33],
      '2026-11-05': [{ '2026-10': 17 }, 0],
    },
  },
  {
    about: 'not paid',
    sales: [[50, '2026-10-20']],
    import: [33, '2026-10-05', null],
    want: {
      '2026-10-25': [{ '2026-10': 50 }, 33],
      '2026-11-05': [{ '2026-10': 50 }, 33],
    },
  },
  {
    about: 'the return was due and isn’t recorded',
    sales: [
      [50, '2026-08-20'],
      [50, '2026-10-20'],
    ],
    import: [60, '2026-08-05', '2026-08-05'],
    want: { '2026-11-05': [{ '2026-08': 50, '2026-10': 50 }, 60] },
  },
  {
    about: 'recorded with it',
    sales: [
      [50, '2026-08-20'],
      [50, '2026-10-20'],
    ],
    import: [60, '2026-08-05', '2026-08-05'],
    filed: { '40': 0, '43': 10, '24a': 60 },
    want: {
      '2026-10-25': [{ '2026-10': 40 }, 0],
      '2026-11-05': [{ '2026-10': 40 }, 0],
    },
  },
  {
    about: 'recorded without it',
    sales: [
      [50, '2026-08-20'],
      [50, '2026-10-20'],
    ],
    import: [60, '2026-08-05', '2026-08-05'],
    filed: { '40': 50, '43': 0, '24a': 0 },
    want: {
      '2026-11-05': [{ '2026-08': 50, '2026-09': 0, '2026-10': 50 }, 60],
    },
    // Issue 455: it is in no filed return, so it is named for [38].
    names: true,
  },
];

const NAMED = [
  [
    'This is without 60000000.00 named for [38] of the return. Show it to your accountant before you file and pay.',
  ],
  [
    'First file the return for 2026-09 and record it as it was filed: what is named for [38] there goes on that return, not on this one too. Is it filed already, without that? Record it and look here again. This amount can change then.',
  ],
];

test('403: the calendar has declared imports as the return does', async (t) => {
  for (const x of CASES) {
    const c = await company(MONTHLY);
    for (const [vat, day] of x.sales) await c.sell(vat, day);
    const [vat, day, paidOn] = x.import;
    await imported(c, 1, day, vat, paidOn);
    if (x.filed) t.equal((await file(c, '2026-08', x.filed)).status, 200);
    for (const [asOf, [of, left]] of Object.entries(x.want)) {
      const r = await read(c, asOf);
      t.deepEqual(r.of, of, `${x.about}, ${asOf}`);
      t.deepEqual(
        [r.ties, r.left, r.asks],
        [true, left, x.names ? NAMED : []],
        'and it ties'
      );
    }
    const last = x.want['2026-11-05'][0];
    const { line } = await c.read('2026-10');
    t.equal(line('40'), last['2026-10'], 'October’s return says the same');
    await closeAll();
  }
  t.end();
});

test('403: it ties after a later return had a slip that was left out', async (t) => {
  const c = await company(MONTHLY);
  for (const m of ['08', '09', '10']) await c.sell(50, `2026-${m}-20`);
  await imported(c, 1, '2026-08-05', 10);
  const none = { '43': 0, '24a': 0 };
  t.equal((await file(c, '2026-08', { ...none, '40': 50 })).status, 200);
  let r = await read(c, '2026-10-05');
  t.deepEqual([r.ties, r.left], [true, 10], 'left out: on 1331 only');
  const with38 = { ...none, '38': 10, '40': 40 };
  t.equal((await file(c, '2026-09', with38)).status, 200);
  r = await read(c, '2026-11-05');
  t.deepEqual(r.of, { '2026-08': 50, '2026-09': 40, '2026-10': 50 });
  t.deepEqual([r.ties, r.left], [true, 0], 'in [38] of September');
  await closeAll();
  t.end();
});
