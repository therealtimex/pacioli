/**
 * Issue 419: an account with posted rows keeps its number, as lists, returns
 * and statements of every period go by it. Only the owner's own act passes,
 * for one write. Synthetic company; every name and figure is made up.
 */
import { booksMark, noteBooksWrite } from 'agent-tools/booksMark';
import { DatabaseHandler } from 'fyo/core/dbHandler';
import { syncWithNumber } from 'models/baseModels/Account/numberChange';
import { withDbTransaction } from 'models/dbTransaction';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';

const fyo = getTestFyo();
const CASH = 'Cash';
const RENT = 'Miscellaneous Expenses';
const FREE = 'Travel Expenses';

const account = (name: string) => fyo.doc.getDoc('Account', name);
const stored = async (name: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['accountNumber'],
      filters: { name },
    })) as { accountNumber: string | null }[]
  )[0].accountNumber;
/** What `Account` says to it; what was typed doesn't stay in the cache. */
const refusal = async (name: string, values: Record<string, unknown>) => {
  const doc = await account(name);
  try {
    await doc.setMultiple(values as never);
    await doc.sync();
    return '';
  } catch (e) {
    await doc.load();
    return (e as Error).message;
  }
};
const post = async () => {
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: new Date('2026-01-05'),
  });
  await entry.append('accounts', { account: RENT, debit: fyo.pesa(100) });
  await entry.append('accounts', { account: CASH, credit: fyo.pesa(100) });
  await entry.sync();
  await entry.submit();
  return entry;
};

test('setup', async (t) => {
  await setupInstance(':memory:', getTestSetupWizardOptions(), fyo);
  t.equal(await refusal(RENT, { accountNumber: '6421' }), '', 'without rows');
  t.equal(await refusal(RENT, { accountNumber: '6422' }), '', 'and another');
  await post();
  t.end();
});

test('with posted rows, the number stays', async (t) => {
  for (const [name, accountNumber, what] of [
    [CASH, '1111', 'set'],
    [RENT, '6423', 'changed'],
    [RENT, null, 'cleared'],
    [RENT, '', 'emptied'],
  ] as [string, string | null, string][]) {
    const was = await stored(name);
    const said = await refusal(name, { accountNumber });
    t.ok(said.startsWith(`The number of ${name} can't change: it has`), what);
    t.equal(await stored(name), was, `${what}: as it was`);
  }
  t.equal(await refusal(RENT, { label: 'Small things' }), '', 'a label can');
  t.equal(await refusal(RENT, { accountNumber: '6422' }), '', 'the same one');
  t.equal(await refusal(RENT, { accountNumber: '6422 ' }), '', 'typed blanks');
  t.equal(await stored(RENT), '6422', 'typed blanks are not stored');
  const rent = await account(RENT);
  rent.accountNumber = '6422 ';
  try {
    await rent.sync();
    t.fail('a blank put in directly');
  } catch (e) {
    await rent.load();
    t.ok((e as Error).message.includes("can't change"), 'one put in directly');
  }
  t.equal(await refusal(FREE, { accountNumber: '6428' }), '', 'one without');
  t.end();
});

test('a group with posted rows under it, and rows that are reverted', async (t) => {
  const group = (await account(RENT)).parentAccount as string;
  t.ok(
    (await refusal(group, { accountNumber: '642' })).includes(
      ', under it, has'
    ),
    'the group'
  );
  const other = getTestFyo();
  await setupInstance(':memory:', getTestSetupWizardOptions(), other);
  const entry = other.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: new Date('2026-01-05'),
  });
  await entry.append('accounts', { account: RENT, debit: other.pesa(100) });
  await entry.append('accounts', { account: CASH, credit: other.pesa(100) });
  await entry.sync();
  await entry.submit();
  await entry.cancel();
  const doc = await other.doc.getDoc('Account', CASH);
  await doc.set('accountNumber', '1111');
  try {
    await doc.sync();
    t.fail('cancelled rows count too');
  } catch (e) {
    t.ok((e as Error).message.includes('posted rows'), 'cancelled rows count');
  }
  await other.close();
  t.end();
});

test("the owner's act passes, for one write", async (t) => {
  const cash = await account(CASH);
  try {
    await syncWithNumber(cash, '1111');
    t.fail('without a transaction');
  } catch (e) {
    t.ok((e as Error).message.includes('no transaction'), 'needs one');
  }
  t.equal(await stored(CASH), null, 'nothing written');

  // As the server does.
  const { written } = DatabaseHandler;
  DatabaseHandler.written = noteBooksWrite;
  const before = booksMark(fyo);
  await withDbTransaction(fyo, () => syncWithNumber(cash, '1111'));
  t.equal(await stored(CASH), '1111', 'written');
  t.notEqual(
    booksMark(fyo).split('.')[0],
    before.split('.')[0],
    'open pages say that their figures may be old'
  );
  DatabaseHandler.written = written;
  for (const accountNumber of ['1112', null])
    t.ok(await refusal(CASH, { accountNumber }), 'refused again right after');

  await withDbTransaction(fyo, () => syncWithNumber(cash, null));
  t.equal(await stored(CASH), null, 'taken back');
  t.ok(await refusal(CASH, { accountNumber: '1111' }), 'and refused again');
  t.end();
});

test('the permission is for that number and that write only', async (t) => {
  const cash = await account(CASH);
  // Another number gets in while the act writes.
  const { validate } = cash;
  cash.validate = async () => {
    cash.accountNumber = '1119';
    await validate.call(cash);
  };
  try {
    await withDbTransaction(fyo, () => syncWithNumber(cash, '1111'));
    t.fail('another number than the act has');
  } catch (e) {
    t.ok((e as Error).message.includes("can't change"), 'another number');
  }
  cash.validate = validate;
  t.equal(await stored(CASH), null, 'not written');

  // The very number of the act, on the very same document, but after it.
  const again = await account(CASH);
  await withDbTransaction(fyo, () => syncWithNumber(again, '1111'));
  await fyo.db.update('Account', { name: CASH, accountNumber: null });
  await again.load();
  await again.set('accountNumber', '1111');
  try {
    await again.sync();
    t.fail('the same number once more');
  } catch (e) {
    t.ok((e as Error).message.includes("can't change"), 'not once more');
  }
  await again.load();
  t.equal(await stored(CASH), null, 'as it was');
  t.end();
});

test('an act that fails leaves nothing open', async (t) => {
  try {
    await withDbTransaction(fyo, async () => {
      await syncWithNumber(await account(CASH), '1111');
      throw new Error('later step');
    });
    t.fail('it threw');
  } catch (e) {
    t.equal((e as Error).message, 'later step', 'undone');
  }
  t.equal(await stored(CASH), null, 'no number');
  t.notOk((await account(CASH)).accountNumber, 'nor in the cache');
  try {
    await withDbTransaction(fyo, async () =>
      syncWithNumber(await account(CASH), '6422')
    );
    t.fail('a number that is taken');
  } catch (e) {
    t.ok((e as Error).message.includes('already used by'), 'a taken number');
  }
  t.ok(await refusal(CASH, { accountNumber: '1111' }), 'still refused');
  t.end();
});

closeTestFyo(fyo, __filename);
