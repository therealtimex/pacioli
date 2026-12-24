/**
 * The entries an accountant posted for a wrong amount (wrongAmounts.ts) that
 * no stock is part of: goods went back to the supplier, and the cost of goods
 * sold and "goods received, not yet invoiced" (3389) are off by the same sum.
 * Pacioli doesn't make such an entry. So all posted entries count together
 * that move 3389 and carry the number of the receipt, the bill or the debit
 * note, and the line is done when their sum clears 3389 and each cost account
 * (issue 357). One without a number that moves exactly the amount is only a
 * possible one.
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
  /** `entries` together take back all of the line's amounts. */
  done: boolean;
  /** Those that name one of the line's documents. */
  entries: Correction[];
  /** The sum is right, but it names no document of the line. */
  possible: Correction[];
  /** What 3389 is off by with `entries`, and the documents they name. */
  off: { amount: Money; documents: string[] } | null;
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
    .filter((e) => e.date <= toDate)
    .sort((a, b) => (a.date + a.name < b.date + b.name ? -1 : 1));
}

/** Whether `text` has the document's number, not only a part of one. */
export function namesDocument(text: string, document: string): boolean {
  const isPart = (c: string | undefined) => /[\p{L}\p{N}]/u.test(c ?? '');
  for (
    let i = text.indexOf(document);
    i >= 0;
    i = text.indexOf(document, i + 1)
  )
    if (!isPart(text[i - 1]) && !isPart(text[i + document.length])) return true;
  return false;
}

/**
 * What of `entries` corrects the line. `all`: the lines found with it. Two of
 * them can share a bill, and an entry with the other's receipt is the other's.
 */
export function correctedBy(
  fyo: Fyo,
  line: WrongAmounts,
  entries: Entry[],
  all: WrongAmounts[]
): Corrected {
  const out: Corrected = { done: false, entries: [], possible: [], off: null };
  const account = receivedNotBilledAccount(fyo);
  if (!account || line.cant || line.stock.length || !line.open.length)
    return out;
  const decimals = decimalsOf(fyo);
  const isZero = (n: number) => Math.abs(n) < 10 ** -decimals / 2;
  const money = (n: number) => fyo.pesa(n.toFixed(decimals));
  const has = (e: Entry, documents: string[]) =>
    documents.some((d) => namesDocument(e.text, d));
  const papers = (l: WrongAmounts) => [...l.documents, ...l.cancelled];
  const others = all.filter(
    (l) => !l.receipts.some((r) => line.receipts.includes(r))
  );
  const shared = others.flatMap(papers);
  const isOthers = (e: Entry) =>
    !has(e, line.receipts) && others.some((l) => has(e, l.receipts));
  const own = [
    ...line.receipts,
    ...papers(line).filter((d) => !shared.includes(d)),
  ];
  const costs = new Map<string, number>();
  for (const c of line.cost)
    costs.set(c.account, (costs.get(c.account) ?? 0) + c.amount.float);
  const on = (e: Entry, a: string) => e.net.get(a) ?? 0;
  const othersOf = (e: Entry) =>
    [...e.net].filter(([a, n]) => a !== account && !isZero(n));
  /** It moves exactly this amount, to the line's cost accounts alone. */
  const fits = (e: Entry, amount: number) =>
    othersOf(e).length > 0 &&
    othersOf(e).every(([a]) => costs.has(a)) &&
    isZero(on(e, account) + amount) &&
    isZero(othersOf(e).reduce((sum, [, n]) => sum + n, 0) - amount);
  const pick = (e: Entry): Correction => ({
    name: e.name,
    date: e.date,
    cost: othersOf(e).map(([a, n]) => ({ account: a, amount: money(n) })),
  });

  const free = entries.filter((e) => !isOthers(e));
  let its = free.filter((e) => has(e, own));
  // Only by a bill that another line has too: one for each receipt.
  if (!its.length)
    for (const { amount } of line.open) {
      const e = free.find(
        (x) => !its.includes(x) && has(x, shared) && fits(x, amount.float)
      );
      if (e) its = [...its, e];
    }
  const accounts = [account, ...costs.keys()];
  // Taken back: as if none were made.
  if (accounts.every((a) => isZero(its.reduce((n, e) => n + on(e, a), 0))))
    its = [];
  const sumOn = (of: Entry[], a: string) =>
    of.reduce((n, e) => n + on(e, a), 0);
  const isFor = (receipt: string) =>
    its.filter((e) => namesDocument(e.text, receipt));
  for (const { receipt, amount } of line.open)
    if (!its.length || (line.open.length > 1 && !isFor(receipt).length))
      out.possible.push(
        ...free
          .filter(
            (e) =>
              !its.includes(e) &&
              !has(e, [...own, ...shared]) &&
              fits(e, amount.float)
          )
          .map(pick)
      );
  if (!its.length) return out;
  out.entries = its.map(pick);
  const off =
    line.open.reduce((n, o) => n + o.amount.float, 0) + sumOn(its, account);
  out.done =
    isZero(off) &&
    [...costs].every(([a, n]) => a === account || isZero(n + sumOn(its, a)));
  // Several receipts, an entry each: some aren't in yet, and the rest is right.
  const isPartly =
    line.open.length > 1 &&
    its.every(
      (e) =>
        line.open.filter((o) => namesDocument(e.text, o.receipt)).length === 1
    ) &&
    line.open.every(
      ({ receipt, amount }) =>
        !isFor(receipt).length ||
        isZero(sumOn(isFor(receipt), account) + amount.float)
    );
  if (!isZero(off) && !isPartly)
    out.off = {
      amount: money(Math.abs(off)),
      documents: [...own, ...shared].filter((d) =>
        its.some((e) => namesDocument(e.text, d))
      ),
    };
  return out;
}
