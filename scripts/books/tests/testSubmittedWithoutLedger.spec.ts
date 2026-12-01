/**
 * Pacioli (#54 item 1): the read-only report of documents stored as
 * submitted with no ledger rows. An old file's case is made as the bug made
 * it (a draft's row set to submitted); the report names it, leaves a posted
 * document out, flags a zero total, and never writes the file. Synthetic
 * test company (rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import { createHash } from 'crypto';
import fs from 'fs';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { submittedWithoutLedger } from '../submittedWithoutLedger';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-unposted-'));
const file = path.join(dir, 'unposted.books.db');
const sha = () =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const names: Record<string, string> = {};

test('a company file: a posted entry, a draft payment, a zero-amount draft', async () => {
  const fyo = getTestFyo();
  await setupInstance(file, getTestSetupWizardOptions(), fyo);
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { isGroup: false, ...filters },
        limit: 1,
      })) as Any[]
    )[0].name as string;
  const cash = await leaf({ accountType: 'Cash' });
  const expense = await leaf({ rootType: 'Expense' });
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-04',
  }) as Any;
  await je.append('accounts', { account: expense, debit: fyo.pesa(70) });
  await je.append('accounts', { account: cash, credit: fyo.pesa(70) });
  await je.sync();
  await je.submit();
  names.je = je.name;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Unposted Customer',
      role: 'Customer',
      defaultAccount: await leaf({ accountType: 'Receivable' }),
    })
    .sync();
  for (const [key, amount] of [
    ['payment', 120],
    ['zero', 0],
  ] as const) {
    const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
      party: 'Unposted Customer',
      paymentType: 'Receive',
      date: '2026-05-05',
      account: await leaf({ accountType: 'Receivable' }),
      paymentAccount: cash,
      amount: fyo.pesa(amount),
    }) as Any;
    await pay.sync();
    names[key] = pay.name;
  }
  await fyo.close();
  // What a refused submit left before #54 item 1: the row says submitted.
  const db = new BetterSQLite3(file);
  db.prepare(`update "Payment" set submitted = 1 where name in (?, ?)`).run(
    names.payment,
    names.zero
  );
  db.close();
});

test('the report names them, leaves the posted entry out, writes nothing', (t) => {
  const before = sha();
  const found = submittedWithoutLedger(file);
  t.deepEqual(
    found.map((f) => [f.schemaName, f.name, f.zeroTotal]),
    [
      ['Payment', names.payment, false],
      ['Payment', names.zero, true],
    ].sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
    'the payment, and the zero one flagged; not the posted journal entry'
  );
  t.equal(
    Number(found.find((f) => f.name === names.payment)?.total),
    120,
    'its total'
  );
  t.equal(sha(), before, 'the file is byte for byte unchanged');
  t.end();
});

test('cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
