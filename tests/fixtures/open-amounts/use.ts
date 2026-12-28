/**
 * Issue 416: the companies of this folder, opened as the server does, and what
 * an owner enters in them. For the specs.
 */
import { readOpenAmounts } from 'agent-tools/openAmounts';
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs-extra';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import { openCompanyFyo } from 'server/core';
import { initializeInstance } from 'setup/initialization';
import { booksProblems, exemptBooksRule } from 'tests/booksSound';
import { getTestFyo } from 'tests/helpers';
import { gunzipSync } from 'zlib';

export type Row = Record<string, unknown>;
export type Shown = { party: string; shown: number; owed: number };

export const FOLDER = __dirname;
export const tmp = fs.mkdtempSync(
  path.join(os.tmpdir(), 'pacioli-open-amounts-')
);
export const cents = (value: unknown) => Math.round(Number(value) * 1e6) / 1e6;

export function unpack(version: string, as = version, folder = FOLDER) {
  const file = path.join(tmp, as, 'books.books.db');
  fs.ensureDirSync(path.dirname(file));
  const packed = fs.readFileSync(path.join(folder, `${version}.books.db.gz`));
  fs.writeFileSync(file, gunzipSync(packed));
  return file;
}

export function rows(file: string, sql: string): Row[] {
  const db = new BetterSQLite3(file, { readonly: true });
  try {
    return db.prepare(sql).all() as Row[];
  } finally {
    db.close();
  }
}

/** Every posted invoice, with its total less its posted payments. */
export const invoices = (file: string): Shown[] =>
  ['SalesInvoice', 'PurchaseInvoice'].flatMap((schema) =>
    rows(
      file,
      `select party, outstandingAmount as shown, baseGrandTotal - coalesce(
         (select sum(f.amount) from PaymentFor f join Payment p on p.name = f.parent
           where f.referenceType = '${schema}' and f.referenceName = i.name
             and p.submitted = 1 and coalesce(p.cancelled, 0) = 0), 0) as owed
       from ${schema} i where submitted = 1 order by name`
    ).map(({ party, shown, owed }) => ({
      party: String(party),
      shown: cents(shown),
      owed: cents(owed),
    }))
  );
/** Some are left wrong on purpose; `offInBooks` says which. */
export async function close(fyo: Fyo) {
  if ((await booksProblems(fyo)).some(({ rule }) => rule === 'R4'))
    exemptBooksRule(fyo, 'R4', 'an open amount that is wrong on purpose');
  await fyo.close();
}
export async function open<T>(file: string, use: (fyo: Fyo) => Promise<T>) {
  const fyo = await openCompanyFyo(file);
  try {
    return await use(fyo);
  } finally {
    await close(fyo);
  }
}
/** Work in it between two openings by the server, without an approval. */
export async function work(file: string, use: (fyo: Fyo) => Promise<void>) {
  const fyo = getTestFyo();
  try {
    await initializeInstance(file, false, '', fyo);
    await use(fyo);
  } finally {
    await close(fyo);
  }
}
/** Opened where the backup can't be made: nothing is written, all is named. */
export async function openedOnly(version: string, as: string, all: number) {
  const file = unpack(version, as);
  const before = invoices(file);
  const blocked = path.join(path.dirname(file), 'backups');
  fs.writeFileSync(blocked, 'not a folder');
  const found = await open(file, readOpenAmounts);
  fs.removeSync(blocked);
  if (
    found.length !== all ||
    JSON.stringify(invoices(file)) !== JSON.stringify(before)
  )
    throw new Error(`${as}: ${found.length} named, not ${all}, or changed`);
  return file;
}
export const invoiceOf = async (fyo: Fyo, party: string) => {
  const [{ name }] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name'],
    filters: { party },
  })) as Row[];
  return await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, String(name));
};
export const draft = async (fyo: Fyo, party: string, sum: string) => {
  const invoice = await invoiceOf(fyo, party);
  const amount = fyo.pesa(sum);
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party,
    date: new Date('2026-11-05T12:00:00'),
    paymentType: 'Receive',
    account: invoice.account as string,
    paymentAccount: 'Cash',
    amount,
    for: [
      { referenceType: 'SalesInvoice', referenceName: invoice.name!, amount },
    ],
  });
  await payment.set('paymentMethod', 'Cash');
  await payment.sync();
  return payment;
};
export const pay = async (fyo: Fyo, party: string, sum: string) => {
  const payment = await draft(fyo, party, sum);
  await payment.submit();
  return payment;
};
/** Money in as an entry: on account, linked to the invoice, or for nobody. */
export const entry = async (
  fyo: Fyo,
  party: string,
  sum: string,
  { linked = false, named = true, date = '2026-11-05' } = {}
) => {
  const invoice = await invoiceOf(fyo, party);
  const amount = fyo.pesa(sum);
  const journal = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T12:00:00`),
    accounts: [
      { account: 'Cash', debit: amount, credit: fyo.pesa(0) },
      {
        account: invoice.account as string,
        ...(named ? { party } : {}),
        debit: fyo.pesa(0),
        credit: amount,
        ...(linked
          ? { referenceType: 'SalesInvoice', referenceName: invoice.name! }
          : {}),
      },
    ],
  });
  await journal.sync();
  await journal.submit();
};

/** An accountant gives an entry without a customer its name and its invoice. */
export const nameIt = async (fyo: Fyo, party: string, sum: string) => {
  const invoice = await invoiceOf(fyo, party);
  const account = invoice.account as string;
  const amount = fyo.pesa(sum);
  const journal = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date('2026-11-06T12:00:00'),
    accounts: [
      { account, debit: amount, credit: fyo.pesa(0) },
      {
        account,
        party,
        debit: fyo.pesa(0),
        credit: amount,
        referenceType: 'SalesInvoice',
        referenceName: invoice.name!,
      },
    ],
  });
  await journal.sync();
  await journal.submit();
};
