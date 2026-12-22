/**
 * Task al1 (#283): a schedule whose bill or invoice is returned in all or
 * part spreads what is left, or stops when only the owner can tell which part
 * was returned. The rule: models/allocations/sourceReturns.ts.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { linesOf } from './allocationCompany';
import { Any } from './fa3Company';
import { M, returnsCompany } from './returnsCompany';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;

type Company = Awaited<ReturnType<typeof returnsCompany>>;
const inCompany = (
  title: string,
  run: (t: test.Test, c: Company) => Promise<void>,
  sale = false
) =>
  test(title, async (t) => {
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    t.teardown(() => fyo.close());
    await run(t, await returnsCompany(fyo, sale));
  });
const refusal = async (f: () => Promise<unknown>): Promise<string> => {
  try {
    await f();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
/** [schedule, state, left] of each one the answer names. */
const told = (out: Any) =>
  ((out.returned ?? []) as Any[]).map((x) => [
    x.schedule,
    x.state,
    Number(x.left),
  ]);
const remaining = (v: Any) =>
  Object.fromEntries(
    (v.schedules as Any[]).map((s) => [s.schedule, Number(s.remaining)])
  );

for (const sale of [false, true])
  inCompany(
    `${sale ? 'income' : 'costs'}: part returned, then the rest`,
    async (t, c) => {
      const a = await c.invoice('2026-03-02', 6);
      await c.plan('A', a);
      t.deepEqual(linesOf(await c.month('2026-03')), [['A', M]], 'March');
      const r1 = await c.giveBack(a, '2026-04-03', 2);
      const before = await c.at('2026-03-31');
      t.deepEqual(
        [remaining(before), before.ties, told(before)],
        [{ A: 5 * M }, true, []],
        'as at 31 March nothing was returned yet'
      );
      const april = await c.month('2026-04');
      t.deepEqual(linesOf(april), [['A', 600000]], '3,000,000 over 5 months');
      t.deepEqual(told(april), [['A', 'reduced', 4 * M]], 'and it is named');
      const { en, vi } = april.returned[0].words;
      t.ok(
        [en, vi].every((w: string) => w.includes(r1) && w.includes(a)) &&
          en.includes('from 2026-04') &&
          vi.includes('từ tháng 04/2026'),
        `with the return and the source: ${en} / ${vi}`
      );
      const v = await c.at('2026-04-30');
      t.deepEqual([remaining(v), v.ties], [{ A: 2400000 }, true], 'it ties');

      const r2 = await c.giveBack(a, '2026-05-04', 4);
      const may = await c.allocate('2026-05');
      t.equal(may.journalEntry, null, 'nothing is drafted');
      t.deepEqual(told(may), [['A', 'too-much-booked', 0]], 'nothing is left');
      t.ok(may.returned[0].words.en.includes(r2), 'both returns are named');
      const w = await c.at('2026-05-31');
      t.deepEqual(
        [remaining(w), w.ties],
        [{ A: 0 }, false],
        'nothing more is expected, and the account is not right yet'
      );
      await c.byHand('2026-05-31', 1.6);
      const x = await c.at('2026-05-31');
      t.equal(x.ties, true, 'taken back by hand: it ties');
      t.ok(
        /already agrees .* nothing to correct/.test(x.returned[0].words.en) &&
          x.returned[0].words.vi.includes('không cần điều chỉnh gì'),
        'and the words say that nothing is left to correct'
      );
      await c.takeBack(r2);
      t.deepEqual(
        told(await c.allocate('2026-05')),
        [['A', 'reduced', 4 * M]],
        'that return cancelled: only the first one counts'
      );
    },
    sale
  );

inCompany('to the last month: exactly what is left', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  await c.month('2026-03');
  await c.giveBack(a, '2026-04-03', 1);
  const got: number[] = [];
  for (const m of ['04', '05', '06', '07', '08', '09'])
    got.push(...linesOf(await c.month(`2026-${m}`)).map(([, x]) => x));
  t.deepEqual(got, [800000, 800000, 800000, 800000, 800000], 'five months');
  const v = await c.at('2026-09-30');
  t.deepEqual([remaining(v), v.ties], [{ A: 0 }, true], 'nothing remains');
  const late = await c.giveBack(a, '2026-10-05', 1);
  const oct = await c.allocate('2026-10');
  t.deepEqual(
    told(oct),
    [['A', 'too-much-booked', 4 * M]],
    'a return after its last month is named in its own month'
  );
  t.ok(oct.returned[0].words.en.includes(late), 'with its name');
  t.deepEqual(told(await c.allocate('2026-11')), [], 'and not ever after');
});

inCompany('returned in its first month, before any month', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  await c.giveBack(a, '2026-03-20', 2);
  t.deepEqual(
    linesOf(await c.month('2026-03')),
    [['A', 666667]],
    '4,000,000 over all six months'
  );
});

