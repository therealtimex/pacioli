/**
 * Spike 05 / WP1.2: the server repairs a file's upstream write-off postings
 * when it opens it, after a backup of the file, with audit records that name
 * the backup; a second open changes nothing. The pre-fix file is made by
 * upstream's own applyWriteOffPosting. Synthetic company and figures (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { DocValueMap } from 'fyo/core/types';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Payment } from 'models/baseModels/Payment/Payment';
import { WRITE_OFF_REPAIR } from 'models/posting/writeOffRepair';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { closeCore, getFyo, initCore } from 'server/core';
import { backupBeforeRepair } from 'server/writeOffRepairOnOpen';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { booksProblems, exemptBooksRule } from 'tests/booksSound';
import { DatabaseManager } from 'backend/database/manager';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-writeoff-'));
const dbPath = path.join(tmpDir, 'wo.books.db');
const backups = () =>
  fs.existsSync(path.join(tmpDir, 'backups'))
    ? fs
        .readdirSync(path.join(tmpDir, 'backups'))
        .filter((f) => f.includes('_before-writeoff-repair_'))
    : [];
let receipt = '';
type Row = Record<string, unknown>;

/** Upstream Frappe Books' applyWriteOffPosting, unchanged (the old way). */
async function upstreamApplyWriteOffPosting(
  this: Payment,
  posting: LedgerPosting
) {
  const writeoff = this.writeoff as Money;
  if (writeoff.isZero()) {
    return posting;
  }

  const account = this.account as string;
  const paymentAccount = this.paymentAccount as string;
  const writeOffAccount = this.fyo.singles.AccountingSettings!
    .writeOffAccount as string;

  if (this.paymentType === 'Pay') {
    await posting.credit(paymentAccount, writeoff);
    await posting.debit(writeOffAccount, writeoff);
  } else {
    await posting.debit(account, writeoff);
    await posting.credit(writeOffAccount, writeoff);
  }
}

async function rows(name: string) {
  return (
    (await getFyo().db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Row[]
  )
    .map((r) => {
      const d = getFyo().pesa(r.debit as string);
      return `${String(r.account)} ${d.isZero() ? 'Cr' : 'Dr'} ${(d.isZero()
        ? getFyo().pesa(r.credit as string)
        : d
      ).round(0)}`;
    })
    .sort();
}

async function runs() {
  return (await getFyo().db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['run', 'backupPath'],
    filters: { source: WRITE_OFF_REPAIR, kind: 'RunCompleted' },
  })) as Row[];
}

test('fixture: a file with a receipt posted the upstream way', async (t) => {
  const fyo = getTestFyo();
  // #54 (lead r30 B): the legacy fixture is posted the upstream way on
  // purpose; the repaired company is checked below.
  exemptBooksRule(
    fyo,
    'R4',
    'the legacy fixture, posted with upstream applyWriteOffPosting before its repair'
  );
  await setupInstance(
    dbPath,
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
      bankName: 'First Bank',
    },
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Widget',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Khach Le', role: 'Customer' })
    .sync();
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Khach Le',
    date: parseCalendarDate('2026-05-04'),
    items: [{ item: 'Widget', rate: fyo.pesa(800), quantity: 1 }],
  } as DocValueMap) as Invoice;
  await inv.runFormulas();
  await inv.sync();
  await inv.submit();

  const fixed = Payment.prototype.applyWriteOffPosting;
  Payment.prototype.applyWriteOffPosting =
    upstreamApplyWriteOffPosting as never;
  try {
    const pay = (await inv.getPayment()) as Payment;
    await pay.set('date', parseCalendarDate('2026-05-06'));
    await pay.set('paymentMethod', 'Cash');
    await pay.set('paymentAccount', 'Cash');
    await pay.set('writeoff', fyo.pesa(40));
    await pay.sync();
    await pay.submit();
    receipt = pay.name!;
  } finally {
    Payment.prototype.applyWriteOffPosting = fixed;
  }

  await fyo.close();
  t.ok(fs.existsSync(dbPath) && receipt, `file written, ${receipt}`);
});

/**
 * Found with issue 361: the rows were written one by one. A power cut is a
 * copy of the file and its journal, taken between two of them.
 */
