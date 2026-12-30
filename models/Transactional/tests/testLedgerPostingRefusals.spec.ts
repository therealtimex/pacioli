/**
 * Two refusals of LedgerPosting: a row that holds less than is taken off it,
 * and a posting date that is no day. Nothing changes in either case.
 *
 * All figures are made up (shared rule 9).
 */
import { ValidationError } from 'fyo/utils/errors';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { Transactional } from 'models/Transactional/Transactional';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const postingOf = () =>
  new LedgerPosting(
    fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: '2026-03-10',
    }) as Transactional,
    fyo
  );
const rows = (posting: LedgerPosting) =>
  posting.entries.map((e) => [e.account, e.debit!.float, e.credit!.float]);
const refused = async (fn: () => unknown) => {
  try {
    await fn();
  } catch (err) {
    return err as Error;
  }
  return null;
};

test('no more is taken off a row than it holds', async (t) => {
  const posting = postingOf();
  await posting.debit('Cash', fyo.pesa(100));
  await posting.credit('Sales', fyo.pesa(100));
  const both = [
    ['Cash', 100, 0],
    ['Sales', 0, 100],
  ];
  for (const [side, account, amount, what] of [
    ['debit', 'Cash', 100.01, 'one cent more than it holds'],
    ['credit', 'Cash', 1, 'the side it has no row on'],
    ['debit', 'Bank', 1, 'an account without a row'],
  ] as const) {
    const err = await refused(() =>
      posting.takeOff(side, account, fyo.pesa(amount))
    );
    t.ok(err instanceof ValidationError, what);
    t.ok(
      err?.message.includes(`off ${account}: its row holds less`),
      err?.message
    );
    t.deepEqual(rows(posting), both, 'the rows are as they were');
  }
  await posting.takeOff('debit', 'Cash', fyo.pesa(40));
  t.deepEqual(rows(posting)[0], ['Cash', 60, 0], 'less: the rest stays');
  await posting.takeOff('debit', 'Cash', fyo.pesa(60));
  t.deepEqual(rows(posting), [both[1]], 'all of it: the row is gone');
  t.end();
});

test('a posting date that is no day is refused', async (t) => {
  const posting = postingOf();
  for (const date of ['not a day', '', new Date('not a day')]) {
    const err = await refused(() => posting.timezoneDateTimeAdjuster(date));
    t.ok(err instanceof ValidationError, String(date) || 'empty');
    t.match(err?.message ?? '', /^Invalid posting date:/);
  }
  t.equal(
    posting.timezoneDateTimeAdjuster('2026-03-10').toISOString(),
    '2026-03-10T00:00:00.000Z',
    'a day is the day itself'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