inCompany('drafts made before the return', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a, { months: 3 });
  const [march, april, may] = [
    (await c.allocate('2026-03')).journalEntry.name,
    (await c.allocate('2026-04')).journalEntry.name,
    (await c.allocate('2026-05')).journalEntry.name,
  ];
  for (const name of [march, april, may]) await c.approve(name);
  await c.giveBack(a, '2026-04-10', 1);
  const v = await c.at('2026-05-31');
  t.deepEqual(
    v.returned[0].draftEntries,
    [march, april, may].sort(),
    'together they book more than is left: all are named'
  );
  await c.submit(march);
  await c.submit(april);
  const said = await refusal(() => c.submit(may));
  t.ok(
    said.includes('A') && /[Dd]iscard/.test(said),
    `the one that would go past what is left is refused: ${said}`
  );
  await c.discard(may);
  t.deepEqual(
    linesOf(await c.month('2026-05')),
    [['A', M]],
    'drafted again: what is left'
  );
  const w = await c.at('2026-05-31');
  t.deepEqual([remaining(w), w.ties], [{ A: 0 }, true], 'and it ties');
});

inCompany('everything returned while a month is in a draft', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  const old = (await c.allocate('2026-03')).journalEntry.name;
  await c.giveBack(a, '2026-04-02', 6);
  const asked = await refusal(() => c.requestFull(old));
  t.ok(asked.includes('A'), `no approval is asked for it: ${asked}`);
  const v = await c.at('2026-04-30');
  t.deepEqual(
    [told(v), v.returned[0].draftEntries, v.ties],
    [[['A', 'nothing-left', 0]], [old], true],
    'nothing is left, and the draft is named'
  );
  await c.discard(old);
  t.equal((await c.allocate('2026-03')).journalEntry, null, 'nothing again');
});

inCompany('a schedule made after the return', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.giveBack(a, '2026-03-10', 2);
  const much = await refusal(() => c.plan('X', a, { total: '5000000' }));
  t.ok(much.includes('4000000'), `not more than is left: ${much}`);
  await c.plan('A', a, { total: '4000000' });
  const march = await c.month('2026-03');
  t.deepEqual(
    [linesOf(march), told(march)],
    [[['A', 666667]], []],
    'the return is not taken off twice'
  );
  const v = await c.at('2026-03-31');
  t.deepEqual([remaining(v), v.ties], [{ A: 3333333 }, true], 'it ties');
  t.ok(
    /nothing left/.test(await refusal(() => c.plan('Y', a, { total: '1' }))),
    'a second schedule has nothing to spread'
  );
  await c.giveBack(a, '2026-04-10', 1);
  t.deepEqual(
    told(await c.allocate('2026-04')),
    [['A', 'reduced', 3 * M]],
    'a later return comes off it'
  );
  const b = await c.invoice('2026-05-02', 6);
  await c.giveBack(b, '2026-05-03', 2);
  await c.plan('B', b);
  t.equal(remaining(await c.at('2026-05-31')).B, 4 * M, 'by itself: 4,000,000');
});

inCompany('part of a bill, made before the return: it asks', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('PB-1', a, { total: '3000000' });
  await c.month('2026-03');
  const old = (await c.allocate('2026-04')).journalEntry.name;
  await c.approve(old);
  const r = await c.giveBack(a, '2026-04-10', 2);
  const april = await c.allocate('2026-04');
  t.equal(april.journalEntry, null, 'nothing is drafted');
  t.equal(told(april)[0]?.[1], 'stopped', 'it has stopped');
  const { en, vi } = april.returned[0].words;
  t.ok(
    en.includes(r) &&
      /set up a new schedule/.test(en) &&
      vi.includes('lập lịch phân bổ mới'),
    `and the words ask: ${en} / ${vi}`
  );
  t.ok(
    /stopped/.test(await refusal(() => c.submit(old))),
    'a draft made before the return is refused'
  );
  await c.discard(old);
  t.ok(
    /ask the owner/.test(await refusal(() => c.plan('PB-2', a))),
    'the new one needs its total'
  );
  t.ok(
    /more than is left.*3500000/.test(
      await refusal(() =>
        c.plan('PB-2', a, { total: '3600000', startMonth: '2026-04' })
      )
    ),
    'at most what is left, less what the stopped one booked'
  );
  t.ok(
    /startMonth/.test(
      await refusal(() => c.plan('PB-2', a, { total: '1500000', months: 5 }))
    ),
    'and its first month, or March would be booked again'
  );
  await c.plan('PB-2', a, {
    total: '1500000',
    months: 5,
    startMonth: '2026-04',
  });
  const again = await c.month('2026-04');
  t.deepEqual(linesOf(again), [['PB-2', 300000]], 'the new one goes on');
  t.ok(
    again.returned[0].words.en.includes('PB-2') &&
      !/Decide/.test(again.returned[0].words.en),
    `the old one points to it: ${again.returned[0].words.en}`
  );
  t.deepEqual(
    [remaining(await c.at('2026-03-31')), remaining(await c.at('2026-04-30'))],
    [{ 'PB-1': 2500000 }, { 'PB-1': 0, 'PB-2': 1200000 }],
    'each counts in its own time'
  );
  await c.takeBack(r);
  t.deepEqual(
    linesOf(await c.allocate('2026-05')),
    [['PB-2', 300000]],
    'the return cancelled: the old one stays stopped'
  );
});