test('stopped halfway: the file is as it was, and the next open repairs it', async (t) => {
  const cut = path.join(tmpDir, 'cut');
  const at = (folder: string) => path.join(folder, 'wo.books.db');
  const take = (folder: string) => {
    fs.mkdirSync(folder);
    for (const end of ['', '-journal'])
      if (fs.existsSync(work + end))
        fs.copyFileSync(work + end, at(folder) + end);
  };
  // In a folder of its own, for its backup.
  const work = path.join(tmpDir, 'work', 'wo.books.db');
  fs.mkdirSync(path.dirname(work));
  fs.copyFileSync(dbPath, work);
  const proto = DatabaseManager.prototype;
  const call = proto.call;
  let written = 0;
  proto.call = async function (this: DatabaseManager, method, ...args) {
    const out = await call.call(this, method, ...args);
    const isRow = args[0] === ModelNameEnum.AccountingLedgerEntry;
    if (method === 'update' && isRow && ++written === 1) take(cut);
    return out;
  };
  try {
    await initCore({ dbPath: work });
  } finally {
    proto.call = call;
  }
  t.equal(written, 2, 'two rows to write, stopped after the first');
  await closeCore();

  const left = new DatabaseManager();
  await left.connectToDatabase(at(cut));
  const half = (await left.db!.knex!(ModelNameEnum.AccountingLedgerEntry)
    .where({ referenceName: receipt })
    .select('account', 'debit', 'credit')) as Row[];
  const marks = await left.db!.knex!(ModelNameEnum.AuditRecord).where({
    source: WRITE_OFF_REPAIR,
  });
  await left.call('close');
  t.equal(
    half.filter((r) => r.account === 'Cash').length,
    1,
    'no row was changed'
  );
  t.equal(marks.length, 0, 'and no record says that one was');

  await initCore({ dbPath: at(cut) });
  t.deepEqual(
    await rows(receipt),
    ['Cash Cr 40', 'Cash Dr 800', 'Debtors Cr 800', 'Write Off Dr 40'],
    'the next open repairs all of it'
  );
  t.deepEqual(await booksProblems(getFyo()), [], 'the books are sound');
  await closeCore();
});

/** Saving the party checked its email, at every opening again. */
test('a party that today’s checks refuse doesn’t keep the file shut', async (t) => {
  const old = path.join(tmpDir, 'old', 'wo.books.db');
  fs.mkdirSync(path.dirname(old));
  fs.copyFileSync(dbPath, old);
  const left = new DatabaseManager();
  await left.connectToDatabase(old);
  await left.db!.knex!(ModelNameEnum.Party)
    .where({ name: 'Khach Le' })
    .update({ email: 'broken', phone: 'n/a', outstandingAmount: '999' });
  await left.call('close');

  await initCore({ dbPath: old });
  t.equal((await rows(receipt)).includes('Write Off Dr 40'), true, 'repaired');
  const [{ email, outstandingAmount }] = (await getFyo().db.getAllRaw(
    ModelNameEnum.Party,
    { fields: ['email', 'outstandingAmount'], filters: { name: 'Khach Le' } }
  )) as Row[];
  t.deepEqual(
    [email, Number(outstandingAmount)],
    ['broken', 0],
    'its balance is written, and nothing else'
  );
  const party = await getFyo().doc.getDoc(ModelNameEnum.Party, 'Khach Le');
  t.equal(
    Number(String(party.outstandingAmount)),
    0,
    'and none is kept in memory'
  );
  t.equal((await runs()).length, 1);
  await closeCore();
});

test('the server repairs it on open, after a backup', async (t) => {
  await initCore({ dbPath });
  t.deepEqual(
    await rows(receipt),
    ['Cash Cr 40', 'Cash Dr 800', 'Debtors Cr 800', 'Write Off Dr 40'],
    'repaired: Cr cash 40, Dr write-off 40'
  );
  const [backup] = backups();
  t.ok(backup, `backup kept: backups/${String(backup)}`);
  const done = await runs();
  t.deepEqual(
    done.map((r) => r.backupPath),
    [path.join(tmpDir, 'backups', backup)],
    'one run, naming the backup'
  );
  const changed = (await getFyo().db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind'],
    filters: { run: done[0].run as string, kind: 'LedgerEntryChanged' },
  })) as Row[];
  t.equal(changed.length, 2, 'two rows changed, each audited');
  // #54 (lead r30 B): the repaired books are sound.
  t.deepEqual(
    await booksProblems(getFyo()),
    [],
    'the repaired company: books sound (R1–R5)'
  );
  await closeCore();
});

test('a second open changes nothing', async (t) => {
  const before = fs.readFileSync(dbPath).length;
  await initCore({ dbPath });
  t.deepEqual(
    [(await runs()).length, backups().length],
    [1, 1],
    'no new run, no new backup'
  );
  await closeCore();
  t.ok(before > 0, 'file kept');
});

test('a company in WAL mode is not copied', (t) => {
  const walPath = path.join(tmpDir, 'wal.books.db');
  fs.writeFileSync(walPath, 'synthetic');
  fs.writeFileSync(`${walPath}-wal`, 'synthetic');
  t.throws(
    () => backupBeforeRepair(walPath),
    /WAL mode/,
    'a non-empty -wal file refuses the backup'
  );
  fs.writeFileSync(`${walPath}-wal`, '');
  t.ok(fs.existsSync(backupBeforeRepair(walPath)), 'an empty one does not');
  t.end();
});

test('cleanup', (t) => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.notOk(fs.existsSync(tmpDir), 'temp dir removed');
  t.end();
});
