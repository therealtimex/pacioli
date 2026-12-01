/**
 * Pacioli (lead core2-task r18; tools-dev's farm finding): a ledger
 * migration's run is unique per call, also within one millisecond, and
 * deleting a cancelled document with its ledger rows is one transaction.
 *
 * Before, `runLedgerMigration` named its run `ledgerMigration:<name>@<ISO>`;
 * two runs of one name in a millisecond (two cancelled documents deleted
 * back to back on a fast host) collided on `AuditRecord.name` (`…#0`), and
 * because the document row was deleted before the migration, the second
 * document was left deleted with its reverted ledger rows behind.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { runLedgerMigration } from '../ledgerGuard';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const FROZEN = '2026-12-01T01:46:26.024Z';
/** Runs `fn` with every `Date#toISOString` answering one instant. */
async function frozen<T>(fn: () => Promise<T>): Promise<T> {
  const real = Date.prototype.toISOString;
  Date.prototype.toISOString = function () {
    return FROZEN;
  };
  try {
    return await fn();
  } finally {
    Date.prototype.toISOString = real;
  }
}

const migrations = async (source: string) =>
  (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'run'],
    filters: { kind: 'LedgerMigration', source },
  })) as { name: string; run: string }[];

let debit = '';
let credit = '';

async function cancelledEntry(amount: number): Promise<Doc> {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date('2026-05-04T00:00:00'),
  });
  await je.append('accounts', { account: debit, debit: fyo.pesa(amount) });
  await je.append('accounts', { account: credit, credit: fyo.pesa(amount) });
  await je.sync();
  await je.submit();
  await je.cancel();
  return je;
}

const ledgerRows = async (name: string) =>
  (
    await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
      filters: { referenceName: name },
    })
  ).length;

test('accounts', async (t) => {
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { isGroup: false, rootType },
        limit: 1,
      })) as { name: string }[]
    )[0].name;
  debit = await leaf('Asset');
  credit = await leaf('Income');
  t.ok(debit && credit, `${debit} / ${credit}`);
});

test('two migrations of one name in one millisecond both run, with distinct runs', async (t) => {
  const runs = await frozen(async () => {
    const a = await runLedgerMigration(
      fyo,
      { name: 'pin-same-ms', reason: 'first', by: 'core-dev-2' },
      async () => 'a'
    );
    const b = await runLedgerMigration(
      fyo,
      { name: 'pin-same-ms', reason: 'second', by: 'core-dev-2' },
      async () => 'b'
    );
    return [a.run, b.run];
  });
  t.notEqual(runs[0], runs[1], `distinct: ${runs.join(' / ')}`);
  t.ok(
    runs.every((r) => r.startsWith(`ledgerMigration:pin-same-ms@${FROZEN}+`)),
    'each still starts ledgerMigration:<name>@<ISO time>'
  );
  t.equal(
    (await migrations('pin-same-ms')).length,
    2,
    'two LedgerMigration records'
  );
});

test('the counter alone keeps two runs apart (lead r23, verifier-2 r44 note 1): Math.random fixed too', async (t) => {
  const realRandom = Math.random;
  Math.random = () => 0.5;
  let runs: string[] = [];
  try {
    runs = await frozen(async () => {
      const a = await runLedgerMigration(
        fyo,
        { name: 'pin-counter', reason: 'first', by: 'core-dev-2' },
        async () => 'a'
      );
      const b = await runLedgerMigration(
        fyo,
        { name: 'pin-counter', reason: 'second', by: 'core-dev-2' },
        async () => 'b'
      );
      return [a.run, b.run];
    });
  } finally {
    Math.random = realRandom;
  }
  t.notEqual(
    runs[0],
    runs[1],
    `same instant, same random tag, still distinct: ${runs.join(' / ')}`
  );
});

test("two cancelled documents deleted back to back in one millisecond (tools-dev's case): both deleted, each with its rows and its own run", async (t) => {
  const a = await cancelledEntry(70);
  const b = await cancelledEntry(80);
  t.ok(
    (await ledgerRows(a.name!)) > 0 && (await ledgerRows(b.name!)) > 0,
    'both have reverted ledger rows'
  );
  const before = (await migrations('delete-cancelled-document')).length;
  await frozen(async () => {
    await a.delete();
    await b.delete();
  });
  t.deepEqual(
    [
      await fyo.db.exists(ModelNameEnum.JournalEntry, a.name!),
      await fyo.db.exists(ModelNameEnum.JournalEntry, b.name!),
      await ledgerRows(a.name!),
      await ledgerRows(b.name!),
    ],
    [false, false, 0, 0],
    'both documents and all their rows deleted'
  );
  const runs = (await migrations('delete-cancelled-document'))
    .slice(before)
    .map((r) => r.run);
  t.equal(new Set(runs).size, 2, `two distinct runs: ${runs.join(' / ')}`);
});

test('a delete whose ledger migration fails is rolled back whole: the document, its rows and the audit stay as they were', async (t) => {
  const c = await cancelledEntry(90);
  const rows = await ledgerRows(c.name!);
  const before = (await migrations('delete-cancelled-document')).length;
  const db = fyo.db as Any;
  const realDelete = db.delete;
  db.delete = async function (schemaName: string, ...rest: unknown[]) {
    if (schemaName === ModelNameEnum.AccountingLedgerEntry) {
      throw new Error('stub: ledger row delete failed');
    }
    return realDelete.call(this, schemaName, ...rest);
  };
  let error: unknown = null;
  try {
    await c.delete();
  } catch (e) {
    error = e;
  } finally {
    db.delete = realDelete;
  }
  t.ok(
    String((error as Error)?.message).includes(
      'stub: ledger row delete failed'
    ),
    'the delete fails with the migration'
  );
  t.deepEqual(
    [
      await fyo.db.exists(ModelNameEnum.JournalEntry, c.name!),
      await ledgerRows(c.name!),
      (await migrations('delete-cancelled-document')).length,
    ],
    [true, rows, before],
    'the document is still there, with its rows, and no migration was recorded'
  );
  const again = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, c.name!, {
    skipDocumentCache: true,
  });
  await again.delete();
  t.deepEqual(
    [
      await fyo.db.exists(ModelNameEnum.JournalEntry, c.name!),
      await ledgerRows(c.name!),
    ],
    [false, 0],
    'deleted again: now whole'
  );
});

closeTestFyo(fyo, __filename);
