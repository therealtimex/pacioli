/**
 * Pacioli (#54 item 2, lead core2-task r31): `books:outstanding` on a
 * synthetic company file. The wrong outstanding is planted as the bug left
 * it; the report (read-only, the file byte for byte unchanged) names it;
 * --fix without --yes writes nothing; the correction backs up first, sets
 * the figures with one OutstandingCorrected record each and the party's
 * outstanding, touches no ledger row, and a second run changes nothing.
 */
import BetterSQLite3 from 'better-sqlite3';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions, withReturnReason } from 'tests/helpers';
import { correctOutstanding, outstandingProblems } from '../invoiceOutstanding';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-outstanding-'));
const file = path.join(dir, 'outstanding.books.db');
const sha = (f = file) =>
  createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const names: Record<string, string> = {};
const read = (sql: string, ...params: unknown[]) => {
  const db = new BetterSQLite3(file, { readonly: true });
  try {
    return db.prepare(sql).all(...params) as Any[];
  } finally {
    db.close();
  }
};

test('a company file: a part-paid invoice, a returned one, a right one', async () => {
  const fyo = getTestFyo();
  await setupInstance(file, getTestSetupWizardOptions(), fyo);
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Widget',
      rate: fyo.pesa(100),
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Acme', role: 'Customer' })
    .sync();
  const invoice = async () => {
    const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: 'Acme',
      date: '2026-05-04',
    }) as Any;
    await inv.append('items', {
      item: 'Widget',
      quantity: 2,
      rate: fyo.pesa(100),
    });
    await inv.sync();
    await inv.submit();
    return inv;
  };
  const paid = await invoice();
  const pay = (await paid.getPayment()) as Any;
  await pay.set('amount', fyo.pesa(50));
  // (Doc.set on a table appends: set the allocation row it already has.)
  await pay.for[0].set('amount', fyo.pesa(50));
  await pay.sync();
  await pay.submit();
  const returned = await invoice();
  const note = withReturnReason(await returned.getReturnDoc());
  await note.sync();
  await note.submit();
  const right = await invoice();
  // verifier-2 r51: notes refunded, in full and in part, on paid invoices;
  // and a journal entry settling part of an invoice. None is wrong.
  const payInFull = async (inv: Any) => {
    const p = (await inv.getPayment()) as Any;
    await p.sync();
    await p.submit();
  };
  const refundedIn = async (amount?: number) => {
    const inv = await invoice();
    await payInFull(inv);
    const credit = withReturnReason(await inv.getReturnDoc());
    await credit.sync();
    await credit.submit();
    const refund = (await credit.getPayment()) as Any;
    if (amount !== undefined) {
      await refund.set('amount', fyo.pesa(amount));
      await refund.for[0].set('amount', fyo.pesa(amount));
    }
    await refund.sync();
    await refund.submit();
    return inv;
  };
  const refunded = await refundedIn();
  const halfRefunded = await refundedIn(100);
  const settled = await invoice();
  const debtors = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountType: 'Receivable', isGroup: false },
      limit: 1,
    })) as Any[]
  )[0].name as string;
  const cash = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountType: 'Cash', isGroup: false },
      limit: 1,
    })) as Any[]
  )[0].name as string;
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-05',
  }) as Any;
  await je.append('accounts', { account: cash, debit: fyo.pesa(120) });
  await je.append('accounts', {
    account: debtors,
    party: 'Acme',
    credit: fyo.pesa(120),
    referenceType: ModelNameEnum.SalesInvoice,
    referenceName: settled.name,
  });
  await je.sync();
  await je.submit();
  Object.assign(names, {
    refunded: refunded.name,
    halfRefunded: halfRefunded.name,
    settled: settled.name,
  });
  Object.assign(names, {
    paid: paid.name,
    returned: returned.name,
    right: right.name,
  });
  await fyo.close();
  // As the bug left them: the discount (here 22) still owed.
  const db = new BetterSQLite3(file);
  db.prepare(
    `update SalesInvoice set outstandingAmount = '172' where name = ?`
  ).run(names.paid);
  db.prepare(
    `update SalesInvoice set outstandingAmount = '22' where name = ?`
  ).run(names.returned);
  db.close();
});

