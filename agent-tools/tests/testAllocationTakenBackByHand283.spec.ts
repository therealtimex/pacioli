/**
 * Task al1 (#282, #283): files where the owner followed the public advice
 * before the fixes. The month was posted for all schedules, and a second
 * entry the same day, naming no schedule, took the one schedule's amount
 * back. The words must not ask for the same correction twice.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { linesOf } from './allocationCompany';
import { Any } from './fa3Company';
import { M, returnsCompany } from './returnsCompany';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
type Company = Awaited<ReturnType<typeof returnsCompany>>;
const both = (
  title: string,
  run: (t: test.Test, c: Company, sale: boolean) => Promise<void>
) => {
  for (const sale of [false, true])
    test(`${sale ? 'income' : 'costs'}: ${title}`, async (t) => {
      const fyo = getTestFyo({ postingGate: approvalsPostingGate });
      t.teardown(() => fyo.close());
      await run(t, await returnsCompany(fyo, sale), sale);
    });
};
const ledger = (v: Any) =>
  (v.ledger as Any[]).map((l) => [Number(l.ledger), Number(l.remaining)]);

both('cancelled, two months taken back by hand', async (t, c, sale) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  await c.plan('B', await c.invoice('2026-03-02', 12), { months: 12 });
  const posted = [];
  for (const m of ['2026-03', '2026-04'])
    posted.push((await c.month(m)).journalEntry.name as string);
  // Posted after the cancel, as was possible before #282.
  await c
    .knex(sale ? 'SalesInvoice' : 'PurchaseInvoice')
    .where({ name: a })
    .update({ cancelled: 1 });
  await c.knex('AccountingLedgerEntry').where({ referenceName: a }).del();
  const account = c.acc(sale ? '3387' : '242');

  await c.byHand('2026-03-31', 1);
  const part = await c.at('2026-04-30');
  const [x] = part.sourceCancelled as Any[];
  t.deepEqual([ledger(part), part.ties], [[[9 * M, 10 * M]], false], 'March');
  t.deepEqual(x.postedEntries, posted, 'one of two: the entries are named');
  t.ok(
    x.words.en.includes(`${account} is 1,000,000 below`) &&
      x.words.en.includes('take back only the 1,000,000 that is missing') &&
      x.words.vi.includes('chỉ ghi giảm thêm 1.000.000 còn thiếu'),
    `with what is left to correct: ${x.words.en} / ${x.words.vi}`
  );

  await c.byHand('2026-04-30', 1);
  const v = await c.at('2026-04-30');
  const [y] = v.sourceCancelled as Any[];
  t.deepEqual([ledger(v), v.ties], [[[10 * M, 10 * M]], true], 'and April');
  t.deepEqual(y.postedEntries, [], 'nothing is left to tell again');
  t.ok(
    y.words.en.includes(`${account} already agrees`) &&
      y.words.en.includes('nothing to correct') &&
      !/ask your accountant/.test(y.words.en) &&
      y.words.vi.includes('không cần điều chỉnh') &&
      !y.words.vi.includes('nhờ kế toán'),
    `no second correction is asked for: ${y.words.en} / ${y.words.vi}`
  );
  const may = await c.month('2026-05');
  t.deepEqual(linesOf(may), [['B', M]], 'May is the other one’s only');
  t.ok(
    may.sourceCancelled[0].words.en.includes('nothing to correct'),
    'and the draft’s answer says the same'
  );
  t.ok((await c.at('2026-05-31')).ties, 'and it still ties');
});

both('all returned, the months taken back by hand', async (t, c, sale) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  await c.month('2026-03');
  await c.month('2026-04');
  const back = await c.giveBack(a, '2026-04-03', 6);
  await c.byHand('2026-03-31', 1);
  const w = (await c.at('2026-04-30')).returned[0].words;
  t.ok(
    w.en.includes('is 1,000,000 below what the schedules expect') &&
      w.en.includes('take back only the 1,000,000 that is missing') &&
      w.vi.includes('chỉ ghi giảm thêm 1.000.000 còn thiếu'),
    `one of two: only the other is asked for: ${w.en} / ${w.vi}`
  );
  await c.byHand('2026-04-30', 1);
  const v = await c.at('2026-04-30');
  const [x] = v.returned as Any[];
  t.deepEqual(
    [x.state, ledger(v), v.ties],
    ['too-much-booked', [[0, 0]], true],
    'the account is right'
  );
  const account = c.acc(sale ? '3387' : '242');
  t.ok(
    x.words.en.includes(back) &&
      x.words.en.includes(`${account} already agrees`) &&
      !/ask your accountant|cancel/.test(x.words.en) &&
      x.words.vi.includes('không cần điều chỉnh') &&
      !/hủy|nhờ kế toán/.test(x.words.vi),
    `and that is said, with nothing asked: ${x.words.en} / ${x.words.vi}`
  );
});

both('cancelled, a later month not taken back yet', async (t, c, sale) => {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  await c.month('2026-03');
  await c.month('2026-04');
  await c
    .knex(sale ? 'SalesInvoice' : 'PurchaseInvoice')
    .where({ name: a })
    .update({ cancelled: 1 });
  await c.knex('AccountingLedgerEntry').where({ referenceName: a }).del();
  await c.byHand('2026-03-31', 1);
  const v = await c.at('2026-03-31');
  t.ok(v.ties, 'as at March the account is right');
  t.notOk(
    v.sourceCancelled[0].words.en.includes('nothing to correct'),
    'but April is still to be corrected, and the words cover every date'
  );
});

both('beside schedules that a return stopped', async (t, c, sale) => {
  const shared = await c.invoice('2026-03-02', 6);
  await c.plan('A', shared, { total: '3000000' });
  await c.plan('B', shared, { total: '3000000' });
  const gone = await c.invoice('2026-03-02', 6);
  await c.plan('C', gone);
  await c.month('2026-03');
  await c.giveBack(shared, '2026-04-03', 2);
  await c.plan('N', shared, {
    total: '3000000',
    startMonth: '2026-04',
    months: 5,
  });
  await c
    .knex(sale ? 'SalesInvoice' : 'PurchaseInvoice')
    .where({ name: gone })
    .update({ cancelled: 1 });
  await c.knex('AccountingLedgerEntry').where({ referenceName: gone }).del();
  await c.byHand('2026-03-31', 1);
  const v = await c.at('2026-04-30');
  t.deepEqual(
    [(v.returned as Any[]).map((x) => x.state), ledger(v), v.ties],
    [['stopped', 'stopped'], [[3 * M, 3 * M]], true],
    'the new one spreads what is left'
  );
  t.ok(
    v.sourceCancelled[0].words.en.includes('nothing to correct'),
    'the stopped ones expect nothing, so the account agrees'
  );
});

/** Millions booked in all by the end of each month, on the cost or income. */
const MONTHS = ['03', '04', '05', '06', '07', '08'];
const ends = (m: string) =>
  `2026-${m}-${['04', '06'].includes(m) ? '30' : '31'}`;
