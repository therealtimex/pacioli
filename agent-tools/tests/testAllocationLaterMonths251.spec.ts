/**
 * Task al1 (#251): a month's allocations drafted again when later months are
 * already drafted or booked. The month gets exactly what is missing for it;
 * a later entry that already includes it (a catch-up) is named and nothing
 * is booked twice. The rule is #250's (models/schedules/monthRoom.ts).
 *
 * Synthetic (shared rule 9): 12,000,000 over 12 months from March 2026
 * unless said, each case in a company of its own.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { allocationCompany, coveredOf, linesOf } from './allocationCompany';
import { Any } from './fa3Company';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
const M = 1000000;
let n = 0;

type Company = Awaited<ReturnType<typeof allocationCompany>>;
const inCompany = (
  title: string,
  run: (t: test.Test, c: Company) => Promise<void>
) =>
  test(title, async (t) => {
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    try {
      await run(t, await allocationCompany(fyo, `al1-${++n}`));
    } finally {
      await fyo.close();
    }
  });
const nameOf = (out: Any) => out.journalEntry.name as string;

for (const [which, i] of [
  ['first', 0],
  ['a middle', 2],
  ['last', 4],
] as const)
  inCompany(`${which} month discarded and drafted again`, async (t, c) => {
    await c.schedule('PB-1', '10000003', 5);
    const months = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07'];
    const drafts: string[] = [];
    for (const m of months) drafts.push(nameOf(await c.allocate(m)));
    // 10,000,003 / 5 = 2,000,001 (rounded); the last month takes the rest.
    const own = i === 4 ? 1999999 : 2000001;
    await c.discard(drafts[i]);
    const again = await c.allocate(months[i]);
    t.deepEqual(linesOf(again), [['PB-1', own]], 'exactly its own part');
    t.equal(again.coveredLater, undefined, 'nothing is named');
    t.equal(
      (await c.allocate(months[i])).journalEntry,
      null,
      'asked once more: nothing'
    );
  });

inCompany('a posted month cancelled, later months posted', async (t, c) => {
  await c.schedule('PB-1', '12000000', 12);
  const posted: string[] = [];
  for (const m of ['2026-03', '2026-04', '2026-05']) {
    const e = nameOf(await c.allocate(m));
    await c.post(e);
    posted.push(e);
  }
  const rows = () =>
    c
      .knex('AccountingLedgerEntry')
      .whereIn('referenceName', posted.slice(1))
      .orderBy('name') as Promise<Any[]>;
  const before = JSON.stringify(await rows());
  await c.cancel(posted[0]);
  const again = await c.allocate('2026-03');
  t.deepEqual(linesOf(again), [['PB-1', M]], 'March whole again');
  await c.post(nameOf(again));
  t.equal(JSON.stringify(await rows()), before, 'nothing posted changed');
  const s = await c.read('get_allocation_schedules', { asOf: '2026-05-31' });
  t.deepEqual(
    [s.schedules[0].posted, s.ties],
    ['3000000.00', true],
    'posted to 31 May, and it ties'
  );
});

inCompany('months out of order: a catch-up is named', async (t, c) => {
  await c.schedule('PB-1', '12000000', 12);
  const april = await c.allocate('2026-04');
  t.deepEqual(linesOf(april), [['PB-1', 2 * M]], 'April takes March too');
  const march = await c.allocate('2026-03');
  t.equal(march.journalEntry, null, 'nothing is drafted for March');
  t.deepEqual(coveredOf(march), [['PB-1', [nameOf(april)]]], 'April is named');
  t.deepEqual(
    [march.coveredLater[0].dueToDate, march.coveredLater[0].aboveSchedule],
    ['1000000.00', '0.00'],
    'what is due by its own date, and nothing above the schedule'
  );
  t.ok(
    march.coveredLater[0].words.en.includes(nameOf(april)) &&
      march.coveredLater[0].words.vi.includes('phân bổ') &&
      !/khấu hao|depreciation/i.test(JSON.stringify(march.coveredLater)),
    march.coveredLater[0].words.en
  );
  const june = await c.allocate('2026-06');
  t.deepEqual(linesOf(june), [['PB-1', 2 * M]], 'June takes May too');
  t.deepEqual(
    coveredOf(await c.allocate('2026-05')),
    [['PB-1', [nameOf(june)]]],
    'May: June is named'
  );
  // April posted as the catch-up, the same answer.
  await c.post(nameOf(april));
  t.equal((await c.allocate('2026-03')).journalEntry, null, 'posted: the same');
});

inCompany('a later entry holding part of the month', async (t, c) => {
  await c.schedule('PB-1', '12000000', 12);
  const april = await c.byHandOn('PB-1', '2026-04-15', 1.5 * M, true);
  const march = await c.allocate('2026-03');
  t.deepEqual(linesOf(march), [['PB-1', 0.5 * M]], 'only the rest is drafted');
  const [l] = march.lines;
  t.deepEqual(
    [l.dueToDate, l.laterDrafts, l.laterPosted.map((e: Any) => e.name)],
    ['1000000.00', [], [april]],
    'the line says what was due and names the later entry'
  );
  t.ok(
    l.words.en.includes(april) &&
      l.words.vi.includes(april) &&
      l.words.vi.includes('còn phải phân bổ') &&
      !/khấu hao|depreciation/i.test(JSON.stringify(l.words)),
    `${l.words.en} / ${l.words.vi}`
  );
  t.equal((await c.allocate('2026-04')).journalEntry, null, 'April is whole');
  t.deepEqual(
    linesOf(await c.allocate('2026-05')),
    [['PB-1', M]],
    'May: its own'
  );
});

inCompany('later entries above the schedule', async (t, c) => {
  await c.schedule('PB-1', '12000000', 12);
  await c.byHandOn('PB-1', '2026-04-30', 3 * M);
  const out = await c.allocate('2026-03');
  t.equal(out.journalEntry, null, 'nothing is drafted');
  t.equal(
    out.coveredLater[0].aboveSchedule,
    '1000000.00',
    'and says by how much'
  );
  t.ok(/above its schedule/.test(out.coveredLater[0].words.en), 'in words');
});

inCompany('a month reversed by an entry dated later', async (t, c) => {
  await c.schedule('PB-1', '12000000', 12);
  await c.post(nameOf(await c.allocate('2026-03')));
  await c.byHandOn('PB-1', '2026-04-15', -M, true);
  t.equal(
    (await c.allocate('2026-03')).journalEntry,
    null,
    'March holds its part: not booked a second time'
  );
  t.deepEqual(
    linesOf(await c.allocate('2026-04')),
    [['PB-1', 2 * M]],
    'April picks up what was taken back'
  );
});

inCompany('a schedule at its end', async (t, c) => {
  await c.schedule('PB-1', '10000000', 3);
  const last = nameOf(await c.allocate('2026-06'));
  // June is after the last month (May): the whole amount.
  for (const m of ['2026-03', '2026-05'])
    t.deepEqual(coveredOf(await c.allocate(m)), [['PB-1', [last]]], m);
  await c.discard(last);
  t.deepEqual(
    linesOf(await c.allocate('2026-04')),
    [['PB-1', 6666666]],
    'two months'
  );
  t.deepEqual(
    linesOf(await c.allocate('2026-05')),
    [['PB-1', 3333334]],
    'the last month takes the rest'
  );
  t.equal((await c.allocate('2026-07')).journalEntry, null, 'nothing after it');
});

inCompany('two schedules on one account, and one deferred', async (t, c) => {
  await c.schedule('PB-1', '12000000', 12);
  await c.schedule('PB-2', '3000000', 3);
  await c.schedule('DT-1', '6000000', 6, {}, true);
  const march = nameOf(await c.allocate('2026-03'));
  await c.allocate('2026-04');
  await c.byHandOn('PB-2', '2026-05-31', 2 * M);
  await c.discard(march);
  const again = await c.allocate('2026-03');
  t.deepEqual(
    [linesOf(again), coveredOf(again).map(([s]) => s)],
    [
      [
        ['DT-1', M],
        ['PB-1', M],
      ],
      ['PB-2'],
    ],
    'each by its own entries only'
  );
  const rows = (await c
    .knex('JournalEntryAccount')
    .where({ parent: nameOf(again) })) as Any[];
  t.deepEqual(
    rows
      .map((r) => [r.allocationSchedule, Number(r.debit) - Number(r.credit)])
      .sort(),
    [
      ['DT-1', -M],
      ['DT-1', M],
      ['PB-1', -M],
      ['PB-1', M],
    ],
    'two lines for each schedule drafted'
  );
});

inCompany('brought in part-way', async (t, c) => {
  await c.je('2026-02-27', [
    { account: '242', debit: '6000000' },
    { account: '1121-07', credit: '6000000' },
  ]);
  await c.write('create_allocation_schedule', {
    code: 'PB-O',
    kind: 'Prepaid Expense',
    openingDate: '2026-02-28',
    total: '6000000',
    months: 6,
    balanceAccount: '242',
    targetAccount: '6422',
  });
  t.equal(
    (await c.allocate('2026-02')).journalEntry,
    null,
    'the opening month'
  );
  const march = nameOf(await c.allocate('2026-03'));
  await c.allocate('2026-04');
  await c.discard(march);
  t.deepEqual(linesOf(await c.allocate('2026-03')), [['PB-O', M]], 'March');
});

inCompany('a source paid in foreign currency', async (t, c) => {
  // 1,000.55 USD at 25,000: 25,013,750 VND on 242, over 7 months.
  const usd = await c.usdBank();
  await c.schedule('PB-USD', '25013750', 7, {
    lines: [
      { account: '242', debit: '25013750' },
      { account: usd, foreignCredit: '1000.55', exchangeRate: '25000' },
    ],
  });
  const march = nameOf(await c.allocate('2026-03'));
  await c.allocate('2026-04');
  await c.discard(march);
  t.deepEqual(
    linesOf(await c.allocate('2026-03')),
    [['PB-USD', 3573393]],
    'in the books’ currency, to the đồng'
  );
});

inCompany('as at a date: only what is posted by then', async (t, c) => {
  await c.schedule('PB-1', '12000000', 12);
  for (const month of ['2026-03', '2026-04'])
    await c.post(nameOf(await c.allocate(month)));
  for (const [asOf, months] of [
    ['2026-03-31', 1],
    ['2026-04-30', 2],
  ] as [string, number][]) {
    const v = await c.read('get_allocation_schedules', { asOf });
    t.deepEqual(
      [Number(v.schedules[0].posted), Number(v.schedules[0].remaining), v.ties],
      [months * M, (12 - months) * M, true],
      `${asOf}: ${months} posted, and it ties`
    );
  }
});

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
