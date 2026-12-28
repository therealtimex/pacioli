/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 371: what a posted document posted is read once while one question
 * runs, and never after it or after something was written.
 */
import test from 'tape';
import { DatabaseHandler } from 'fyo/core/dbHandler';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { closeTestFyo, setupTestFyo, getTestFyo } from 'tests/helpers';
import { inOneRead, readOnce } from '../readOnce';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const docOf = (
  is: Partial<Record<'submitted' | 'cancelled' | 'dirty', true>>
) =>
  ({
    fyo,
    submitted: false,
    cancelled: false,
    dirty: false,
    ...is,
  } as any as Doc);

/** How often `run` reads. */
function reader() {
  let n = 0;
  return { read: () => Promise.resolve(++n), count: () => n };
}

test('once in a question, again in the next', async (t) => {
  const doc = docOf({ submitted: true });
  const { read, count } = reader();
  await readOnce(doc, 'x', read);
  await readOnce(doc, 'x', read);
  t.equal(count(), 2, 'outside a question nothing is kept');
  await inOneRead(fyo, async () => {
    await readOnce(doc, 'x', read);
    await inOneRead(fyo, () => readOnce(doc, 'x', read));
    await readOnce(doc, 'x', read);
    t.equal(count(), 3, 'once, also from a question within it');
    await readOnce(doc, 'y', read);
    t.equal(count(), 4, 'another reading is its own');
  });
  await inOneRead(fyo, () => readOnce(doc, 'x', read));
  t.equal(count(), 5, 'the next question reads again');
  await inOneRead(fyo, () => Promise.reject(new Error('no'))).catch(() => null);
  await readOnce(doc, 'x', read);
  t.equal(count(), 6, 'one that failed has ended too');
});

test('only posted documents', async (t) => {
  for (const is of [
    {},
    { submitted: true, cancelled: true },
    { submitted: true, dirty: true },
  ] as const) {
    const { read, count } = reader();
    const doc = docOf(is);
    await inOneRead(fyo, async () => {
      await readOnce(doc, 'x', read);
      await readOnce(doc, 'x', read);
    });
    t.equal(count(), 2, JSON.stringify(is));
  }
});

test('read again after each kind of write', async (t) => {
  const doc = docOf({ submitted: true });
  const type = ModelNameEnum.Party;
  const name = 'Read once';
  const by = 'test';
  const at = new Date('2026-12-01T00:00:00');
  const row = {
    ...{ name, role: 'Both' },
    ...{ createdBy: by, modifiedBy: by, created: at, modified: at },
  };
  const writes: [string, () => Promise<unknown>][] = [
    ['insert', () => fyo.db.insert(type, row)],
    ['update', () => fyo.db.update(type, { name, role: 'Customer' })],
    ['rename', () => fyo.db.rename(type, name, `${name} 2`)],
    ['delete', () => fyo.db.delete(type, `${name} 2`)],
    ['deleteAll', () => fyo.db.deleteAll(type, { name })],
    [
      'updateOneWay',
      () =>
        fyo.db.updateOneWay('PasskeyChallenge', 'none', 'usedAt', {
          usedAt: at.toISOString(),
        }),
    ],
    [
      'updateIfStill',
      () =>
        fyo.db.updateIfStill(
          'SignInUser',
          { name: 'none', isTemporary: 1 },
          { isTemporary: 0 }
        ),
    ],
  ];
  for (const [what, write] of writes) {
    const { read, count } = reader();
    await inOneRead(fyo, async () => {
      await readOnce(doc, 'x', read);
      await write();
      await readOnce(doc, 'x', read);
      await fyo.db.getAllRaw(type);
      await readOnce(doc, 'x', read);
    });
    t.equal(count(), 2, what);
  }
});

test('every method that writes is counted', (t) => {
  /** Tried above, but for the rollback: it is tried below. */
  const writes =
    'insert rename update updateOneWay updateIfStill delete deleteAll rollbackToSavepoint';
  /** They change no rows, or open and close a file. */
  const others = [
    'constructor schemaMap fieldMap isConnected',
    'createNewDatabase connectToDatabase init translateSchemaMap purgeCache',
    'close savepoint releaseSavepoint readWhatIfMarker writesTo overwriteFreed',
    // Issue 310: the same rows again, in tables that no document reads.
    'writeAnew',
    'get getAll getAllRaw getSingleValues count exists getLastInserted',
    'getTopExpenses getTotalOutstanding getCashflow getIncomeAndExpenses',
    'getTotalCreditAndDebit getStockQuantity getReturnBalanceItemsQty',
    'getPOSTransactedAmount getLedgerStamp',
    // Issue 361: their own table alone, which no document reads.
    'beforeLedgerAct ledgerAct ledgerChecked ledgerSteps ledgerHistory hasLedgerRecord',
    'ledgerValues ledgerNames ledgerSays ledgerEnd lastLedgerLink quickCheck tablesOfFile',
    // Issue 429: reads a counter of the file's connection.
    'rowsWritten',
  ].join(' ');
  t.deepEqual(
    Object.getOwnPropertyNames(DatabaseHandler.prototype).sort(),
    `${writes} ${others}`.split(' ').sort(),
    'a new one that writes counts in `writes` (dbHandler.ts), then is named here'
  );
  t.end();
});

test('a rollback counts too', async (t) => {
  await fyo.db.savepoint('once');
  const was = fyo.db.writes;
  await fyo.db.rollbackToSavepoint('once');
  t.ok(fyo.db.writes > was);
});

closeTestFyo(fyo, __filename);