inCompany('the return cancelled before a new schedule', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('PB-1', a, { total: '3000000' });
  const r = await c.giveBack(a, '2026-03-10', 2);
  t.equal((await c.allocate('2026-03')).journalEntry, null, 'stopped');
  await c.takeBack(r);
  const out = await c.allocate('2026-03');
  t.deepEqual(
    [linesOf(out), told(out)],
    [[['PB-1', 500000]], []],
    'it goes on as before'
  );
});

inCompany('two schedules on one bill', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('P', a, { total: '3600000' });
  await c.plan('S', a, { total: '2400000' });
  const r = await c.giveBack(a, '2026-03-10', 2);
  t.deepEqual(
    told(await c.allocate('2026-03')).map(([s, x]) => [s, x]),
    [
      ['P', 'stopped'],
      ['S', 'stopped'],
    ],
    'part returned: both ask, never in proportion'
  );
  await c.takeBack(r);
  await c.giveBack(a, '2026-03-12', 6);
  const out = await c.allocate('2026-03');
  t.deepEqual(
    [out.journalEntry, told(out)],
    [
      null,
      [
        ['P', 'nothing-left', 0],
        ['S', 'nothing-left', 0],
      ],
    ],
    'everything returned: 0 for both'
  );
  t.equal((await c.at('2026-03-31')).ties, true, 'and it ties');
});

inCompany('made in an older version, with the full amount', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.giveBack(a, '2026-03-10', 2);
  await c.plan('A', a);
  // Before #283 the tool took what the bill posted, whatever was returned.
  await c
    .knex('AllocationSchedule')
    .where({ name: 'A' })
    .update({ total: '6000000' });
  const march = await c.month('2026-03');
  t.deepEqual(
    [linesOf(march), told(march)],
    [[['A', 666667]], [['A', 'reduced', 4 * M]]],
    'it spreads what was left when it was made, and is named'
  );
  t.equal((await c.at('2026-03-31')).ties, true, 'and it ties');
});

inCompany('more returned than an opening had left', async (t, c) => {
  const a = await c.invoice('2026-01-05', 12);
  await c.plan('O', a, {
    openingDate: '2026-02-28',
    total: '5000000',
    startMonth: '2026-03',
  });
  await c.giveBack(a, '2026-03-10', 8);
  const v = await c.at('2026-03-31');
  t.deepEqual(
    [told(v), remaining(v)],
    [[['O', 'nothing-left', 0]], { O: 0 }],
    'nothing is left, never less'
  );
  t.equal((await c.allocate('2026-03')).journalEntry, null, 'nor drafted');
  const { en, vi } = v.returned[0].words;
  t.ok(
    en.includes('booked by hand, ask your accountant') &&
      vi.includes('ghi sổ bằng tay'),
    `earlier months may be booked by hand: ${en}`
  );
});

inCompany('months before the return, not booked yet', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  await c.giveBack(a, '2026-06-10', 5);
  t.deepEqual(
    linesOf(await c.month('2026-05')),
    [['A', M]],
    'never past what is left: 1,000,000, not 3,000,000'
  );
  t.equal((await c.at('2026-06-30')).ties, true, 'and it ties');
});

inCompany('stopped by a backdated return', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('P', a, { total: '3600000' });
  await c.plan('S', a, { total: '2400000' });
  for (const m of ['2026-03', '2026-04', '2026-05']) await c.month(m);
  await c.giveBack(a, '2026-04-10', 2);
  // 6,000,000 less 2,000,000 returned and 3,000,000 booked.
  await c.plan('P2', a, {
    total: '1000000',
    startMonth: '2026-06',
    months: 3,
  });
  for (const [asOf, left] of [
    ['2026-03-31', { P: 3 * M, S: 2 * M }],
    ['2026-04-30', { P: 600000, S: 400000, P2: M }],
    ['2026-05-31', { P: 0, S: 0, P2: M }],
  ] as [string, Any][]) {
    const v = await c.at(asOf);
    t.deepEqual(
      [remaining(v), v.ties],
      [left, true],
      `${asOf}: with the months booked after it, it ties`
    );
  }
});

