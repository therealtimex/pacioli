/**
 * Issue 384: a return gave back VAT that its invoice never charged, and can't
 * be cancelled any more. The accountant puts that right with a journal entry
 * linked to it (`links`), and the return of all that is left counts the entry.
 *
 * Counted only as a whole: posted, not cancelled, not dated after it, linked to
 * one of the returns and to no other invoice, or it would count for both, and
 * on no other accounts than the lines' and the VAT accounts of the invoice and
 * its returns. Such an entry balances among those, so it can
 * move an amount from one to the other, and never changes what the customer
 * gets back in all. Its VAT has to be what a return gave too much of, no more.
 */
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { ITEM_TABLE } from './approvedLines';
import type { Invoice } from './Invoice';

/** Why a linked entry isn't counted. */
export type NotCounted =
  /** Linked to another invoice, or to its return, as well. */
  | 'otherInvoice'
  /** Dated after the return that would count it. */
  | 'later'
  /** On an account that is neither a line's nor the VAT's. */
  | 'otherAccount'
  /** Its VAT isn't what a return gave back too much of, or part of that. */
  | 'otherAmount';

export interface LinkedEntry {
  name: string;
  /** The returns that it is linked to. */
  notes: string[];
  /** What it adds to what is left of the invoice, per account. */
  left: Map<string, Money>;
}

export interface LinkedEntries {
  counted: LinkedEntry[];
  not: { name: string; notes: string[]; why: NotCounted }[];
}

/** The invoice's VAT that is left, per account and rate (getReturnCompletion). */
type TaxesLeft = Map<string, { account: string; amount: Money }>;

/**
 * The entries that count in `ret`, their VAT already put on `taxes`: what is
 * left to put on the lines is each one's `left` on the lines' accounts.
 */
export async function countLinkedEntries(
  ret: Invoice,
  original: Invoice,
  earlier: Invoice[],
  taxes: TaxesLeft
): Promise<LinkedEntries> {
  const vat = new Set([...taxes.values()].map(({ account }) => account));
  const lines = new Set(original.items!.map((item) => item.account as string));
  const day = storedCalendarDate(ret.date as Date | string);
  const out: LinkedEntries = { counted: [], not: [] };
  const asIf = (ret._entriesAsIf ?? []).map((entry) => ({
    ...entry,
    others: false,
    date: null,
  }));
  for (const { others, date, ...entry } of [
    ...(await linkedEntries(original, earlier)),
    ...asIf,
  ]) {
    if (await mendsTotal(original, entry)) continue;
    const skip = (why: NotCounted) =>
      out.not.push({ name: entry.name, notes: entry.notes, why });
    if (others) {
      skip('otherInvoice');
      continue;
    }
    if (day && date && date > day) {
      skip('later');
      continue;
    }
    const accounts = [...entry.left.keys()];
    if (!accounts.every((a) => vat.has(a) !== lines.has(a))) {
      skip('otherAccount');
      continue;
    }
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
    if (!rows.length || rows.includes(null)) {
      skip('otherAmount');
      continue;
    }
    for (const { row, amount } of rows as NonNullable<typeof rows[0]>[])
      row.amount = row.amount.add(amount);
    out.counted.push(entry);
  }
  return out;
}

/**
 * Issue 413: an entry that puts a note's wrong total from Frappe Books right,
 * between the party's account and where the difference stands. It isn't about
 * VAT, so it isn't named among the entries that don't count for it. Such a note
 * is one that the first opening here repaired (agent-tools/noteTotals.ts):
 * linked to any other, the same entry was meant for something else.
 */
async function mendsTotal(
  original: Invoice,
  { left, notes }: LinkedEntry
): Promise<boolean> {
  const { roundOffAccount, discountAccount } =
    original.fyo.singles.AccountingSettings!;
  const others = [...left.keys()].filter((name) => name !== original.account);
  if (
    others.length !== 1 ||
    left.size !== 2 ||
    ![roundOffAccount, discountAccount].includes(others[0])
  )
    return false;
  const repaired = await original.fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name'],
    filters: {
      source: 'repairReturnPostings',
      referenceType: original.schemaName,
      referenceName: ['in', notes],
    },
    limit: 1,
  });
  return repaired.length > 0;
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
): Promise<(LinkedEntry & { others: boolean; date: string | null })[]> {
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
  // Any return of it, also one that isn't posted: it counts for no other.
  const returns = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name'],
    filters: { returnAgainst: original.name! },
  })) as { name: string }[];
  const names = [original.name!, ...returns.map(({ name }) => name)];
  const others = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryLink, {
        fields: ['parent', 'linkedType', 'linkedName'],
        filters: { parent: ['in', links.map(({ parent }) => parent)] },
      })) as { parent: string; linkedType: string; linkedName: string }[]
    )
      .filter(
        ({ linkedType, linkedName }) =>
          linkedType in ITEM_TABLE &&
          !(linkedType === schemaName && names.includes(linkedName))
      )
      .map(({ parent }) => parent)
  );
  const posted = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date'],
    filters: {
      name: ['in', [...new Set(links.map(({ parent }) => parent))]],
      submitted: true,
      cancelled: false,
    },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; date: string }[];
  const out: Awaited<ReturnType<typeof linkedEntries>> = [];
  for (const { name, date } of posted) {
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
        others: others.has(name),
        date: storedCalendarDate(date),
      });
  }
  return out;
}
