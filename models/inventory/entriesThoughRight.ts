/**
 * Issue 366: an entry can name a receipt whose documents left nothing on 3389,
 * because it was made for an amount that was off then, or by mistake. Then the
 * entry alone puts 3389 off. Only where that is so for all receipts it names:
 * otherwise it can be for the others. Read-only, for Month end.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { leftOn } from './openAfterReturns';
import { receivedNotBilledAccount } from './receiptDiscount';
import type { WrongAmounts } from './wrongAmounts';
import type { Entry } from './wrongAmountsCorrected';

/** Receipts that entries name, and that all documents leave nothing for. */
export interface Named {
  receipts: string[];
  /** Its bills, debit notes and goods returns. */
  papersOf: { receipt: string; documents: string[] }[];
  returns: string[];
  /** The entries that name one of them and no other document. */
  entries: Entry[];
}

type Row = Record<string, string | number | null>;

/**
 * Receipts that `entries` name, with a bill that put VAT or a discount on the
 * goods, and with nothing on 3389 by their documents: neither on `toDate` nor
 * today. `known`: those that a line has an amount or an answer for. `replaced`:
 * what is on 3389 by their own documents is on that of the goods that replaced
 * theirs, the other way (issue 476).
 */
export async function namedThoughRight(
  fyo: Fyo,
  toDate: string,
  entries: Entry[],
  known: Set<string>,
  replaced: Set<string> = new Set()
): Promise<Named[]> {
  const account = receivedNotBilledAccount(fyo);
  const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
  const numbers = [...new Set(entries.flatMap((e) => e.documents))];
  if (!account || !numbers.length) return [];
  const day = (r: Row) => storedCalendarDate(r.date as string) ?? '';
  const live = async (table: string, filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw(table, {
      fields: [
        'name',
        'date',
        'returnAgainst',
        'backReference',
        ...(table === PurchaseInvoice
          ? ['vatPostedTo', 'discountPostedTo']
          : []),
      ],
      filters: { submitted: true, cancelled: false, ...filters } as Record<
        string,
        boolean
      >,
    })) as Row[];
  const text = (x: unknown) => (x ? String(x) : '');

  // From each number to its receipt: a debit note's by its bill.
  const receiptOf = new Map<string, string>();
  for (const r of await live(PurchaseReceipt, { name: ['in', numbers] }))
    receiptOf.set(text(r.name), text(r.returnAgainst) || text(r.name));
  const named = await live(PurchaseInvoice, { name: ['in', numbers] });
  const against = named.map((r) => text(r.returnAgainst)).filter(Boolean);
  const bills = against.length
    ? await live(PurchaseInvoice, { name: ['in', against] })
    : [];
  for (const r of named) {
    const bill = r.returnAgainst
      ? bills.find((b) => b.name === r.returnAgainst)
      : r;
    if (bill?.backReference)
      receiptOf.set(text(r.name), text(bill.backReference));
  }

  type Papers = { all: string[]; returns: string[] };
  const found = new Map<string, Papers | null>();
  /** Its papers when nothing is on 3389 by them, or null. */
  const papersIfRight = async (receipt: string): Promise<Papers | null> => {
    const [own] = await live(PurchaseReceipt, { name: receipt });
    const mine = (
      await live(PurchaseInvoice, { backReference: receipt })
    ).filter((b) => !b.returnAgainst);
    if (
      !own ||
      !mine.some(
        (b) => b.vatPostedTo === 'Cost' || b.discountPostedTo === 'Goods'
      )
    )
      return null;
    const back = await live(PurchaseReceipt, { returnAgainst: receipt });
    const notes = await live(PurchaseInvoice, {
      returnAgainst: ['in', mine.map((b) => text(b.name))],
    });
    const rows = [
      ...[own, ...back].map((r) => ({ schemaName: PurchaseReceipt, r })),
      ...[...mine, ...notes].map((r) => ({ schemaName: PurchaseInvoice, r })),
    ];
    const days = replaced.has(receipt) ? [] : [toDate, '9999-12-31'];
    for (const last of days) {
      const papers = rows
        .filter(({ r }) => day(r) <= last)
        .map(({ schemaName, r }) => ({ schemaName, name: text(r.name) }));
      if (!(await leftOn(fyo, account, papers)).isZero()) return null;
    }
    // Goods out and in with 3389 as the other account say nothing of whose.
    const items = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
      fields: ['item'],
      filters: { parent: receipt },
    })) as { item: string }[];
    const moves = await fyo.db.getAllRaw(ModelNameEnum.StockMovementItem, {
      fields: ['parent'],
      filters: { account, item: ['in', items.map((x) => x.item)] },
    });
    if (moves.length) return null;
    return {
      all: rows.slice(1).map(({ r }) => text(r.name)),
      returns: back.map((r) => text(r.name)),
    };
  };

  const groups: Named[] = [];
  for (const e of entries) {
    const receipts = [...new Set(e.documents.map((d) => receiptOf.get(d)))];
    if (!receipts.length || receipts.some((r) => !r || known.has(r))) continue;
    const its = receipts as string[];
    for (const r of its)
      if (!found.has(r)) found.set(r, await papersIfRight(r));
    if (its.some((r) => !found.get(r))) continue;
    // One entry for two receipts: they are one line.
    const met = groups.filter((g) => g.receipts.some((r) => its.includes(r)));
    for (const g of met) groups.splice(groups.indexOf(g), 1);
    const all = [...new Set([...met.flatMap((g) => g.receipts), ...its])];
    groups.push({
      receipts: all.sort(),
      papersOf: all.map((receipt) => ({
        receipt,
        documents: found.get(receipt)!.all,
      })),
      returns: all.flatMap((receipt) => found.get(receipt)!.returns),
      entries: [...met.flatMap((g) => g.entries), e],
    });
  }
  return groups;
}

/** A line for them, with nothing that is wrong but by their entries. */
export const asRightLine = (x: Named): WrongAmounts => ({
  receipts: x.receipts,
  documents: x.papersOf
    .flatMap((p) => p.documents)
    .filter((d) => !x.returns.includes(d))
    .sort(),
  papersOf: x.papersOf,
  returns: x.returns,
  byDocuments: x.receipts,
  cancelled: [],
  unbilled: [],
  cost: [],
  stock: [],
  open: [],
  cant: null,
  moved: [],
  years: [],
  left: false,
  isUnchecked: false,
  hasFreeBack: false,
  waitsFor: [],
  kin: [],
  isApart: false,
});
