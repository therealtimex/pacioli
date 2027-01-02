/**
 * Issue 358: receipts whose goods went back to the supplier and left an amount
 * on goods received, not yet invoiced, that no document will clear: each unit
 * is billed or went back, and the debit notes are for just as many. Free units
 * needn't be billed, nor credited. Before
 * issue 358 a goods return took the receipt's average price, and its debit note
 * the price of a line. In every country. Read-only, for Month end.
 *
 * Only goods that a receipt has at several prices, billed at those prices: a
 * bill at another price leaves its difference there for another reason.
 *
 * Issue 415, for Month end's own list: a bill in several deliveries is read with
 * all of its receipts, and a receipt that was made from its bill has what a unit
 * cost there: with VAT that can't be deducted, less the discount.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  billsOf,
  delivered,
  isLinked,
  rowsBy,
  withDeliveries,
} from './deliveries';
import type { Live, Named } from './deliveries';
import {
  receiptLineAmounts,
  receivedNotBilledAccount,
} from './receiptDiscount';
import type { StockTransfer } from './StockTransfer';
import { decimalsOf } from './valuation';
import { correctedAll, entriesOnOpenGoods } from './wrongAmountsCorrected';
import { settleOpen } from './wrongAmountsParts';
import type { WrongAmounts } from './wrongAmountsParts';
import { entriesFor, sharesOf } from './wrongAmountsShares';

export interface OpenAfterReturn {
  receipt: string;
  date: string;
  party: string;
  /** The goods with several prices that went back. */
  items: string[];
  /** Its bills, debit notes and goods returns. */
  documents: { schemaName: string; name: string }[];
  /** Above 0: too much on the account's debit side, so the cost is too low. */
  amount: Money;
}

/**
 * What the documents of a receipt left on the account, before any entry of an
 * accountant's (issue 368).
 */
export interface LeftOpen extends Omit<OpenAfterReturn, 'amount'> {
  /** Null while a document is still to come, or a bill has another price. */
  amount: Money | null;
  /** As many units as billed, but not at each price: a document is to come. */
  isToCome: boolean;
  /** The same with goods that went out and in with it as the other account. */
  withGoods: Money | null;
  /** Free goods went back, and no debit note has them. */
  hasFreeBack: boolean;
  /** Which document is still to come, while one is. */
  waitsFor: Missing | null;
}

type Row = Record<string, string | number | null>;
/** `both`: one of them, or another document. */
export type Missing = 'bill' | 'note' | 'both';

const near = (n: number) => Math.round(n * 1e6) / 1e6;
const keyOf = (r: Row) => `${String(r.item)}\u0000${String(r.batch ?? '')}`;

/** With what the accountant's entries took off it; those with nothing aren't. */
export async function openAfterReturns(
  fyo: Fyo,
  toDate: string
): Promise<OpenAfterReturn[]> {
  const all = await leftAfterReturns(fyo, toDate, { isByBill: true });
  return withEntries(fyo, toDate, all);
}

/**
 * What is left with the accountant's entries, by one rule for all lists
 * (wrongAmountsCorrected.ts). Not there: nothing, or it can't be told.
 */
export async function withEntries(
  fyo: Fyo,
  toDate: string,
  all: LeftOpen[]
): Promise<OpenAfterReturn[]> {
  const left = new Map<string, Money>();
  const lines = all.flatMap((x) => (x.withGoods ? [asLine(x)] : []));
  if (!lines.length) return [];
  const entries = await entriesOnOpenGoods(fyo, toDate);
  const least = 10 ** -decimalsOf(fyo);
  const shares = sharesOf(fyo, lines, entries);
  const its = correctedAll(fyo, lines, entries, (line, of) =>
    entriesFor(line, of, shares)
  );
  for (const [line, { off, open }] of its) {
    const amount = off?.[0].amount ?? open[0]?.amount;
    // Each document's amount is rounded.
    const count = line.documents.length + line.returns.length + 1;
    if (amount && amount.abs().float > least * (count + 1))
      left.set(line.receipts[0], amount);
  }
  return all.flatMap((x) => {
    const amount = left.get(x.receipt);
    const { receipt, date, party, items, documents } = x;
    return amount ? [{ receipt, date, party, items, documents, amount }] : [];
  });
}