async function booked(c: Company, sale: boolean): Promise<number[]> {
  const rows = (await c
    .knex('AccountingLedgerEntry')
    .where({ account: c.acc(sale ? '5113' : '6422') })) as Any[];
  return MONTHS.map((m) => {
    const by = new Date(`${ends(m)}T23:59:59`).getTime();
    const sum = rows
      .filter((r) => !r.reverted && new Date(r.date as string).getTime() < by)
      .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);
    return Math.round((sum * (sale ? -1 : 1)) / 1000) / 1000;
  });
}
/** Six million over six months; March to May posted in full by the old
 * version, then `back` million returned in April and `hand` taken back. */
async function advised(c: Company, back: number, hand: [string, number][]) {
  const a = await c.invoice('2026-03-02', 6);
  await c.plan('A', a);
  const months: string[] = [];
  for (const m of ['2026-03', '2026-04', '2026-05'])
    months.push((await c.month(m)).journalEntry.name as string);
  await c.giveBack(a, '2026-04-03', back);
  const hands: string[] = [];
  for (const [m, amount] of hand) hands.push(await c.byHand(ends(m), amount));
  return { months, hands };
}
const RIGHT = [1, 1.6, 2.2, 2.8, 3.4, 4];
const enOf = (v: Any): string => v.returned[0].words.en as string;
const viOf = (v: Any): string => v.returned[0].words.vi as string;
const TWICE = 'it is being corrected twice';

