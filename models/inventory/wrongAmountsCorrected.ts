/**
 * The entries an accountant posted for a wrong amount (wrongAmounts.ts) that
 * no stock is part of: goods went back to the supplier, and the cost of goods
 * sold and "goods received, not yet invoiced" (3389) are off by the same sum.
 * Pacioli doesn't make such an entry, so it is told by three things: it is
 * posted, it moves exactly that sum between 3389 and the line's cost accounts
 * (one, or several that share it) and nothing else, and it carries the number
 * of the receipt, the bill or the debit note. One without the number is only
 * a possible one. How the accounts share it is checked at the end: the line is
 * done when each of them is right.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { receivedNotBilledAccount } from './receiptDiscount';
import { decimalsOf } from './valuation';
import type { WrongAmounts } from './wrongAmounts';

export interface Correction {
  name: string;
  date: string;
  /** What it does to each cost account: below 0 it lowers it. */
  cost: { account: string; amount: Money }[];
}
export interface Corrected {
  /** All of the line's amounts are taken back by `entries`. */
  done: boolean;
  entries: Correction[];
  /** The sum is right, but it names no document of the line. */
  possible: Correction[];
}

interface Entry {
  name: string;
  date: string;
  text: string;
  /** Debit less credit, by account. */
  net: Map<string, number>;
}

/** The posted journal entries on 3389 up to `toDate`, read once. */
export async function entriesOnOpenGoods(
  fyo: Fyo,
  toDate: string
): Promise<Entry[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account) return [];
  const of = async (filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['referenceName', 'account', 'debit', 'credit'],
      filters: {
        referenceType: ModelNameEnum.JournalEntry,
        reverted: false,
        ...filters,
      } as Record<string, string | boolean>,
    })) as {
      referenceName: string;
      account: string;
      debit: string;
      credit: string;
    }[];
  const names = [
    ...new Set((await of({ account })).map((r) => r.referenceName)),
  ];
  if (!names.length) return [];
  const heads = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'referenceNumber', 'userRemark'],
    filters: { name: ['in', names], submitted: true, cancelled: false },
  })) as Record<string, string | null>[];
  const rows = await of({ referenceName: ['in', names] });
  return heads
    .map((h) => {
      const net = new Map<string, number>();
      for (const r of rows.filter((x) => x.referenceName === h.name))
        net.set(
          r.account,
          (net.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)
        );
      return {
        name: h.name!,
        date: String(h.date ?? '').slice(0, 10),
        text: `${h.referenceNumber ?? ''} ${h.userRemark ?? ''}`,
        net,
      };
    })
    .filter((e) => e.date <= toDate);
}

/** Whether `text` has the document's number, not only a part of one. */
function names(text: string, document: string): boolean {
  const isPart = (c: string | undefined) => /[\p{L}\p{N}]/u.test(c ?? '');
  for (
    let i = text.indexOf(document);
    i >= 0;
    i = text.indexOf(document, i + 1)
  )
    if (!isPart(text[i - 1]) && !isPart(text[i + document.length])) return true;
  return false;
}

/** What of `entries` corrects the line; each entry stands for one receipt. */
export function correctedBy(
  fyo: Fyo,
  line: WrongAmounts,
  entries: Entry[]
): Corrected {
  const out: Corrected = { done: false, entries: [], possible: [] };
  const account = receivedNotBilledAccount(fyo);
  if (!account || line.cant || line.stock.length || !line.open.length)
    return out;
  const least = 10 ** -decimalsOf(fyo) / 2;
  const isZero = (n: number) => Math.abs(n) < least;
  const documents = [...line.receipts, ...line.documents, ...line.cancelled];
  const cost = new Map<string, number>();
  for (const c of line.cost)
    cost.set(c.account, (cost.get(c.account) ?? 0) + c.amount.float);
  const othersOf = (e: Entry) =>
    [...e.net].filter(([a, n]) => a !== account && !isZero(n));
  const free: Entry[] = [...entries];
  const { length } = line.open;
  for (const { amount } of line.open) {
    const fits: Entry[] = free.filter((e) => {
      const others = othersOf(e);
      return (
        others.length > 0 &&
        others.every(([a]) => cost.has(a)) &&
        isZero((e.net.get(account) ?? 0) + amount.float) &&
        isZero(others.reduce((sum, [, n]) => sum + n, 0) - amount.float)
      );
    });
    const pick = (e: Entry): Correction => ({
      name: e.name,
      date: e.date,
      cost: othersOf(e).map(([a, n]) => ({
        account: a,
        amount: fyo.pesa(n.toFixed(decimalsOf(fyo))),
      })),
    });
    const its: Entry | undefined = fits.find((e) =>
      documents.some((d) => names(e.text, d))
    );
    if (!its) {
      out.possible.push(...fits.map(pick));
      continue;
    }
    free.splice(free.indexOf(its), 1);
    out.entries.push(pick(its));
    for (const [a, n] of its.net)
      if (a !== account) cost.set(a, (cost.get(a) ?? 0) + n);
  }
  out.done = out.entries.length === length && [...cost.values()].every(isZero);
  return out;
}