/** A line of its own, with nothing known of the stock and the cost. */
export function asLine(x: LeftOpen): WrongAmounts {
  const named = (is: boolean) =>
    x.documents
      .filter((d) => (d.schemaName === ModelNameEnum.PurchaseInvoice) === is)
      .map((d) => d.name);
  return {
    receipts: [x.receipt],
    documents: named(true).sort(),
    returns: named(false),
    papersOf: [
      { receipt: x.receipt, documents: x.documents.map((d) => d.name) },
    ],
    cancelled: [],
    unbilled: [],
    cost: [],
    stock: [],
    open:
      x.withGoods && !x.withGoods.isZero()
        ? [{ receipt: x.receipt, amount: x.withGoods }]
        : [],
    cant: null,
    moved: [],
    years: [],
    left: false,
    byDocuments: [x.receipt],
    isUnchecked: true,
    hasFreeBack: x.hasFreeBack,
    waitsFor: [],
    kin: [],
    isApart: false,
  };
}

/**
 * Each receipt whose goods at several prices went back, by day, with what its
 * documents left on the account: 0 too, and null when it can't be told yet.
 */
export async function leftAfterReturns(
  fyo: Fyo,
  toDate: string,
  {
    draft,
    isByBill,
  }: {
    /** Issue 380: a goods return's draft, as if posted: its receipt alone. */
    draft?: Doc;
    /** Issue 415: with all receipts of a bill, and by what a unit cost. */
    isByBill?: boolean;
  } = {}
): Promise<LeftOpen[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account) return [];
  const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
  const day = (r: Row) => storedCalendarDate(r.date as string) ?? '';
  const live = async (schemaName: string, filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', 'date', 'party', 'returnAgainst', 'backReference'],
        filters: { submitted: true, cancelled: false, ...filters } as Record<
          string,
          boolean
        >,
      })) as Row[]
    ).filter((r) => day(r) <= toDate);
  const linesOf = async (schemaName: string, parents: Row[], more = {}) =>
    parents.length
      ? ((await fyo.db.getAllRaw(schemaName, {
          fields: ['name', 'parent', 'item', 'batch', 'quantity', 'rate'],
          filters: {
            parent: ['in', parents.map((r) => String(r.name))],
            ...more,
          },
        })) as Row[])
      : [];

  // Few receipts have goods that went back: all else starts from those.
  const back = (
    await live(PurchaseReceipt, { returnAgainst: ['!=', ''] })
  ).filter(
    (r) =>
      r.returnAgainst && (!draft || r.returnAgainst === draft.returnAgainst)
  );
  if (draft)
    back.push({
      name: String(draft.name),
      returnAgainst: String(draft.returnAgainst),
    });
  if (!back.length) return [];
  const receipts = await live(PurchaseReceipt, {
    name: ['in', [...new Set(back.map((r) => String(r.returnAgainst)))]],
  });
  const linked = isByBill
    ? await withDeliveries(live as Live<Named>, receipts as Named[])
    : null;
  const all: Row[][] = linked
    ? delivered(linked.receipts, linked.bills)
    : receipts.map((r) => [r]);
  const came = await linesOf(ModelNameEnum.PurchaseReceiptItem, all.flat());
  const cameOn = byPaper(came);
  const groups = all.filter((g) => pricesOf(cameOn(g)).size > 0);
  const mixed = groups.flat();
  if (!mixed.length) return [];
  const bills = (
    await live(PurchaseInvoice, {
      backReference: ['in', mixed.map((r) => String(r.name))],
    })
  ).filter((r) => !r.returnAgainst);
  // Or the receipt was made from its bill.
  const from = mixed.flatMap((r) => (r.backReference ? [r.backReference] : []));
  if (from.length) {
    const had = new Set(bills.map((b) => b.name));
    bills.push(
      ...(await live(PurchaseInvoice, { name: ['in', from] })).filter(
        (r) => !r.returnAgainst && !had.has(r.name)
      )
    );
  }
  const notes = bills.length
    ? await live(PurchaseInvoice, {
        returnAgainst: ['in', bills.map((r) => String(r.name))],
      })
    : [];
  const sent = (await linesOf(ModelNameEnum.PurchaseReceiptItem, back)).filter(
    (l) => l.parent !== draft?.name
  );
  for (const l of (draft?.items ?? []) as Doc[])
    sent.push({
      parent: String(draft!.name),
      item: String(l.item),
      batch: (l.batch as string | null) ?? null,
      quantity: Number(l.quantity ?? 0),
      rate: (l.rate as Money | null)?.float ?? 0,
    });
  const own = draft ? await postsOn(draft, account) : 0;
  const invoiced = await linesOf(
    ModelNameEnum.PurchaseInvoiceItem,
    [...bills, ...notes],
    { account }
  );
  const least = 10 ** -decimalsOf(fyo);
  const rates = new Map(
    bills.length
      ? (
          (await fyo.db.getAllRaw(PurchaseInvoice, {
            fields: ['name', 'exchangeRate'],
            filters: {
              name: ['in', [...bills, ...notes].map((x) => String(x.name))],
            },
          })) as Row[]
        ).map((x) => [x.name, Number(x.exchangeRate ?? 1) || 1])
      : []
  );
  /** By line whose goods came in at it: what the bill put on a unit. */
  const costs = new Map<string, number>();
  const [sentOn, invoicedOn] = [byPaper(sent), byPaper(invoiced)];
  const [backOn, notesOn] = [
    rowsBy(back, 'returnAgainst'),
    rowsBy(notes, 'returnAgainst'),
  ];
  const billsOn = billsOf(bills as Named[]);
  const isNear = (at: number, price: number, l: Row) =>
    Math.abs(at - price) * Math.abs(Number(l.quantity ?? 0)) <= least;
  /** Whether a line is at `price`, in the books' currency. */
  const isAt = (l: Row, price: number) => {
    const cost = costs.get(String(l.name));
    if (cost !== undefined) return isNear(cost, price, l);
    const rate = rates.get(l.parent) ?? 1;
    const at = Number(l.rate ?? 0) * rate;
    // Issue 434: goods come in at a price rounded to the books' currency.
    return (
      isNear(at, price, l) ||
      (rate !== 1 && Math.abs(at - price) <= least / 2 + 1e-6)
    );
  };
  /** So each unit of such a bill can leave half of the smallest amount. */
  const isOnlyRounding = (amount: Money, lines: Row[], papers: number) => {
    const units = lines
      .filter((l) => (rates.get(l.parent) ?? 1) !== 1)
      .reduce((n, l) => n + Math.abs(Number(l.quantity ?? 0)), 0);
    return (
      units > 0 && amount.abs().float <= least * (units / 2 + papers + 1) + 1e-6
    );
  };
  const out: LeftOpen[] = [];
  for (const group of groups) {
    const mine = {
      back: backOn(group.map((r) => r.name)),
      bills: billsOn(group),
    };
    // Of several, one that some went back of.
    const r = group.find((x) =>
      mine.back.some((b) => b.returnAgainst === x.name)
    )!;
    const its = notesOn(mine.bills.map((b) => b.name));
    const linesIn = (on: On, of: Row[], key: string, isPaid = false) =>
      on(of).filter(
        (l) => keyOf(l) === key && (!isPaid || Number(l.rate ?? 0) !== 0)
      );
    const sum = (rows: Row[]) =>
      near(rows.reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0));
    const units = (...of: Parameters<typeof linesIn>) => sum(linesIn(...of));
    const keys = new Set(
      [...cameOn(group), ...invoicedOn(mine.bills)].map(keyOf)
    );
    const isClosed = [...keys].every((key) =>
      [false, true].some(
        (isPaid) =>
          near(
            units(cameOn, group, key, isPaid) -
              units(sentOn, mine.back, key, isPaid)
          ) ===
          near(
            units(invoicedOn, mine.bills, key, isPaid) -
              units(invoicedOn, its, key, isPaid)
          )
      )
    );
    const missingOf = (all: Set<string>): Missing => {
      const is = { bill: false, note: false };
      for (const key of all) {
        const kept = near(
          units(cameOn, group, key, true) - units(sentOn, mine.back, key, true)
        );
        const billed = units(invoicedOn, mine.bills, key, true);
        is.bill ||= billed < kept;
        is.note ||= near(billed - units(invoicedOn, its, key, true)) > kept;
      }
      return is.bill === is.note ? 'both' : is.bill ? 'bill' : 'note';
    };
    const prices = pricesOf(cameOn(group));
    const items = [...prices.keys()].filter(
      (key) => units(sentOn, mine.back, key) > 0
    );
    if (!items.length) continue;
    const papers = [
      { schemaName: PurchaseReceipt, name: String(r.name) },
      ...mine.back.map((x) => ({
        schemaName: PurchaseReceipt,
        name: String(x.name),
      })),
      ...[...mine.bills, ...its].map((x) => ({
        schemaName: PurchaseInvoice,
        name: String(x.name),
      })),
    ];
    const others = group
      .filter((x) => x !== r)
      .map((x) => ({ schemaName: PurchaseReceipt, name: String(x.name) }));
    // Costs are read from the documents: only for the few that have something open.
    let open: Money | null = null;
    if (isByBill && isClosed) {
      open = await leftOn(fyo, account, [...papers, ...others], own);
      if (!open.isZero()) await addCosts(group, [...mine.bills, ...its]);
    }
    // None has several prices by itself: the bill must have them.
    if (!group.some((x) => pricesOf(cameOn([x])).size))
      if (!open || open.isZero() || !isBilledSo(group, mine.bills)) continue;
    // 5 billed and 5 kept can be other ones: those billed went back, and their
    // debit note and the bill for the rest are still to come.
    const isToCome = [...prices].some(([key, its_]) => {
      const isAllIn = [false, true].some(
        (isPaid) =>
          units(cameOn, group, key, isPaid) ===
            units(invoicedOn, mine.bills, key, isPaid) &&
          units(sentOn, mine.back, key, isPaid) ===
            units(invoicedOn, its, key, isPaid)
      );
      if (isAllIn) return false;
      const papers = [
        linesIn(cameOn, group, key, true),
        linesIn(sentOn, mine.back, key, true),
        linesIn(invoicedOn, mine.bills, key, true),
        linesIn(invoicedOn, its, key, true),
      ];
      const paid = [...its_].filter((price) => price);
      if (!papers.flat().every((l) => paid.some((p) => isAt(l, p))))
        return false;
      return paid.some((p) => {
        const [got, back_, billed, noted] = papers.map((ls) =>
          sum(ls.filter((l) => isAt(l, p)))
        );
        return near(got - back_) !== near(billed - noted);
      });
    });
    // Without a bill it is closed when all went back: none is to come.
    const isTold = isClosed && !isToCome && isAtPrices(mine.bills, group);
    const left = isTold
      ? open ?? (await leftOn(fyo, account, [...papers, ...others], own))
      : null;
    const amount =
      left &&
      isOnlyRounding(left, invoicedOn([...mine.bills, ...its]), papers.length)
        ? fyo.pesa(0)
        : left;
    out.push({
      receipt: String(r.name),
      date: day(r),
      party: String(r.party ?? ''),
      items: [...new Set(items.map((key) => key.split('\u0000')[0]))].sort(),
      // An entry can name any of its deliveries.
      documents: [...papers.slice(1), ...others],
      amount,
      withGoods: amount,
      isToCome,
      waitsFor: isClosed && !isToCome ? null : missingOf(keys),
      hasFreeBack: items.some((key) => {
        const free = (on: On, of: Row[]) =>
          near(units(on, of, key) - units(on, of, key, true));
        return free(sentOn, mine.back) > free(invoicedOn, its);
      }),
    });
  }
  await countGoods(fyo, account, toDate, out);
  return out.sort((a, b) => (a.date + a.receipt < b.date + b.receipt ? -1 : 1));

  /**
   * What a unit of each line of these bills and notes cost, where a receipt was
   * made from the bill and has goods at that price.
   */
  async function addCosts(group: Row[], papers: Row[]): Promise<void> {
    const made = new Set(group.map((r) => r.backReference).filter(Boolean));
    const got = cameOn(group);
    for (const p of papers) {
      if (!made.has(p.name) && !made.has(p.returnAgainst)) continue;
      const doc = (await fyo.doc.getDoc(PurchaseInvoice, String(p.name), {
        skipDocumentCache: true,
      })) as Invoice;
      const each = new Map(
        (await receiptLineAmounts(doc)).flatMap((l) =>
          l.quantity
            ? [[l.row, Math.abs(l.posted.float / Number(l.quantity))]]
            : []
        )
      );
      for (const l of invoicedOn([p])) {
        const at = each.get(String(l.name));
        if (
          at !== undefined &&
          got.some(
            (c) => keyOf(c) === keyOf(l) && isNear(at, Number(c.rate), l)
          )
        )
          costs.set(String(l.name), at);
      }
    }
  }

  /** Whether each line of these receipts is at a price of their bills. */
  function isBilledSo(group: Row[], of: Row[]): boolean {
    return group.every((r) =>
      cameOn([r]).every((c) =>
        invoicedOn(of.filter((b) => isLinked(r, b))).some(
          (l) => keyOf(l) === keyOf(c) && isAt(l, Number(c.rate ?? 0))
        )
      )
    );
  }

  /** Whether each line of these bills is at a price of the receipt's. */
  function isAtPrices(of: Row[], group: Row[]): boolean {
    return of.every((b) => {
      const got = cameOn(group.filter((r) => isLinked(r, b)));
      return invoicedOn([b]).every((l) =>
        got.some((c) => keyOf(c) === keyOf(l) && isAt(l, Number(c.rate ?? 0)))
      );
    });
  }
}

