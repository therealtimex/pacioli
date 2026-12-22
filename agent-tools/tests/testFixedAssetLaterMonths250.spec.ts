/**
 * Task fa5 (#250): what an asset still needs in a month when depreciation
 * for it is dated later (models/fixedAssets depreciationDue).
 *
 * `due` counts what is dated up to the month's end; `missing` is what the
 * month can still take without passing the schedule at the end of any later
 * month that holds an entry. A later month's own depreciation leaves the
 * month missing; a catch-up that already includes it doesn't.
 *
 * - T: every row of the plan's table, drafts, posted entries and matches.
 * - E: the end of the life, a residual value, rounding.
 * - S: what drafting skips; `except`.
 *
 * One synthetic Vietnamese company; every asset is on its own, 1,000,000 a
 * month from 1 March 2026 unless said (shared rule 9).
 */
import test from 'tape';
import {
  assetMatchBook,
  depreciationDue,
  fixedAssets,
} from 'models/fixedAssets/fixedAssets';
import { coveredLaterWords } from 'models/fixedAssets/laterDepreciationWords';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { Any, byHand, fa3Company } from './fa3Company';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let c: Awaited<ReturnType<typeof fa3Company>>;

const newAsset = (code: string, extra: Any = {}) =>
  c.write('create_fixed_asset', {
    code,
    name: `Máy thử ${code}`,
    inServiceDate: '2026-03-01',
    cost: '60000000',
    usefulLifeMonths: 60,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
    ...extra,
  });
/** Un-books `amount` of the asset's depreciation. */
const reversal = (amount: string, asset: string) => [
  { account: '2141', debit: amount, fixedAsset: asset },
  { account: '6422', credit: amount, fixedAsset: asset },
];
const dispose = async (asset: string, date: string) =>
  (
    await c.write('create_draft_asset_disposal', {
      asset,
      date,
      gainAccount: '711',
      lossAccount: '811',
    })
  ).journalEntry.name as string;

async function dueOf(code: string, date: string, except?: string) {
  const asset = (await fixedAssets(fyo)).find((a) => a.name === code)!;
  return depreciationDue(fyo, asset, date, await assetMatchBook(fyo), except);
}
/** [due, missing] and the later entries' [date, amount, state]. */
async function figures(code: string, date: string, except?: string) {
  const d = await dueOf(code, date, except);
  return {
    due: d.due.float,
    missing: d.missing.float,
    later: d.later.map((e) => [
      e.date,
      e.amount.float,
      e.match ? 'match' : e.submitted ? 'posted' : 'draft',
    ]),
  };
}

test('setup: the company, and an asset brought in with an opening', async () => {
  c = await fa3Company(fyo, 'fa5t');
  await c.je('2026-01-02', [
    { account: '2111', debit: '60000000' },
    { account: '1121-07', credit: '60000000' },
  ]);
  await c.je('2026-02-28', byHand('2000000'));
  await newAsset('TS-OPEN', {
    inServiceDate: '2026-01-01',
    openingDate: '2026-02-28',
    openingAccumulatedDepreciation: '2000000',
    remainingLifeMonths: 58,
  });
});

