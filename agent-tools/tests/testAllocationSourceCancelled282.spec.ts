/**
 * Task al1 (#282): a schedule whose source (the bill or entry it spreads) is
 * cancelled drafts nothing more and is named, a month already in a draft
 * can't be posted for it, and the check against the ledger leaves it out.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { approvalsPostingGate } from '../postingGate';
import { allocationCompany, linesOf } from './allocationCompany';
import { APPROVER_TOKEN, Any } from './fa3Company';

const M = 1000000;
let n = 0;
type Company = Awaited<ReturnType<typeof allocationCompany>>;
const inCompany = (
  title: string,
  run: (t: test.Test, c: Company, fyo: Any) => Promise<void>
) =>
  test(title, async (t) => {
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    t.teardown(() => fyo.close());
    await run(t, await allocationCompany(fyo, `al1s${++n}`), fyo);
  });
const refusal = async (f: () => Promise<unknown>): Promise<string> => {
  try {
    await f();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
const namesOf = (out: Any) =>
  ((out.sourceCancelled ?? []) as Any[]).map((x) => x.schedule);
const state = (c: Company, asOf: string) =>
  c.read('get_allocation_schedules', { asOf });

for (const deferred of [false, true])
  inCompany(
    `${deferred ? 'income' : 'costs'}: the source cancelled, then made again`,
    async (t, c) => {
      const source = await c.schedule('OLD', '12000000', 12, {}, deferred);
      await c.cancel(source);
      const out = await c.allocate('2026-03');
      t.equal(out.journalEntry, null, 'nothing is drafted for it');
      t.deepEqual(namesOf(out), ['OLD'], 'and it is named');
      const { en, vi } = out.sourceCancelled[0].words;
      t.ok(
        [en, vi].every((w: string) => w.includes('OLD') && w.includes(source)),
        `with its source: ${en} / ${vi}`
      );
      const v = await state(c, '2026-03-31');
      t.deepEqual(
        [v.schedules.length, v.ledger, v.ties, namesOf(v)],
        [0, [], true, ['OLD']],
        'the check leaves it out and names it'
      );
      await c.schedule('NEW', '12000000', 12, {}, deferred);
      const again = await c.allocate('2026-03');
      t.deepEqual(linesOf(again), [['NEW', M]], 'the new schedule only');
      await c.post(again.journalEntry.name);
      const w = await state(c, '2026-03-31');
      t.deepEqual(
        [w.schedules.map((s: Any) => s.schedule), w.ties],
        [['NEW'], true],
        'and it ties'
      );
    }
  );

inCompany('a month in a draft with another schedule', async (t, c) => {
  const source = await c.schedule('PB-BAD', '12000000', 12);
  await c.schedule('PB-GOOD', '6000000', 6);
  const waiting = (await c.allocate('2026-03')).journalEntry.name;
  const approved = (await c.allocate('2026-04')).journalEntry.name;
  await c.approve(approved);
  await c.cancel(source);
  const asked = await refusal(() => c.requestFull(waiting));
  t.ok(
    asked.includes('PB-BAD') && asked.includes(source),
    `no approval is asked for it: ${asked}`
  );
  const early = await refusal(() =>
    c.write('submit_document', { schemaName: 'JournalEntry', name: waiting })
  );
  t.ok(
    early.includes('PB-BAD'),
    `not approved: the reason is the source, not a missing approval: ${early}`
  );
  const said = await refusal(() =>
    c.write('submit_document', { schemaName: 'JournalEntry', name: approved })
  );
  t.ok(
    said.includes('PB-BAD') && /[Dd]iscard/.test(said),
    `approved before: refused at posting, with the way out: ${said}`
  );
  t.ok(!said.includes('PB-GOOD'), 'the good one is not blamed');
  // The way out: discard both, draft again, post.
  for (const [month, name] of [
    ['2026-03', waiting],
    ['2026-04', approved],
  ]) {
    await c.discard(name);
    const again = await c.allocate(month);
    t.deepEqual(linesOf(again), [['PB-GOOD', M]], `${month}: the good one`);
    await c.post(again.journalEntry.name);
  }
  const v = await state(c, '2026-04-30');
  t.deepEqual(
    [v.schedules.map((s: Any) => [s.schedule, Number(s.posted)]), v.ties],
    [[['PB-GOOD', 2 * M]], true],
    'only its months are posted'
  );
});

inCompany('the way out when an approval holds the draft', async (t, c, fyo) => {
  const source = await c.schedule('PB-1', '12000000', 12);
  const pending = (await c.allocate('2026-03')).journalEntry.name;
  const approved = (await c.allocate('2026-04')).journalEntry.name;
  const request = await c.request(pending);
  await c.approve(approved);
  await c.cancel(source);
  const v = await state(c, '2026-04-30');
  const [x] = v.sourceCancelled;
  t.deepEqual(x.draftEntries, [pending, approved].sort(), 'both are named');
  t.ok(
    /Discard them and draft those months/.test(x.words.en) &&
      x.words.vi.includes('các bản nháp này'),
    `as several: ${x.words.en} / ${x.words.vi}`
  );
  for (const name of [pending, approved])
    t.ok(
      (await refusal(() => c.discard(name))).includes('which would post it'),
      `${name}: an approval still holds it`
    );
  // As the tool's description says: reject the pending one ...
  await decideApproval(
    fyo,
    request,
    {
      decision: 'reject',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'the bill was cancelled',
    },
    APPROVER_TOKEN
  );
  t.equal(await refusal(() => c.discard(pending)), '', 'then it goes');
  // ... and try to post the approved one, once.
  t.ok(
    (
      await refusal(() =>
        c.write('submit_document', {
          schemaName: 'JournalEntry',
          name: approved,
        })
      )
    ).includes('PB-1'),
    'refused'
  );
  t.equal(await refusal(() => c.discard(approved)), '', 'then it goes too');
});

inCompany('income in a draft; and an entry that takes back', async (t, c) => {
  const income = await c.schedule('DT-BAD', '12000000', 12, {}, true);
  const cost = await c.schedule('PB-BAD', '12000000', 12);
  const april = (await c.allocate('2026-04')).journalEntry.name;
  await c.discard(april);
  await c.cancel(cost);
  const march = await c.allocate('2026-03');
  t.deepEqual(linesOf(march), [['DT-BAD', M]], 'the income only');
  await c.cancel(income);
  const said = await refusal(() => c.requestFull(march.journalEntry.name));
  t.ok(said.includes('DT-BAD'), `income is refused too: ${said}`);
  const back = await c.byHandOn('PB-BAD', '2026-03-31', -M);
  t.equal(
    await refusal(() => c.post(back)),
    '',
    'an entry that takes a cost back is let through'
  );
});

inCompany('an opening has no source to cancel', async (t, c) => {
  await c.je('2026-02-10', [
    { account: '242', debit: '6000000' },
    { account: '1121-07', credit: '6000000' },
  ]);
  await c.write('create_allocation_schedule', {
    code: 'PB-OPEN',
    kind: 'Prepaid Expense',
    openingDate: '2026-02-28',
    total: '6000000',
    balanceAccount: '242',
    targetAccount: '6422',
    months: 6,
  });
  const out = await c.allocate('2026-03');
  t.deepEqual(linesOf(out), [['PB-OPEN', M]], 'its month is drafted');
  t.deepEqual(namesOf(out), [], 'and nothing is named');
  await c.post(out.journalEntry.name);
  t.ok((await state(c, '2026-03-31')).ties, 'and posts');
});

inCompany(
  'a file from before: a month posted after the cancel',
  async (t, c) => {
    const source = await c.schedule('PB-1', '12000000', 12);
    const march = (await c.allocate('2026-03')).journalEntry.name;
    // Cancelled first, then posted, as was possible before: the entry is
    // posted, and the source marked cancelled with its postings taken back.
    await c.post(march);
    await c
      .knex('JournalEntry')
      .where({ name: source })
      .update({ cancelled: 1 });
    await c
      .knex('AccountingLedgerEntry')
      .where({ referenceName: source })
      .del();
    const v = await state(c, '2026-03-31');
    t.deepEqual(
      v.ledger.map((l: Any) => [Number(l.ledger), Number(l.remaining)]),
      [[-M, 0]],
      'the account is still compared: nothing should be left on it'
    );
    t.equal(v.ties, false, 'so it does not tie');
    const [x] = v.sourceCancelled;
    t.deepEqual(
      [x.posted, x.postedEntries],
      ['1000000.00', [march]],
      'the posted month is named'
    );
    t.ok(
      x.words.en.includes(march) && x.words.vi.includes(march),
      `to be cancelled: ${x.words.en} / ${x.words.vi}`
    );
    // An opening on that account is measured without the month left over.
    await c.je('2026-02-10', [
      { account: '242', debit: '6000000' },
      { account: '1121-07', credit: '6000000' },
    ]);
    const opening = (total: string) =>
      refusal(() =>
        c.write('create_allocation_schedule', {
          code: 'PB-OPEN',
          kind: 'Prepaid Expense',
          openingDate: '2026-03-31',
          total,
          balanceAccount: '242',
          targetAccount: '6422',
          months: 6,
        })
      );
    t.ok(
      (await opening('6000001')).includes('less than the schedules'),
      'more than the ledger holds is still refused'
    );
    t.equal(await opening('6000000'), '', 'what it holds is let in');
    await c.cancel(march);
    const after = await state(c, '2026-03-31');
    t.deepEqual(
      [after.ledger.map((l: Any) => Number(l.ledger)), after.ties],
      [[6 * M], true],
      'after that it ties'
    );
  }
);

inCompany(
  'earlier months booked by hand, then the bill cancelled',
  async (t, c) => {
    const source = await c.je('2026-01-05', [
      { account: '242', debit: '12000000' },
      { account: '1121-07', credit: '12000000' },
    ]);
    for (const date of ['2026-01-31', '2026-02-28'])
      await c.je(date, [
        { account: '6422', debit: '1000000' },
        { account: '242', credit: '1000000' },
      ]);
    await c.write('create_allocation_schedule', {
      code: 'PB-1',
      kind: 'Prepaid Expense',
      sourceType: 'JournalEntry',
      sourceName: source,
      openingDate: '2026-02-28',
      total: '10000000',
      balanceAccount: '242',
      targetAccount: '6422',
      months: 10,
    });
    t.ok((await state(c, '2026-02-28')).ties, 'it ties before');
    await c.cancel(source);
    const v = await state(c, '2026-02-28');
    t.deepEqual(
      [
        v.ledger.map((l: Any) => [Number(l.ledger), Number(l.remaining)]),
        v.ties,
        namesOf(v),
      ],
      [[[-2 * M, 0]], false, ['PB-1']],
      'the two months by hand are left on 242: it does not tie'
    );
  }
);

inCompany('made again, with no new schedule yet', async (t, c) => {
  await c.cancel(await c.schedule('PB-1', '12000000', 12));
  await c.je('2026-03-06', [
    { account: '242', debit: '12000000' },
    { account: '1121-07', credit: '12000000' },
  ]);
  const v = await state(c, '2026-03-31');
  t.deepEqual(
    [v.ledger.map((l: Any) => [Number(l.ledger), Number(l.remaining)]), v.ties],
    [[[12 * M, 0]], false],
    'the new amount has no schedule: it does not tie'
  );
});

inCompany('named only in the months it covered', async (t, c) => {
  await c.cancel(await c.schedule('PB-1', '3000000', 3));
  t.deepEqual(namesOf(await c.allocate('2026-02')), [], 'before it');
  t.deepEqual(namesOf(await c.allocate('2026-05')), ['PB-1'], 'its last month');
  t.deepEqual(namesOf(await c.allocate('2026-06')), [], 'after it');
});

/** Posted for a source cancelled later, as an older file can hold it. */
async function cancelledBefore(c: Company, source: string) {
  await c.knex('JournalEntry').where({ name: source }).update({ cancelled: 1 });
  await c.knex('AccountingLedgerEntry').where({ referenceName: source }).del();
}