/**
 * Issue 357: goods that went out and in again with `account` as the other one,
 * to put their value right, put the difference there. They don't say of which
 * receipt they are, so it goes against what is open the other way round.
 */
export async function countGoods(
  fyo: Fyo,
  account: string,
  toDate: string,
  all: LeftOpen[]
): Promise<void> {
  const off = all.filter((x) => x.amount && !x.amount.isZero());
  const items = [...new Set(off.flatMap((x) => x.items))];
  if (!items.length) return;
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.StockMovementItem, {
    fields: ['parent', 'item'],
    filters: { account, item: ['in', items] },
  })) as Row[];
  if (!lines.length) return;
  const moves = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockMovement, {
      fields: ['name', 'date'],
      filters: {
        name: ['in', [...new Set(lines.map((l) => String(l.parent)))]],
        submitted: true,
        cancelled: false,
      },
    })) as Row[]
  ).filter((m) => (storedCalendarDate(m.date as string) ?? '') <= toDate);
  const entries = moves.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
        fields: ['item', 'quantity', 'value', 'referenceName'],
        filters: {
          referenceType: ModelNameEnum.StockMovement,
          referenceName: ['in', moves.map((m) => String(m.name))],
          item: ['in', items],
        },
      })) as Row[])
    : [];
  const decimals = decimalsOf(fyo);
  for (const item of items) {
    const its = entries.filter(
      (e) =>
        e.item === item &&
        lines.some((l) => l.item === item && l.parent === e.referenceName)
    );
    // Goods that only came or went are for something else.
    if (!its.length || near(its.reduce((a, e) => a + Number(e.quantity), 0)))
      continue;
    const mine = off.filter((x) => x.items.includes(item));
    const open = new Map(mine.map((x) => [x.receipt, x.withGoods!.float]));
    const slack = 10 ** -decimals * (its.length + mine.length + 1);
    settleOpen(open, -its.reduce((a, e) => a + Number(e.value), 0), slack);
    for (const x of mine) {
      const left = open.get(x.receipt)!;
      x.withGoods = fyo.pesa(
        Math.abs(left) <= slack ? 0 : left.toFixed(decimals)
      );
    }
  }
}