/* ------------------------------------------------------------------ */
/* T: the plan's table                                                  */
/* ------------------------------------------------------------------ */
const M = 1000000;
type Case = {
  what: string;
  code: string;
  setup: (code: string) => Promise<unknown>;
  ask?: string;
  due: number;
  missing: number;
  later: [string, number, 'posted' | 'draft' | 'match'][];
};
const cases: Case[] = [
  {
    what: 'nothing later: missing is due',
    code: 'T-NONE',
    setup: async () => undefined,
    due: M,
    missing: M,
    later: [],
  },
  {
    what: 'April and May waiting as drafts: March is still missing',
    code: 'T-AHEAD',
    setup: async (a) => {
      await c.draft('2026-04-30', byHand('1000000', a));
      await c.draft('2026-05-31', byHand('1000000', a));
    },
    due: M,
    missing: M,
    later: [
      ['2026-04-30', M, 'draft'],
      ['2026-05-31', M, 'draft'],
    ],
  },
  {
    what: 'April posted alone: March is still missing',
    code: 'T-POSTED',
    setup: (a) => c.je('2026-04-30', byHand('1000000', a)),
    due: M,
    missing: M,
    later: [['2026-04-30', M, 'posted']],
  },
  {
    what: "April's depreciation dated the 15th is April's",
    code: 'T-MID',
    setup: (a) => c.je('2026-04-15', byHand('1000000', a)),
    due: M,
    missing: M,
    later: [['2026-04-15', M, 'posted']],
  },
  {
    what: 'April matched by a person: March is still missing',
    code: 'T-MATCH',
    setup: async (a) => {
      const e = await c.je('2026-04-30', byHand('1000000'));
      await c.match('2026-04-30', e, a);
    },
    due: M,
    missing: M,
    later: [['2026-04-30', M, 'match']],
  },
  {
    what: 'April a catch-up of both months: March needs nothing',
    code: 'T-CATCH',
    setup: (a) => c.draft('2026-04-30', byHand('2000000', a)),
    due: M,
    missing: 0,
    later: [['2026-04-30', 2 * M, 'draft']],
  },
  {
    what: 'April a partial catch-up: the rest is missing',
    code: 'T-PART',
    setup: (a) => c.je('2026-04-30', byHand('1400000', a)),
    due: M,
    missing: 600000,
    later: [['2026-04-30', 1.4 * M, 'posted']],
  },
  {
    what: 'April caught up, May missing, June booked: May is the gap, not March',
    code: 'T-GAPMAY',
    setup: async (a) => {
      await c.je('2026-04-30', byHand('2000000', a));
      await c.je('2026-06-30', byHand('1000000', a));
    },
    due: M,
    missing: 0,
    later: [
      ['2026-04-30', 2 * M, 'posted'],
      ['2026-06-30', M, 'posted'],
    ],
  },
  {
    what: 'April its own month, May the catch-up: March needs nothing',
    code: 'T-CATCHMAY',
    setup: async (a) => {
      await c.je('2026-04-30', byHand('1000000', a));
      await c.je('2026-05-31', byHand('2000000', a));
    },
    due: M,
    missing: 0,
    later: [
      ['2026-04-30', M, 'posted'],
      ['2026-05-31', 2 * M, 'posted'],
    ],
  },
  {
    what: 'March booked and reversed in April: March needs nothing more',
    code: 'T-REV',
    setup: async (a) => {
      await c.je('2026-03-31', byHand('1000000', a));
      await c.je('2026-04-15', reversal('1000000', a));
    },
    due: 0,
    missing: 0,
    later: [['2026-04-15', -M, 'posted']],
  },
  {
    what: "April asked, March's reversal dated May: April's month only",
    code: 'T-REVMAY',
    setup: async (a) => {
      await c.je('2026-03-31', byHand('1000000', a));
      await c.je('2026-05-15', reversal('1000000', a));
    },
    ask: '2026-04-30',
    due: M,
    missing: M,
    later: [['2026-05-15', -M, 'posted']],
  },
  {
    what: 'April booked by mistake and reversed: March is still missing',
    code: 'T-UNDONE',
    setup: async (a) => {
      await c.je('2026-04-10', byHand('1000000', a));
      await c.je('2026-04-30', reversal('1000000', a));
    },
    due: M,
    missing: M,
    later: [
      ['2026-04-10', M, 'posted'],
      ['2026-04-30', -M, 'posted'],
    ],
  },
  {
    what: "part booked by hand on the month's last day: counted, not later",
    code: 'T-SAMEDAY',
    setup: (a) => c.je('2026-03-31', byHand('400000', a)),
    due: 600000,
    missing: 600000,
    later: [],
  },
  {
    what: "more booked later than its schedule: March can't take any",
    code: 'T-OVER',
    setup: (a) => c.je('2026-04-30', byHand('2500000', a)),
    due: M,
    missing: -500000,
    later: [['2026-04-30', 2.5 * M, 'posted']],
  },
  {
    what: "a lapsed match counts nowhere: April's entry cancelled",
    code: 'T-LAPSED',
    setup: async (a) => {
      const e = await c.je('2026-04-30', byHand('1000000'));
      await c.match('2026-04-30', e, a);
      await c.cancel(e);
    },
    due: M,
    missing: M,
    later: [],
  },
  {
    what: 'a disposal DRAFT on 15 April with its catch-up: March is in it',
    code: 'T-DISPDRAFT',
    setup: (a) => dispose(a, '2026-04-15'),
    due: M,
    missing: 0,
    later: [['2026-04-15', 1.5 * M, 'draft']],
  },
  {
    what: 'a disposal POSTED on 15 April with its catch-up: March is in it',
    code: 'T-DISPPOST',
    setup: async (a) => c.post(await dispose(a, '2026-04-15')),
    due: M,
    missing: 0,
    later: [['2026-04-15', 1.5 * M, 'posted']],
  },
  {
    what: 'March cancelled after a posted disposal: March is missing',
    code: 'T-DISPGAP',
    setup: async (a) => {
      const march = await c.je('2026-03-31', byHand('1000000', a));
      await c.post(await dispose(a, '2026-04-15'));
      await c.cancel(march);
    },
    due: M,
    missing: M,
    later: [['2026-04-15', 0.5 * M, 'posted']],
  },
];
for (const k of cases)
  test(`T: ${k.what}`, async (t) => {
    await newAsset(k.code);
    await k.setup(k.code);
    t.deepEqual(
      await figures(k.code, k.ask ?? '2026-03-31'),
      { due: k.due, missing: k.missing, later: k.later },
      `${k.code}: due ${k.due}, missing ${k.missing}`
    );
  });