test('the report: names both, with the expected figures; writes nothing', (t) => {
  const before = sha();
  const { problems } = outstandingProblems(file);
  t.deepEqual(
    problems.map((p) => [p.name, p.stored, p.expected]),
    [
      [names.paid, 172, 150],
      [names.returned, 22, 0],
    ],
    'the part-paid one (200 - 50) and the returned one (0); not the right one, nor (verifier-2 r51) the paid ones whose notes were refunded in full and in part, nor one a journal entry settles in part'
  );
  t.equal(sha(), before, 'the file is byte for byte unchanged');
  t.end();
});

test('--fix without --yes: the list again, nothing written', (t) => {
  const before = sha();
  const run = spawnSync(
    './scripts/runner.sh',
    ['scripts/books/outstanding.ts', '--db', file, '--fix', '--by', 'tester'],
    { encoding: 'utf8', env: { ...process.env } }
  );
  t.equal(run.status, 3, 'exit 3');
  t.match(run.stdout, /stored 22, expected 0/, 'it re-prints the list');
  t.match(run.stdout, /Re-run with --yes/, 'and asks for --yes');
  t.equal(sha(), before, 'nothing written');
  t.notOk(fs.existsSync(path.join(dir, 'backups')), 'no backup taken');
  t.end();
});

test('--fix: backup first, corrected, audited, the ledger untouched; again: nothing', async (t) => {
  const ledgerBefore = read(
    `select name, debit, credit, reverted from AccountingLedgerEntry order by name`
  );
  const out = await correctOutstanding(file, 'tester');
  // An online SQLite backup is a consistent copy, not a byte-for-byte one:
  // compare what it holds.
  const backup = new BetterSQLite3(out.backup, { readonly: true });
  t.deepEqual(
    [
      (
        backup
          .prepare(
            `select name, outstandingAmount from SalesInvoice where returnAgainst is null order by name`
          )
          .all() as Any[]
      ).map((r) => [r.name, Number(r.outstandingAmount)]),
      (
        backup
          .prepare(
            `select count(*) as n from AuditRecord where kind = 'OutstandingCorrected'`
          )
          .get() as Any
      ).n,
    ],
    [
      [
        [names.paid, 172],
        [names.returned, 22],
        [names.right, 200],
        [names.refunded, 0],
        [names.halfRefunded, 0],
        [names.settled, 80],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      0,
    ],
    'the backup holds the file as it was'
  );
  backup.close();
  t.deepEqual(
    read(
      `select name, outstandingAmount from SalesInvoice where returnAgainst is null order by name`
    ).map((r) => [r.name, Number(r.outstandingAmount)]),
    [
      [names.paid, 150],
      [names.returned, 0],
      [names.right, 200],
      [names.refunded, 0],
      [names.halfRefunded, 0],
      [names.settled, 80],
    ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    'corrected; the others untouched'
  );
  const audit = read(
    `select kind, targetName, before, after, note from AuditRecord where kind = 'OutstandingCorrected' order by targetName`
  );
  t.deepEqual(
    audit.map((a) => [
      a.targetName,
      JSON.parse(a.before).outstandingAmount,
      JSON.parse(a.after).outstandingAmount,
      JSON.parse(a.note).by,
    ]),
    [
      [names.paid, 172, 150, 'tester'],
      [names.returned, 22, 0, 'tester'],
    ],
    'one OutstandingCorrected record each: before, after, who'
  );
  t.equal(
    Number(
      read(`select outstandingAmount from Party where name = 'Acme'`)[0]
        .outstandingAmount
    ),
    330,
    "the party's outstanding: 150 + 0 + 200 + 80 (settled) - 100 (the half-refunded note still open)"
  );
  t.deepEqual(
    read(
      `select name, debit, credit, reverted from AccountingLedgerEntry order by name`
    ),
    ledgerBefore,
    'no ledger row touched'
  );
  const after = sha();
  const again = await correctOutstanding(file, 'tester');
  t.deepEqual(
    [again.corrected.length, again.backup, sha()],
    [0, '', after],
    'a second run: nothing corrected, no backup, the file unchanged'
  );
});

test('cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
