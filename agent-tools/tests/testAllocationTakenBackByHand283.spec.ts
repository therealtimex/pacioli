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
    x.words.en.includes(`${account} doesn't agree`) &&
      x.words.en.includes('differs by 1,000,000') &&
      x.words.en.includes('correct only the rest') &&
      x.words.vi.includes('chênh lệch 1.000.000'),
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
    /If a journal entry has already put this right/.test(w.en),
    'not yet right: the way back, as before'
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

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