test('T: a later disposal is named with its state; none when nothing is disposed', async (t) => {
  const of = async (code: string) => {
    const d = (await dueOf(code, '2026-03-31')).laterDisposal;
    return d && [d.date, d.submitted];
  };
  t.deepEqual(
    [
      await of('T-DISPDRAFT'),
      await of('T-DISPPOST'),
      await of('T-DISPGAP'),
      await of('T-CATCH'),
    ],
    [['2026-04-15', false], ['2026-04-15', true], ['2026-04-15', true], null],
    'a draft, a posted one, and none'
  );
});

test('T: an opening counts in full; the month after it with April booked is missing', async (t) => {
  t.deepEqual(
    await figures('TS-OPEN', '2026-03-31'),
    { due: M, missing: M, later: [] },
    'the opening 2,000,000 is in both sides'
  );
  await c.je('2026-04-30', byHand('1000000', 'TS-OPEN'));
  t.deepEqual(
    await figures('TS-OPEN', '2026-03-31'),
    { due: M, missing: M, later: [['2026-04-30', M, 'posted']] },
    'April booked: March still missing'
  );
  await c.je('2026-05-31', byHand('2000000', 'TS-OPEN'));
  t.equal(
    (await figures('TS-OPEN', '2026-03-31')).missing,
    0,
    'May caught it up: nothing missing'
  );
});

/* ------------------------------------------------------------------ */
/* E: the end of the life                                               */
/* ------------------------------------------------------------------ */
test('E: after the last month the schedule is flat, short of the residual value', async (t) => {
  // 10,000,000 less 1,000,000 over March, April and May: 3,000,000 a month.
  const short = {
    cost: '10000000',
    residualValue: '1000000',
    usefulLifeMonths: 3,
  };
  for (const [code, amount, missing] of [
    ['E-FULL', '3000000', 0],
    ['E-PART', '1200000', 1800000],
  ] as const) {
    await newAsset(code, short);
    await c.je('2026-03-31', byHand('3000000', code));
    await c.je('2026-04-30', byHand('3000000', code));
    await c.je('2026-07-31', byHand(amount, code));
    const f = await figures(code, '2026-05-31');
    t.deepEqual(
      [f.due, f.missing],
      [3 * M, missing],
      `${code}: ${amount} booked in July, after the life: May still takes ${missing}`
    );
  }
  await newAsset('E-LAST', short);
  await c.je('2026-05-31', byHand('3000000', 'E-LAST'));
  t.deepEqual(
    [
      await figures('E-LAST', '2026-03-31'),
      await figures('E-LAST', '2026-04-30'),
    ].map((f) => [f.due, f.missing]),
    [
      [3 * M, 3 * M],
      [6 * M, 6 * M],
    ],
    'the last month booked alone: the months before it are still missing'
  );
});