/** What these documents left on `account`; 0 for a difference of rounding. */
export async function leftOn(
  fyo: Fyo,
  account: string,
  papers: OpenAfterReturn['documents'],
  /** What a draft among them would post there. */
  own = 0
): Promise<Money> {
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit', 'referenceType', 'referenceName'],
      filters: {
        account,
        reverted: false,
        referenceName: ['in', papers.map((p) => p.name)],
      },
    })) as Row[]
  ).filter((x) =>
    papers.some(
      (p) => p.schemaName === x.referenceType && p.name === x.referenceName
    )
  );
  const open = rows.reduce(
    (a, x) => a + Number(x.debit ?? 0) - Number(x.credit ?? 0),
    own
  );
  const decimals = decimalsOf(fyo);
  if (Math.abs(open) <= 10 ** -decimals * (rows.length + 1)) return fyo.pesa(0);
  return fyo.pesa(open.toFixed(decimals));
}

/** What a goods return's draft would post on `account`. */
async function postsOn(draft: Doc, account: string): Promise<number> {
  const posting = await (draft as StockTransfer).getPosting();
  return (posting?.entries ?? [])
    .filter((e) => e.account === account)
    .reduce((a, e) => a + (e.debit?.float ?? 0) - (e.credit?.float ?? 0), 0);
}

/** Lines by their paper. */
type On = (of: Row[]) => Row[];
function byPaper(lines: Row[]): On {
  const on = rowsBy(lines, 'parent');
  return (of) => on(of.map((p) => p.name));
}

/** The goods that these lines have at more than one price. */
function pricesOf(lines: Row[]): Map<string, Set<number>> {
  const all = new Map<string, Set<number>>();
  for (const l of lines) {
    if (!Number(l.quantity ?? 0)) continue;
    const its = all.get(keyOf(l)) ?? new Set<number>();
    all.set(keyOf(l), its.add(Number(l.rate ?? 0)));
  }
  return new Map([...all].filter(([, its]) => its.size > 1));
}