inCompany('what was posted, taken back by an entry', async (t, c) => {
  const source = await c.schedule('PB-1', '12000000', 12);
  const march = (await c.allocate('2026-03')).journalEntry.name;
  await c.post(march);
  await cancelledBefore(c, source);
  const some = await c.byHandOn('PB-1', '2026-04-10', -400000, true);
  const [x] = (await state(c, '2026-04-30')).sourceCancelled;
  t.deepEqual(
    [x.posted, x.postedEntries, x.words.en.includes('still posted')],
    ['600000.00', [march, some].sort(), true],
    'in part: the entries are still named'
  );
  await c.byHandOn('PB-1', '2026-04-20', -600000, true);
  const v = await state(c, '2026-04-30');
  const [y] = v.sourceCancelled;
  t.deepEqual(
    [y.posted, y.postedEntries, v.ties],
    ['0.00', [], true],
    'in full'
  );
  t.notOk(
    y.words.en.includes('still posted') || y.words.vi.includes('vẫn còn'),
    `nothing is asked any more: ${y.words.en} / ${y.words.vi}`
  );
  const [z] = (await state(c, '2026-03-31')).sourceCancelled;
  t.deepEqual(
    [z.posted, z.postedEntries],
    ['1000000.00', []],
    'nor on a date before it was taken back; posted is as at that date'
  );
});