test('E: rounding: the parts add up to the cost', async (t) => {
  // 10,000,000 over 3 months: 3,333,333, then 3,333,334, then 3,333,333.
  await newAsset('E-ROUND', { cost: '10000000', usefulLifeMonths: 3 });
  await c.je('2026-04-30', byHand('3333334', 'E-ROUND'));
  await c.je('2026-05-31', byHand('3333333', 'E-ROUND'));
  t.equal(
    (await figures('E-ROUND', '2026-03-31')).missing,
    3333333,
    'exactly what March is'
  );
});

/* ------------------------------------------------------------------ */
/* S: skips, an entry left out, an entry that nets to nothing           */
/* ------------------------------------------------------------------ */
test('S: what drafting skips, with why, no figures, and the entries dated later', async (t) => {
  const of = async (code: string, date: string) => {
    const d = await dueOf(code, date);
    return [
      d.skip?.reason ?? null,
      d.due.float,
      d.missing.float,
      d.later.length,
    ];
  };
  t.deepEqual(
    [
      await of('T-AHEAD', '2026-02-28'),
      await of('TS-OPEN', '2026-02-28'),
      await of('T-DISPPOST', '2026-04-30'),
      await of('T-DISPDRAFT', '2026-04-30'),
    ],
    [
      ['notInService', 0, 0, 2],
      ['openingCovers', 0, 0, 2],
      ['disposed', 0, 0, 0],
      ['disposalDrafted', 0, 0, 0],
    ],
    'before its service, on its opening date, after a posted disposal, after a drafted one'
  );
});

test("S: put in use on the month's last day: that day is due", async (t) => {
  await newAsset('S-LASTDAY', { inServiceDate: '2026-03-31' });
  // 1,000,000 for one day of 31.
  t.deepEqual(
    await figures('S-LASTDAY', '2026-03-31'),
    { due: 32258, missing: 32258, later: [] },
    'not skipped'
  );
});

test('S: `except` leaves one entry out, on either side of the date', async (t) => {
  await newAsset('S-EXCEPT');
  const march = await c.draft('2026-03-31', byHand('1000000', 'S-EXCEPT'));
  const april = await c.draft('2026-04-30', byHand('2000000', 'S-EXCEPT'));
  const f = async (x?: string) => {
    const r = await figures('S-EXCEPT', '2026-03-31', x);
    return [r.due, r.missing, r.later.length];
  };
  t.deepEqual(
    [await f(), await f(march), await f(april)],
    [
      [0, -M, 1],
      [M, 0, 1],
      [0, 0, 0],
    ],
    'all; without March; without April'
  );
});

test('S: a later entry that nets to nothing for the asset is not listed', async (t) => {
  await newAsset('S-ZERO');
  await c.je('2026-04-30', [
    ...byHand('700000', 'S-ZERO'),
    ...reversal('700000', 'S-ZERO'),
  ]);
  t.deepEqual(
    await figures('S-ZERO', '2026-03-31'),
    { due: M, missing: M, later: [] },
    'nothing later'
  );
});

test('S: the words list ten later entries at most, then how many more; a match is said so', async (t) => {
  const d = await dueOf('T-CATCH', '2026-03-31');
  const later = Array.from({ length: 12 }, (_, i) => ({
    entry: `JV-${i + 1}`,
    date: '2026-04-30',
    amount: fyo.pesa(1000),
    submitted: true,
    match: i === 0,
  }));
  const of = (n: number) =>
    coveredLaterWords(fyo, 'T-CATCH', '2026-03', {
      ...d,
      later: later.slice(0, n),
    });
  const w = of(12);
  t.ok(
    w.en.includes('JV-1 (2026-04-30, 1,000, matched to it); JV-2 (') &&
      w.en.includes('JV-10 (2026-04-30, 1,000); and 2 more.') &&
      !w.en.includes('JV-11'),
    w.en
  );
  t.ok(
    w.vi.includes('JV-1 (30/04/2026, 1.000, đã đối chiếu); JV-2 (') &&
      w.vi.includes('; và 2 mục khác.'),
    w.vi
  );
  t.notOk(/ more/.test(of(10).en), 'ten: all listed');
});

test('cleanup', async () => {
  await fyo.close();
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
});