both('part returned: cancel both kinds, draft again', async (t, c, sale) => {
  const { months, hands } = await advised(c, 2, [
    ['04', 0.4],
    ['05', 0.4],
  ]);
  const v = await c.at(ends('05'));
  t.deepEqual([ledger(v), v.ties], [[[1.8 * M, M]], false], '0.8 too high');
  t.ok(
    enOf(v).includes('had 800,000 more posted') &&
      enOf(v).includes('is 800,000 above') &&
      enOf(v).includes(TWICE) &&
      enOf(v).includes('every month after them again') &&
      viOf(v).includes('đang bị điều chỉnh hai lần'),
    `the way back: ${enOf(v)} / ${viOf(v)}`
  );
  for (const name of [...hands, months[2], months[1]]) await c.cancel(name);
  for (const m of MONTHS.slice(1)) await c.month(`2026-${m}`);
  t.deepEqual(await booked(c, sale), RIGHT, 'every month is right');
  const w = await c.at(ends('08'));
  t.deepEqual([ledger(w), w.ties], [[[0, 0]], true], 'and nothing is left');
  t.notOk(enOf(w).includes('more posted'), 'nor said');
});

both('part returned: closed months, moved by hand', async (t, c, sale) => {
  await advised(c, 2, [
    ['04', 0.4],
    ['05', 0.4],
  ]);
  await c.month('2026-06');
  await c.byHand(ends('06'), -0.6);
  const june = await c.at(ends('06'));
  t.ok(
    enOf(june).includes('is 200,000 above') &&
      enOf(june).includes('to move 200,000 from'),
    `what is left to move shrinks: ${enOf(june)}`
  );
  await c.month('2026-07');
  await c.byHand(ends('07'), -0.2);
  await c.month('2026-08');
  t.deepEqual(await booked(c, sale), RIGHT, 'every month is right');
  const w = await c.at(ends('08'));
  t.deepEqual([w.ties, enOf(w).includes('posted than')], [true, false], 'done');
});

both('part returned: nothing done', async (t, c) => {
  await advised(c, 2, [
    ['04', 0.4],
    ['05', 0.4],
  ]);
  for (const m of ['06', '07', '08']) await c.month(`2026-${m}`);
  const v = await c.at('2026-09-30');
  t.deepEqual(ledger(v), [[0.8 * M, 0]], '0.8 stays on the account');
  t.ok(enOf(v).includes(TWICE), 'and it is still said after the last month');
});

both('part returned late, not corrected by hand', async (t, c) => {
  await advised(c, 2, []);
  const v = await c.at(ends('05'));
  t.ok(
    v.ties &&
      enOf(v).includes('has 800,000 more posted') &&
      enOf(v).includes("Don't take it back with a journal entry") &&
      viOf(v).includes('Đừng ghi giảm bằng bút toán khác'),
    `ahead: it says not to: ${enOf(v)} / ${viOf(v)}`
  );
  const june = await c.month('2026-06');
  t.ok(
    enOf(june).includes('has 200,000 more posted'),
    'the draft’s answer counts to its own month'
  );
  await c.month('2026-07');
  t.notOk(enOf(await c.at(ends('07'))).includes('posted than'), 'made up');
  // An amount on the account that is in no schedule.
  await c.byHand(ends('07'), 0.5);
  const w = await c.at(ends('07'));
  t.ok(
    enOf(w).includes('had 800,000 more posted') &&
      enOf(w).includes('is 500,000 above') &&
      enOf(w).includes('If there are no such entries, there is nothing'),
    'it can’t be told apart, so the words say if'
  );
  await c.byHand(ends('07'), 0.5);
  const more = enOf(await c.at(ends('07')));
  t.ok(
    more.includes('is 800,000 above') && more.includes('to move 800,000 from'),
    'and never more than the schedule was ahead'
  );
});

