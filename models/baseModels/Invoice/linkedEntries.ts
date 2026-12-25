/**
 * Issue 384: a return gave back VAT that its invoice never charged, and can't
 * be cancelled any more. The accountant puts that right with a journal entry
 * linked to it (`links`), and the return of all that is left counts the entry.
 *
 * Counted only as a whole: posted, not cancelled, linked to one of the
 * returns, and on no other accounts than the lines' and the VAT accounts of
 * the invoice and its returns. Such an entry balances among those, so it can
 * move an amount from one to the other, and never changes what the customer
 * gets back in all. Its VAT has to be what a return gave too much of, no more.
 */
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import type { Invoice } from './Invoice';

export interface LinkedEntry {
  name: string;
  /** The returns that it is linked to. */
  notes: string[];
  /** What it adds to what is left of the invoice, per account. */
  left: Map<string, Money>;
}

/** The invoice's VAT that is left, per account and rate (getReturnCompletion). */
type TaxesLeft = Map<string, { account: string; amount: Money }>;

/**
 * The entries that count, their VAT already put on `taxes`: what is left to
 * put on the lines is each one's `left` on the lines' accounts.
 */
export async function countLinkedEntries(
  original: Invoice,
  earlier: Invoice[],
  taxes: TaxesLeft
): Promise<LinkedEntry[]> {
  const vat = new Set([...taxes.values()].map(({ account }) => account));
  const lines = new Set(
    [original, ...earlier].flatMap((doc) =>
      doc.items!.map((item) => item.account as string)
    )
  );
  const out: LinkedEntry[] = [];
  for (const entry of await linkedEntries(original, earlier)) {
    const accounts = [...entry.left.keys()];
    if (!accounts.every((a) => vat.has(a) !== lines.has(a))) continue;
    // Which rate of the account isn't said: only where one row can take it.
    const rows = accounts
      .filter((account) => vat.has(account))
      .map((account) => {
        const amount = entry.left.get(account)!;
        const [row, ...more] = [...taxes.values()].filter(
          (tax) =>
            tax.account === account &&
            !tax.amount.isZero() &&
            tax.amount.isNegative() !== amount.isNegative() &&
            tax.amount.abs().gte(amount.abs())
        );
        return row && !more.length ? { row, amount } : null;
      });
    if (!rows.length || rows.includes(null)) continue;
    for (const { row, amount } of rows as NonNullable<typeof rows[0]>[])
      row.amount = row.amount.add(amount);
    out.push(entry);
  }
  return out;
}

/**
 * The invoice's line that such an entry is about: on that account, and taxed
 * otherwise on the return that it is linked to; else the first on the account.
 */
export function lineOfEntry(
  original: Invoice,
  earlier: Invoice[],
  notes: string[],
  account: string
): number {
  const lines = original.items!;
  const wrong = earlier
    .filter((note) => notes.includes(note.name!))
    .flatMap((note) => note.items!);
  const its = lines.findIndex(
    (line) =>
      line.account === account &&
      wrong.some(
        (row) => row.item === line.item && (row.tax ?? '') !== (line.tax ?? '')
      )
  );
  return its < 0 ? lines.findIndex((line) => line.account === account) : its;
}

/** The posted entries linked to one of `notes`, by what they posted. */
async function linkedEntries(
  original: Invoice,
  notes: Invoice[]
): Promise<LinkedEntry[]> {
  const { fyo, schemaName } = original;
  if (!notes.length) return [];
  const links = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryLink, {
    fields: ['parent', 'linkedName'],
    filters: {
      linkedType: schemaName,
      linkedName: ['in', notes.map((note) => note.name!)],
    },
  })) as { parent: string; linkedName: string }[];
  if (!links.length) return [];
  const posted = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: {
      name: ['in', [...new Set(links.map(({ parent }) => parent))]],
      submitted: true,
      cancelled: false,
    },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  const out: LinkedEntry[] = [];
  for (const { name } of posted) {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: {
        referenceType: ModelNameEnum.JournalEntry,
        referenceName: name,
        reverted: false,
      },
    })) as { account: string; debit: string; credit: string }[];
    const left = new Map<string, Money>();
    for (const { account, debit, credit } of rows) {
      // A sale is credited, a bill debited.
      const more = original.isSales
        ? fyo.pesa(credit).sub(debit)
        : fyo.pesa(debit).sub(credit);
      left.set(account, (left.get(account) ?? fyo.pesa(0)).add(more));
    }
    for (const [account, amount] of left)
      if (amount.isZero()) left.delete(account);
    if (left.size)
      out.push({
        name,
        notes: links
          .filter(({ parent }) => parent === name)
          .map(({ linkedName }) => linkedName),
        left,
      });
  }
  return out;
}
