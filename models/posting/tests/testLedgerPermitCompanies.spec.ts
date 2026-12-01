/**
 * Pacioli (#46, lead core2-task r38): a ledger permit is good only for the
 * company (Fyo) it was issued for. Two companies in one process: A's
 * posting, redirected to write its rows into B with A's permit, is refused
 * (LEDGER_WRITE_REFUSED) and nothing is written in either; with the
 * redirect gone, each company posts as before. Synthetic test companies.
 */
import type { Fyo } from 'fyo';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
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

closeTestFyo(a, `${__filename}-A`);
closeTestFyo(b, `${__filename}-B`);
