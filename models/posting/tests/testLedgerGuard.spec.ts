/**
 * Spike 04 / WP1.6 (Spike 03 risk 6): ledger rows are written only by a
 * posting that passed the gate, or by a named, audited ledger migration.
 */
import { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { AccountingLedgerEntry } from 'models/baseModels/AccountingLedgerEntry/AccountingLedgerEntry';
import {
  postingPermit,
  runLedgerMigration,
  withPermit,
} from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const ALE = ModelNameEnum.AccountingLedgerEntry;
const CASH = '1111 - Tiền Việt Nam';
const CAPITAL = '4111 - Vốn góp của chủ sở hữu';

async function refused(t: Test, run: () => Promise<unknown>, msg: string) {
  try {
    await run();
    t.fail(`${msg}: not refused`);
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      'LEDGER_WRITE_REFUSED',
      `${msg}: LEDGER_WRITE_REFUSED`
    );
  }
}

async function rowCount() {
  return (await fyo.db.getAllRaw(ALE, { fields: ['name'] })).length;
}

async function rows(referenceName: string) {
  return (await fyo.db.getAllRaw(ALE, {
    fields: ['name', 'account', 'debit', 'credit', 'reverted'],
    filters: { referenceName },
  })) as Record<string, unknown>[];
}

const now = new Date().toISOString();
const oneSided = () => ({
  name: 'FORGED-1',
  date: '2026-01-10T00:00:00.000Z',
  account: CASH,
  debit: fyo.pesa(5000000),
  credit: fyo.pesa(0),
  referenceType: 'JournalEntry',
  referenceName: 'JV-FORGED',
  reverted: false,
  created: now,
  createdBy: 'Administrator',
  modified: now,
  modifiedBy: 'Administrator',
});

async function postedEntry(amount: number, day: string) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts: [
      { account: CASH, debit: fyo.pesa(amount), credit: fyo.pesa(0) },
      { account: CAPITAL, debit: fyo.pesa(0), credit: fyo.pesa(amount) },
    ],
  });
  await je.sync();
  await je.submit();
  return je;
}

let posted: Doc;

test('setup', async () => {
  await setupVietnam(fyo);
});

test('allowed: a posting that passed the gate, and its cancellation', async (t) => {
  posted = await postedEntry(1000000, '2026-01-05');
  t.equal((await rows(posted.name!)).length, 2, 'submit wrote two rows');
  t.equal(
    (await rows(posted.name!)).every((r) => !r.reverted),
    true,
    'both live'
  );
});

test('refused: a one-sided row inserted directly', async (t) => {
  const before = await rowCount();
  await refused(
    t,
    () => fyo.doc.getNewDoc(ALE, oneSided()).sync(),
    "getNewDoc('AccountingLedgerEntry').sync()"
  );
  await refused(t, () => fyo.db.insert(ALE, oneSided()), 'fyo.db.insert');
  t.equal(await rowCount(), before, 'nothing written');
});

test('refused: changing, renaming or deleting a posted row directly', async (t) => {
  const [row] = await rows(posted.name!);
  const name = row.name as string;
  await refused(
    t,
    () => fyo.db.update(ALE, { name, debit: fyo.pesa(1) }),
    'fyo.db.update'
  );
  await refused(t, () => fyo.db.rename(ALE, name, 'RENAMED'), 'fyo.db.rename');
  await refused(t, () => fyo.db.delete(ALE, name), 'fyo.db.delete');
  await refused(
    t,
    () => fyo.db.deleteAll(ALE, { referenceName: posted.name! }),
    'fyo.db.deleteAll'
  );

  const doc = (await fyo.doc.getDoc(ALE, name)) as AccountingLedgerEntry;
  await doc.set('debit', fyo.pesa(7));
  await refused(t, () => doc.sync(), 'a loaded entry changed and synced');
  fyo.doc.removeFromCache(ALE, name);
  const fresh = (await fyo.doc.getDoc(ALE, name, {
    skipDocumentCache: true,
  })) as AccountingLedgerEntry;
  await refused(
    t,
    () => fresh.revert(),
    'a loaded entry reverted outside a cancel'
  );
  fyo.doc.removeFromCache(ALE, name);

  t.deepEqual(
    (await rows(posted.name!))
      .map((r) => [r.debit, r.credit, r.reverted])
      .sort(),
    [
      ['0.00000000000', '1000000.00000000000', 0],
      ['1000000.00000000000', '0.00000000000', 0],
    ],
    'the rows are unchanged'
  );
});

test('refused: a permit without the gate, or a closed one', async (t) => {
  const draft = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2026-01-06'),
    accounts: [
      { account: CASH, debit: fyo.pesa(10), credit: fyo.pesa(0) },
      { account: CAPITAL, debit: fyo.pesa(0), credit: fyo.pesa(10) },
    ],
  });
  await draft.sync();
  try {
    postingPermit(draft, 'submit');
    t.fail('a permit for a document the gate did not allow');
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      'POSTING_NOT_AUTHORISED',
      'no permit without the gate'
    );
  }

  let kept: ((map: DocValueMap) => Promise<unknown>) | null = null;
  await runLedgerMigration(
    fyo,
    { name: 'test-keep-writer', reason: 'keep the writer', by: 'test' },
    async (writer) => {
      kept = (map) => writer.insert(map);
      await Promise.resolve();
    }
  );
  await refused(
    t,
    () => kept!(oneSided()),
    "a migration's writer after the run"
  );
  await refused(
    t,
    () =>
      runLedgerMigration(
        fyo,
        { name: 'x', reason: '', by: 'test' },
        async () => {}
      ),
    'a migration without a reason'
  );
});