inCompany('dates, income on its own side, the forecast', async (t, c) => {
  const source = await c.schedule('DT-1', '12000000', 12, {}, true);
  await c.schedule('PB-9', '12000000', 12);
  for (const month of ['2026-03', '2026-04'])
    await c.post((await c.allocate(month)).journalEntry.name);
  const forecast = async () => {
    const f = await c.read('get_cash_forecast', {
      asOf: '2026-04-30',
      horizon: '12months',
    });
    const names = JSON.stringify(f).match(/"referenceName":"(DT-1|PB-9)"/g);
    return [...new Set(names ?? [])].map((m) => m.slice(17, -1)).sort();
  };
  t.deepEqual(await forecast(), ['DT-1', 'PB-9'], 'both are left out of cash');
  await cancelledBefore(c, source);
  t.deepEqual(await forecast(), ['PB-9'], 'then only the live one');
  const at = async (asOf: string) => {
    const v = await state(c, asOf);
    return [
      ((v.sourceCancelled ?? []) as Any[]).map((x) => Number(x.posted)),
      (v.ledger as Any[])
        .filter((l) => l.account.startsWith('3387'))
        .map((l) => Number(l.ledger)),
    ];
  };
  t.deepEqual(await at('2026-02-28'), [[], []], 'not named before its source');
  t.deepEqual(
    [await at('2026-03-31'), await at('2026-04-30')],
    [
      [[M], [-M]],
      [[2 * M], [-2 * M]],
    ],
    'posted as at each date; income taken with nothing behind it is below 0'
  );
});
