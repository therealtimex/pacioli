/**
 * Pacioli (#46, lead core2-task r38): a ledger permit is good only for the
 * company (Fyo) it was issued for. Two companies in one process: A's
 * posting, redirected to write its rows into B with A's permit, is refused
 * (LEDGER_WRITE_REFUSED) and nothing is written in either; with the
 * redirect gone, each company posts as before. A migration's permit, used
 * on another company's rows, is refused as that company's (verifier-2 r55
 * note 1). Synthetic test companies.
 */
import type { Fyo } from 'fyo';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const a = getTestFyo();
const b = getTestFyo();
setupTestFyo(a, `${__filename}-A`);
setupTestFyo(b, `${__filename}-B`);

const rows = async (fyo: Fyo) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
    })) as Any[]
  ).length;
const leaf = async (fyo: Fyo, filters: Record<string, unknown>) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { isGroup: false, ...filters },
      limit: 1,
    })) as Any[]
  )[0].name as string;
const journal = async (fyo: Fyo, amount: number) => {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-04',
  }) as Any;
  await je.append('accounts', {
    account: await leaf(fyo, { rootType: 'Expense' }),
    debit: fyo.pesa(amount),
  });
  await je.append('accounts', {
    account: await leaf(fyo, { accountType: 'Cash' }),
    credit: fyo.pesa(amount),
  });
  await je.sync();
  return je;
};

test("A's permit used to write into B: refused, nothing written in either", async (t) => {
  const je = await journal(a, 100);
  const before = [await rows(a), await rows(b)];
  const proto = LedgerPosting.prototype as Any;
  const original = proto._syncLedgerEntries;
  // The redirect: A's posting writes its rows through B's database, with
  // the permit A's gate issued.
  proto._syncLedgerEntries = async function (this: Any, permit: unknown) {
    for (const entry of this.entries) {
      const copy = b.doc.getNewDoc(
        ModelNameEnum.AccountingLedgerEntry,
        entry.getValidDict(false, true)
      ) as Any;
      copy.ledgerPermit = permit;
      await copy.sync();
    }
  };
  let error: Any = null;
  try {
    await je.submit();
  } catch (e) {
    error = e;
  } finally {
    proto._syncLedgerEntries = original;
  }
  t.equal(
    error?.name,
    'LedgerWriteRefusedError',
    'refused: LedgerWriteRefusedError'
  );
  t.match(
    String(error?.message),
    /with a permit issued for another company \(JournalEntry .* submit\)/,
    "naming the permit as another company's"
  );
  t.deepEqual(
    [await rows(a), await rows(b)],
    before,
    'nothing written in A or B'
  );
  t.equal(
    Number(
      (
        (await a.db.getAllRaw(ModelNameEnum.JournalEntry, {
          fields: ['submitted'],
          filters: { name: je.name },
        })) as Any[]
      )[0].submitted
    ),
    0,
    "A's entry stays a draft (the submit is all or nothing)"
  );
});

test('each company posts its own as before', async (t) => {
  const ja = await journal(a, 70);
  await ja.submit();
  const jb = await journal(b, 30);
  await jb.submit();
  t.deepEqual(
    [
      (
        (await a.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['referenceName'],
          filters: { referenceName: ja.name },
        })) as Any[]
      ).length,
      (
        (await b.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['referenceName'],
          filters: { referenceName: jb.name },
        })) as Any[]
      ).length,
    ],
    [2, 2],
    'A posts its 2 rows, B its 2'
  );
});

test("A's migration permit used on B's rows: refused as another company's, nothing written (verifier-2 r55 note 1)", async (t) => {
  const jb = await journal(b, 40);
  await jb.submit();
  const ALE = ModelNameEnum.AccountingLedgerEntry;
  const ledgerRow = async (fyo: Fyo, referenceName: string) =>
    (
      (await fyo.db.getAllRaw(ALE, {
        fields: ['name'],
        filters: { referenceName },
        limit: 1,
      })) as Any[]
    )[0].name as string;
  const bRow = await ledgerRow(b, jb.name!);
  const ja = await journal(a, 20);
  await ja.submit();
  const aRow = await ledgerRow(a, ja.name!);
  const before = [await rows(a), await rows(b)];
  const refused: Record<string, string> = {};
  const attempt = async (label: string, write: () => Promise<unknown>) => {
    try {
      await write();
      refused[label] = 'written';
    } catch (e) {
      refused[label] = String((e as Error).message);
    }
  };
  await runLedgerMigration(
    a,
    {
      name: 'cross-company-probe',
      reason: "a permit used on another company's rows",
      by: 'testLedgerPermitCompanies',
    },
    async (w) => {
      await attempt('delete', () => b.db.delete(ALE, bRow, w.permit));
      await attempt('rename', () =>
        b.db.rename(ALE, bRow, `${bRow}-moved`, w.permit)
      );
      await attempt('deleteAll', () =>
        b.db.deleteAll(ALE, { name: bRow }, w.permit)
      );
      await attempt('own rename', () =>
        a.db.rename(ALE, aRow, `${aRow}-moved`, w.permit)
      );
    }
  );
  for (const op of ['delete', 'rename', 'deleteAll']) {
    t.ok(
      refused[op].startsWith(
        `Refused to ${op} an AccountingLedgerEntry with a permit issued for another company (cross-company-probe)`
      ),
      `${op} on B: refused as another company's (${refused[op]})`
    );
  }
  t.ok(
    refused['own rename'].startsWith(
      'Refused to rename an AccountingLedgerEntry directly.'
    ),
    `A's own row outside the writer: refused as a direct write, not as another company's (${refused['own rename']})`
  );
  t.deepEqual(
    [await rows(a), await rows(b)],
    before,
    'nothing written in A or B'
  );
  t.equal(await ledgerRow(b, jb.name!), bRow, "B's row still under its name");
});

closeTestFyo(a, `${__filename}-A`);
closeTestFyo(b, `${__filename}-B`);