test('allowed: a named, audited ledger migration', async (t) => {
  const before = await rowCount();
  const { writes, run } = await runLedgerMigration(
    fyo,
    { name: 'test-correction', reason: 'a two-sided correction', by: 'test' },
    async (writer) => {
      await writer.insert({
        ...oneSided(),
        name: 'MIG-1',
        referenceName: 'JV-MIG',
      });
      await writer.insert({
        ...oneSided(),
        name: 'MIG-2',
        referenceName: 'JV-MIG',
        account: CAPITAL,
        debit: fyo.pesa(0),
        credit: fyo.pesa(5000000),
      });
      await writer.update({ name: 'MIG-2', credit: fyo.pesa(5000000) });
      await writer.delete('MIG-1');
      await writer.delete('MIG-2');
    }
  );
  t.equal(writes, 5, 'five writes');
  t.equal(await rowCount(), before, 'and the rows are gone again');

  const audit = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind', 'targetName', 'note', 'before', 'after'],
    filters: { run },
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, string | null>[];
  t.deepEqual(
    audit.map((a) => [a.kind, a.targetName]),
    [
      ['LedgerMigration', null],
      ['LedgerEntryAdded', 'MIG-1'],
      ['LedgerEntryAdded', 'MIG-2'],
      ['LedgerEntryChanged', 'MIG-2'],
      ['LedgerEntryRemoved', 'MIG-1'],
      ['LedgerEntryRemoved', 'MIG-2'],
    ],
    'the run and every row written are recorded'
  );
  t.equal(audit[0].note, 'test: a two-sided correction', 'who and why');
  t.ok(
    audit[4].before && audit[4].after === null,
    'a removed row keeps its before value'
  );
});

test('allowed: cancelling, then deleting a cancelled document (audited)', async (t) => {
  await (posted as Doc).cancel();
  const after = await rows(posted.name!);
  t.equal(after.length, 4, 'cancel wrote the reversal');
  t.ok(
    after.every((r) => !!r.reverted),
    'all reverted'
  );

  await posted.delete();
  t.equal(
    (await rows(posted.name!)).length,
    0,
    'deleting the cancelled entry removed its rows'
  );
  const audit = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind'],
    filters: { source: 'delete-cancelled-document' },
  })) as { kind: string }[];
  t.deepEqual(
    audit.map((a) => a.kind).sort(),
    [
      'LedgerEntryRemoved',
      'LedgerEntryRemoved',
      'LedgerEntryRemoved',
      'LedgerEntryRemoved',
      'LedgerMigration',
    ],
    'through the audited route'
  );
});

test('r2 decision 6: a migration permit works only through its writer', async (t) => {
  const before = await rowCount();
  let audited = 0;
  const run = await runLedgerMigration(
    fyo,
    { name: 'probe-direct-permit', reason: 'test', by: 'test' },
    async (writer) => {
      await refused(
        t,
        () =>
          fyo.db.insert(
            ALE,
            withPermit({ ...oneSided(), name: 'FORGED-2' }, writer.permit)
          ),
        "fyo.db.insert with the writer's permit, not through the writer"
      );
      await refused(
        t,
        () => fyo.db.delete(ALE, 'FORGED-2', writer.permit),
        "fyo.db.delete with the writer's permit"
      );
      audited = (
        await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
          fields: ['name'],
          filters: { source: 'probe-direct-permit' },
        })
      ).length;
    }
  );
  t.equal(await rowCount(), before, 'nothing written');
  t.equal(run.writes, 0, 'the run counts no writes');
  t.equal(audited, 1, 'only the run itself is recorded');
});

test('r2 decision 6: audit records are insert-only', async (t) => {
  const [record] = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'note'],
    limit: 1,
  })) as { name: string; note: string }[];
  t.ok(record, `an audit record exists (${record?.name})`);
  const immutable = async (run: () => Promise<unknown>, msg: string) => {
    try {
      await run();
      t.fail(`${msg}: allowed`);
    } catch (error) {
      t.equal(
        (error as { code?: string }).code,
        'AUDIT_RECORD_IMMUTABLE',
        `${msg}: AUDIT_RECORD_IMMUTABLE`
      );
    }
  };

  await immutable(
    () =>
      fyo.db.update(ModelNameEnum.AuditRecord, {
        name: record.name,
        note: 'changed',
      }),
    'fyo.db.update'
  );
  await immutable(
    () => fyo.db.delete(ModelNameEnum.AuditRecord, record.name),
    'fyo.db.delete'
  );
  await immutable(
    () => fyo.db.deleteAll(ModelNameEnum.AuditRecord, { name: record.name }),
    'fyo.db.deleteAll'
  );
  await immutable(
    () =>
      fyo.db.rename(ModelNameEnum.AuditRecord, record.name, `${record.name}x`),
    'fyo.db.rename'
  );
  const doc = await fyo.doc.getDoc(ModelNameEnum.AuditRecord, record.name);
  await immutable(async () => {
    await doc.set('note', 'changed');
    await doc.sync();
  }, 'a doc edit');
  await immutable(() => doc.delete(), 'a doc delete');
  fyo.doc.removeFromCache(ModelNameEnum.AuditRecord, record.name);
  const [after] = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['note'],
    filters: { name: record.name },
  })) as { note: string }[];
  t.equal(after?.note, record.note, 'the record is unchanged');

  await fyo.doc
    .getNewDoc(ModelNameEnum.AuditRecord, {
      name: 'probe-insert#0',
      run: 'probe-insert',
      source: 'test',
      kind: 'LedgerMigration',
      note: 'inserting is allowed',
    })
    .sync();
  t.ok(
    await fyo.db.exists(ModelNameEnum.AuditRecord, 'probe-insert#0'),
    'inserting is allowed'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