inCompany('a new schedule after the return was cancelled', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a, { total: '3000000', months: 3 });
  await c.month('2026-03');
  const r = await c.giveBack(a, '2026-04-10', 2);
  await c.takeBack(r);
  await c.plan('B', a, { total: '3000000', months: 3 });
  t.deepEqual(
    [
      remaining(await c.at('2026-03-31')),
      linesOf(await c.month('2026-04')),
      linesOf(await c.month('2026-05')),
    ],
    [
      { A: 2 * M, B: 3 * M },
      [
        ['A', M],
        ['B', 2 * M],
      ],
      [
        ['A', M],
        ['B', M],
      ],
    ],
    'both go on, and both count from the bill on'
  );
  const v = await c.at('2026-05-31');
  t.deepEqual(
    [remaining(v), told(v), v.ties],
    [{ A: 0, B: 0 }, [], true],
    'everything is spread, and it ties'
  );
});

inCompany('one new schedule for two stopped ones', async (t, c) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a, { total: '3000000', months: 3 });
  await c.plan('B', a, { total: '3000000', months: 3 });
  await c.month('2026-03');
  const r = await c.giveBack(a, '2026-04-10', 2);
  const next = { startMonth: '2026-04', months: 2 };
  await c.plan('A2', a, { total: '1000000', ...next });
  const wordsOf = async (code: string) =>
    ((await c.at('2026-04-30')).returned as Any[]).find(
      (x) => x.schedule === code
    ).words as { en: string; vi: string };
  const half = await wordsOf('B');
  t.equal(
    half.en,
    `B has stopped since ${r}. A2 was set up on ${a} after that, but 1,000,000 of ${a} isn't in any schedule. If part of that is B's, ask your agent to set up a new schedule for it. If not, there is nothing to do for B.`
  );
  t.ok(
    half.vi.includes('còn 1.000.000 của') && half.vi.includes('chưa thuộc'),
    half.vi
  );
  await c.plan('B2', a, { total: '1000000', ...next });
  const both = await wordsOf('B');
  t.ok(
    both.en.includes('A2, B2 were made on') &&
      both.en.includes('and spread what was left'),
    `both are named, and nothing is left: ${both.en}`
  );
  t.equal((await c.at('2026-04-30')).ties, true, 'and it ties');
  await c.takeBack(r);
  const after = await wordsOf('A');
  t.ok(
    after.en.includes('but 2,000,000 of'),
    `the return cancelled: its amount is in no schedule: ${after.en}`
  );
});

inCompany('two openings of one bill', async (t, c) => {
  const a = await c.invoice('2026-01-05', 12);
  for (const code of ['O1', 'O2'])
    await c.plan(code, a, {
      openingDate: '2026-02-28',
      total: '6000000',
      startMonth: '2026-03',
    });
  await c.giveBack(a, '2026-03-10', 2);
  t.deepEqual(
    told(await c.allocate('2026-03')).map(([s, x]) => [s, x]),
    [
      ['O1', 'stopped'],
      ['O2', 'stopped'],
    ],
    'both ask: it can belong to either'
  );
  await c.plan('N', a, {
    total: '1000000',
    startMonth: '2026-03',
    months: 5,
  });
  const { en } = (await c.at('2026-03-31')).returned[0].words;
  t.ok(
    en.includes('N was set up') && !/isn't in any|what was left/.test(en),
    `with an opening, what is in no schedule isn't guessed: ${en}`
  );
});

inCompany('an opening', async (t, c) => {
  const a = await c.invoice('2026-01-05', 12);
  await c.giveBack(a, '2026-01-20', 1);
  await c.je('2026-02-28', [
    { account: '6422', debit: String(M) },
    { account: '242', credit: String(M) },
  ]);
  await c.plan('O', a, {
    openingDate: '2026-02-28',
    total: '10000000',
    startMonth: '2026-03',
    months: 10,
  });
  const march = await c.month('2026-03');
  t.deepEqual(
    [linesOf(march), told(march)],
    [[['O', M]], []],
    'a return it already had is not taken off again'
  );
  await c.giveBack(a, '2026-04-10', 4);
  const april = await c.month('2026-04');
  t.deepEqual(told(april), [['O', 'reduced', 6 * M]], 'a later one is');
  t.deepEqual(linesOf(april), [['O', 555556]], '5,000,000 over 9 months');
  t.equal((await c.at('2026-04-30')).ties, true, 'and it ties');
  await c.giveBack(a, '2026-02-10', 1);
  t.deepEqual(
    told(await c.allocate('2026-05')),
    [['O', 'reduced', 5 * M]],
    'and so is one dated before it but entered after'
  );
});

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