both('more returned than is left, taken back rightly', async (t, c, sale) => {
  const { months, hands } = await advised(c, 4, [
    ['04', 0.8],
    ['05', 0.8],
  ]);
  const v = await c.at(ends('05'));
  t.deepEqual(
    [(v.returned as Any[])[0].state, ledger(v)],
    ['too-much-booked', [[0.6 * M, 0]]],
    '0.6 would never be booked'
  );
  t.ok(
    enOf(v).includes('is 600,000 above') &&
      enOf(v).includes('cancel those entries and the allocations') &&
      enOf(v).includes('over the months A has left') &&
      !enOf(v).includes('leave it.') &&
      viOf(v).includes('đang cao hơn 600.000'),
    `the way back: ${enOf(v)} / ${viOf(v)}`
  );
  for (const name of [...hands, months[2], months[1]]) await c.cancel(name);
  for (const m of MONTHS.slice(1)) await c.month(`2026-${m}`);
  t.deepEqual(
    await booked(c, sale),
    [1, 1.2, 1.4, 1.6, 1.8, 2],
    'as it should'
  );
  t.ok((await c.at(ends('08'))).ties, 'and it ties');
});

both('all returned, March not taken back', async (t, c) => {
  await advised(c, 6, []);
  const none = enOf(await c.at(ends('05')));
  t.ok(
    none.includes('drafted for it. Cancel all its allocations') &&
      !none.includes('journal entry'),
    `nothing taken back: the plain way: ${none}`
  );
  await c.byHand(ends('04'), 1);
  await c.byHand(ends('05'), 1);
  const v = await c.at(ends('05'));
  t.deepEqual(ledger(v), [[-M, 0]], 'March is left');
  t.ok(
    enOf(v).includes('take back only the 1,000,000 that is missing'),
    enOf(v)
  );
  await c.byHand(ends('05'), 1);
  const w = await c.at(ends('05'));
  t.ok(w.ties && enOf(w).includes('nothing to correct'), 'then it is right');
});

both(
  'cancelled, on an account that holds something else',
  async (t, c, sale) => {
    const a = await c.invoice('2026-03-02', 6);
    await c.plan('A', a);
    await c.month('2026-03');
    await c
      .knex(sale ? 'SalesInvoice' : 'PurchaseInvoice')
      .where({ name: a })
      .update({ cancelled: 1 });
    await c.knex('AccountingLedgerEntry').where({ referenceName: a }).del();
    const first = (await c.at('2026-03-31')).sourceCancelled[0].words.en;
    t.ok(
      first.includes('are still posted: ask your accountant to cancel them'),
      'nothing taken back: the plain way'
    );
    await c.byHand('2026-03-31', 3);
    const { en, vi } = (await c.at('2026-03-31')).sourceCancelled[0].words;
    t.ok(
      en.includes('already taken them back, leave them') &&
        en.includes('is 2,000,000 above') &&
        vi.includes('đang cao hơn 2.000.000'),
      `above: ${en} / ${vi}`
    );
  }
);

both('beside one booked above its total', async (t, c, sale) => {
  const table = sale ? 'SalesInvoice' : 'PurchaseInvoice';
  const gone = await c.invoice('2026-03-02', 6);
  await c.plan('C', gone);
  // Returned in part before its schedule was made: no return changes it.
  const less = await c.invoice('2026-03-02', 6);
  await c.giveBack(less, '2026-03-03', 3);
  await c.plan('N', less, { total: '3000000', months: 1 });
  await c.month('2026-03');
  await c.knex('AllocationSchedule').where({ name: 'N' }).update({
    total: '2000000.00000000000',
  });
  await c.knex(table).where({ name: gone }).update({ cancelled: 1 });
  await c.knex('AccountingLedgerEntry').where({ referenceName: gone }).del();
  const v = await c.at('2026-03-31');
  t.deepEqual([ledger(v), v.returned], [[[-M, -M]], undefined], 'N is 1 above');
  t.equal(
    v.ledger[0].ledger === v.ledger[0].remaining,
    v.sourceCancelled[0].words.en.includes('nothing to correct'),
    `the words follow the comparison: ${v.sourceCancelled[0].words.en}`
  );
});

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
