/**
 * Pacioli (lead core2-task r9 item 4; verifier-2's r23 note): goods received
 * not yet invoiced (InventorySettings.stockReceivedButNotBilled; Vietnam
 * 3389), by receipt, at a date. Read-only, like foreignInvoicesNotRevalued:
 * for the agent and the approver at period close.
 *
 * A purchase receipt credits the account; the purchase invoice for it debits
 * it (a tracked item's purchase line goes to that account). Each live ledger
 * entry on the account is put to a receipt through its document:
 *
 * - the receipt itself, and its returns (`returnAgainst`);
 * - the invoices linked to it: made from it (the invoice's `backReference`)
 *   or the one it was made from (the receipt's `backReference`), and their
 *   returns.
 *
 * Goods receipts that share a bill are one entry (#459): `receipts` names them
 * all. So are a bill and goods receipts made from the same order lines, where
 * neither has a link of its own.
 *
 * A correction as #460 describes it is a posted journal entry that names a goods
 * receipt or its bill in its reference or remark, alone or with the same goods taken out and
 * in on this account. It counts only if it brings the entry to exactly 0; then
 * the entry says so (`correctedBy`) and has no price differences any more.
 *
 * Anything else on the account (an invoice with no receipt, a journal entry)
 * is listed as `unattributed`, so the receipts' open amounts and it add up
 * to the account's balance at the date.
 *
 * `priceDifferences` lists, per entry, the units billed at another rate than
 * they came at (company currency, per stock unit; billedPrices.ts): the
 * variance a fully invoiced receipt leaves on the account.
 *
 * Not to be mistaken for salesAcrossPeriods.ts's function of the same name.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { stillMissing } from './replacedByOrder';
import { PairPaper, pairsOf } from './typedPairs';
import { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import {
  afterNotes,
  afterReturns,
  BilledLine,
  CameLine,
  comparePrices,
  isRounding,
  isUnsure,
  NoteLine,
  OfOrders,
  priceDifferencesOf,
  Waiting,
  withoutWaiting,
} from './billedPrices';
import { receiptLineAmounts } from './receiptDiscount';
import { decimalsOf } from './valuation';
import {
  CORRECTION_LINK,
  DiscountNotCleared,
  discountNotCleared,
} from './receiptDiscountCorrection';

export interface ReceiptPriceDifference {
  item: string;
  /** The receipt's rate (company currency, per stock unit). */
  receiptRate: Money;
  /** The linked invoice's rate (company currency, per stock unit). */
  invoiceRate: Money;
  invoice: string;
  /** The quantity the invoice bills (stock unit). */
  quantity: number;
  /** (invoiceRate − receiptRate) × quantity. */
  difference: Money;
}

export interface ReceiptNotBilled {
  /** The oldest of `receipts`. */
  receipt: string;
  /** All goods receipts whose bills belong together. */
  receipts: string[];
  /** Of the oldest, and of the last one. */
  date: string;
  lastDate: string;
  party: string;
  /** Linked purchase invoices posted on or before the date. */
  invoices: string[];
  /** Credited by the receipt (less its returns). */
  received: Money;
  /** Debited by its linked invoices (less their returns). */
  billed: Money;
  /** Credited by the entries of `correctedBy`; 0 without any. */
  corrected: Money;
  /** Issue 460: what corrected its difference, exactly to 0. */
  correctedBy: { referenceType: string; referenceName: string }[];
  /** received − billed + corrected: what is still on the account for it. */
  open: Money;
  priceDifferences: ReceiptPriceDifference[];
  /**
   * Issue 460: what other prices alone leave of `open`, without what is still
   * to be billed or to come; null when no price differs but by rounding, or a
   * debit note put it right, or when it isn't sure which goods a bill is for
   * (isUnsure). Two items can come to 0.
   */
  byPrice: {
    amount: Money;
    differences: ReceiptPriceDifference[];
    /** Issue 434: one of its bills has a discount. */
    isDiscounted?: true;
  } | null;
  /**
   * Issue 474: the VAT, below 0, that a bill made from the purchase order left
   * here in a company that can't deduct it, as its goods receipt was made from
   * the order too; without what is still to be billed or to come. Null when
   * there is none, with another price (`byPrice` has the VAT in it then), and
   * for a bill with a discount.
   */
  vatLeft: Money | null;
  /**
   * The same for bills with a discount, on either side of the account; only
   * where all that is billed came and all that came is billed, so that nothing
   * else is open. `hasVat`: the VAT that is part of the cost is in it.
   */
  discountLeft: { amount: Money; hasVat: boolean } | null;
  /** Issue 434: nothing links the bill, it only may belong (typedPairs.ts). */
  isTyped?: true;
  /**
   * Issue 221: linked invoices posted before their discount before tax was
   * taken off stock and the cost of goods sold, whose discount is still
   * here: draft_receipt_discount_correction clears it.
   */
  discountsNotCleared: DiscountNotCleared[];
}

export interface ReceivedNotBilled {
  asOf: string;
  account: string | null;
  /** Receipts with an open amount or a price difference, oldest first. */
  receipts: ReceiptNotBilled[];
  /** Entries on the account not put to a receipt (credit − debit). */
  unattributed: {
    referenceType: string;
    referenceName: string;
    amount: Money;
  }[];
  /** The account's balance at the date (credit − debit). */
  balance: Money;
  /** Receipts' open amounts plus the unattributed equal the balance. */
  ties: boolean;
}

type Row = Record<string, unknown>;
const NAMES = 500;

export async function receivedNotBilled(
  fyo: Fyo,
  asOf: string,
  /** Issue 434: with bills typed by themselves, where they may belong. */
  isPaired = false
): Promise<ReceivedNotBilled> {
  const account =
    (fyo.singles.InventorySettings?.stockReceivedButNotBilled as string) ||
    null;
  const zero = fyo.pesa(0);
  if (!account) {
    return {
      asOf,
      account,
      receipts: [],
      unattributed: [],
      balance: zero,
      ties: true,
    };
  }

  const entries = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['referenceType', 'referenceName', 'debit', 'credit', 'date'],
      filters: { account, reverted: false },
    })) as Row[]
  ).filter((e) => (storedCalendarDate(e.date as string) ?? '') <= asOf);

  // A return is one with returnAgainst (isReturn isn't stored).
  const live = async (schemaName: string) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: [
          'name',
          'date',
          'party',
          'backReference',
          'returnAgainst',
          'order',
        ],
        filters: { submitted: true, cancelled: false },
      })) as Row[]
    ).map((r): Row => ({ ...r, isReturn: !!r.returnAgainst }));
  const receipts = await live(ModelNameEnum.PurchaseReceipt);
  const invoices = await live(ModelNameEnum.PurchaseInvoice);

  // Each document → the entry it belongs to, by that entry's first receipt.
  const key = (type: string, name: string) => `${type}\u0000${name}`;
  let originals = receipts
    .filter((r) => !r.isReturn)
    .map(
      (r): Row => ({ ...r, day: storedCalendarDate(r.date as string) ?? '' })
    )
    .sort(
      (a, b) =>
        String(a.day).localeCompare(String(b.day)) ||
        String(a.name).localeCompare(String(b.name))
    );
  const bills = invoices.filter((x) => !x.isReturn);
  const sent = {
    notes: invoices.filter((x) => x.isReturn),
    backs: receipts.filter((x) => x.isReturn),
    asOf,
  };
  let tied = await together(fyo, originals, bills, sent);
  const typed = isPaired
    ? await typedPairs(fyo, {
        ...{ account, originals, bills, sent, tied, entries },
      })
    : new Map<string, string>();
  if (typed.size) {
    // As if each goods receipt had been made from its bill.
    originals = originals.map((r) => {
      const backReference = typed.get(String(r.name));
      return backReference ? { ...r, backReference } : r;
    });
    tied = await together(fyo, originals, bills, sent);
  }
  const { firstOf, invoiceOwner, onlyOrder, unsure, waiting } = tied;
  const orders = await readOrders(fyo, onlyOrder.values());
  const owner = new Map<string, string>();
  for (const r of receipts) {
    const of = firstOf.get(String(r.isReturn ? r.returnAgainst : r.name));
    if (of) owner.set(key(ModelNameEnum.PurchaseReceipt, String(r.name)), of);
  }
  // Issue 221: a correction of an invoice's discount belongs to its receipt.
  const corrections = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', CORRECTION_LINK],
    filters: { submitted: true, cancelled: false },
  })) as Row[];
  for (const c of corrections) {
    const of = invoiceOwner.get(String(c[CORRECTION_LINK] ?? ''));
    if (c[CORRECTION_LINK] && of) {
      owner.set(key(ModelNameEnum.JournalEntry, String(c.name)), of);
    }
  }
  for (const inv of invoices) {
    const of = inv.isReturn
      ? invoiceOwner.get(String(inv.returnAgainst ?? ''))
      : invoiceOwner.get(String(inv.name));
    if (of) {
      owner.set(key(ModelNameEnum.PurchaseInvoice, String(inv.name)), of);
    }
  }

  const byReceipt = new Map<
    string,
    {
      received: Money;
      billed: Money;
      invoices: Set<string>;
      /** Its goods returns and debit notes. */
      returns: Set<string>;
      notes: Set<string>;
    }
  >();
  const isReturn = new Set(
    receipts.filter((r) => r.isReturn).map((r) => String(r.name))
  );
  const invoiceOf = new Map(invoices.map((x) => [String(x.name), x]));
  const unattributed = new Map<string, Money>();
  let balance = zero;
  for (const e of entries) {
    const amount = fyo
      .pesa(String(e.credit ?? 0))
      .sub(fyo.pesa(String(e.debit ?? 0)));
    balance = balance.add(amount);
    const type = String(e.referenceType);
    const name = String(e.referenceName);
    const of = owner.get(key(type, name));
    if (!of) {
      const k = key(type, name);
      unattributed.set(k, (unattributed.get(k) ?? zero).add(amount));
      continue;
    }
    const acc = byReceipt.get(of) ?? {
      received: zero,
      billed: zero,
      invoices: new Set<string>(),
      returns: new Set<string>(),
      notes: new Set<string>(),
    };
    if (type === ModelNameEnum.PurchaseReceipt) {
      acc.received = acc.received.add(amount);
      if (isReturn.has(name)) acc.returns.add(name);
    } else {
      acc.billed = acc.billed.sub(amount);
      const inv =
        type === ModelNameEnum.PurchaseInvoice ? invoiceOf.get(name) : null;
      if (inv) (inv.isReturn ? acc.notes : acc.invoices).add(name);
    }
    byReceipt.set(of, acc);
  }

  const originalsOf = new Map<string, Row[]>();
  for (const r of originals) {
    const first = firstOf.get(String(r.name)) ?? '';
    originalsOf.set(first, [...(originalsOf.get(first) ?? []), r]);
  }
  const lines = await linesFor(
    fyo,
    [...byReceipt].flatMap(([first, acc]) =>
      acc.invoices.size
        ? [
            {
              receipts: (originalsOf.get(first) ?? []).map((x) =>
                String(x.name)
              ),
              ...acc,
            },
          ]
        : []
    )
  );
  const out: ReceiptNotBilled[] = [];
  for (const [first, acc] of byReceipt) {
    // A receipt dated after the date is listed when its invoice is on the
    // account by then (invoiced before the goods came).
    const its = originalsOf.get(first) ?? [];
    const [r] = its;
    if (!r) continue;
    const names = its.map((x) => String(x.name));
    const own = [...acc.invoices].sort();
    const discountsNotCleared: DiscountNotCleared[] = [];
    for (const invoice of own) {
      const left = await discountNotCleared(fyo, invoice, asOf);
      if (left) discountsNotCleared.push(left);
    }
    out.push({
      receipt: first,
      receipts: names,
      date: String(r.day),
      lastDate: its.map((x) => String(x.day)).reduce((a, b) => (b > a ? b : a)),
      party: String(r.party ?? ''),
      invoices: own,
      received: acc.received,
      billed: acc.billed,
      corrected: zero,
      correctedBy: [],
      open: acc.received.sub(acc.billed),
      ...differences(lines, {
        receipts: names,
        inBy: names.filter((_, i) => String(its[i].day) <= asOf),
        invoices: own,
        returns: [...acc.returns].sort(),
        notes: [...acc.notes].sort(),
        open: acc.received.sub(acc.billed),
        orders: ordersOf(own, onlyOrder, orders, unsure),
        isTyped: typed.has(first),
        waiting: waiting.filter((w) => acc.invoices.has(w.invoice)),
      }),
      discountsNotCleared,
      ...(typed.has(first) && own.length ? { isTyped: true } : {}),
    });
  }
  await putCorrections(fyo, out, unattributed, entries);
  const listed = out.filter(
    (x) =>
      !x.open.isZero() ||
      x.priceDifferences.length ||
      // As much as the goods that no bill is for: together they come to 0.
      x.vatLeft ||
      x.correctedBy.length ||
      x.discountsNotCleared.length
  );
  listed.sort((a, b) =>
    a.date === b.date
      ? a.receipt.localeCompare(b.receipt)
      : a.date < b.date
      ? -1
      : 1
  );

  const other = [...unattributed.entries()]
    .filter(([, amount]) => !amount.isZero())
    .map(([k, amount]) => {
      const [referenceType, referenceName] = k.split('\u0000');
      return { referenceType, referenceName, amount };
    });
  const sum = out
    .reduce((a, x) => a.add(x.open), zero)
    .add(other.reduce((a, x) => a.add(x.amount), zero));
  return {
    asOf,
    account,
    receipts: listed,
    unattributed: other,
    balance,
    ties: sum.eq(balance),
  };
}

/** What no link ties to anything by the date, paired by units (issue 434). */
async function typedPairs(
  fyo: Fyo,
  of: {
    account: string;
    originals: Row[];
    bills: Row[];
    sent: TakenBack;
    tied: Awaited<ReturnType<typeof together>>;
    /** On the account. */
    entries: Row[];
  }
): Promise<Map<string, string>> {
  const { asOf, notes, backs } = of.sent;
  const day = (r: Row) => storedCalendarDate(r.date as string) ?? '';
  const isBy = (r: Row) => day(r) <= asOf;
  const { firstOf, invoiceOwner } = of.tied;
  const billed = new Set(invoiceOwner.values());
  const receipts = of.originals.filter(
    (r) => isBy(r) && !billed.has(firstOf.get(String(r.name))!)
  );
  const typed = of.bills.filter(
    (b) =>
      isBy(b) &&
      !b.backReference &&
      !b.order &&
      !invoiceOwner.has(String(b.name))
  );
  if (!receipts.length || !typed.length) return new Map();
  const parties = new Set(typed.map((b) => String(b.party)));
  const mine = receipts.filter((r) => parties.has(String(r.party)));
  /** What went back of each, by day. */
  const sentBack = new Map<string, { name: string; day: string }[]>();
  for (const d of [...backs, ...notes].filter(isBy)) {
    const of = String(d.returnAgainst ?? '');
    const its = sentBack.get(of) ?? [];
    its.push({ name: String(d.name), day: day(d) });
    sentBack.set(of, its);
  }
  const against = (name: string, month = '9999') =>
    (sentBack.get(name) ?? [])
      .filter((d) => d.day.slice(0, 7) <= month)
      .map((d) => d.name);
  const lines = await linesFor(fyo, [
    {
      receipts: mine.map((r) => String(r.name)),
      returns: mine.flatMap((r) => against(String(r.name))),
      invoices: typed.map((b) => String(b.name)),
      notes: typed.flatMap((b) => against(String(b.name))),
    },
  ]);
  // Services and costs on the bill aren't on the account.
  const onAccount = new Set<string>();
  const names = typed.map((b) => String(b.name));
  for (let i = 0; i < names.length; i += NAMES)
    for (const l of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
      fields: ['parent', 'item'],
      filters: {
        parent: ['in', names.slice(i, i + NAMES)],
        account: of.account,
      },
    })) as Row[])
      onAccount.add(`${String(l.parent)}\u0000${String(l.item)}`);
  const isBill = new Set(names);
  const known = new Map<string, Goods>();
  /** As at the end of that month. */
  const goodsAt = (name: string, month: string) => {
    const back = against(name, month);
    const key = `${name}\u0000${back.length}`;
    const read = known.get(key);
    if (read) return read;
    const of = isBill.has(name)
      ? lines.goodsOf({
          ...{ receipts: [], returns: [], invoices: [name], notes: back },
        }).billed
      : lines.goodsOf({
          ...{ receipts: [name], returns: back, invoices: [], notes: [] },
        }).came;
    // Free goods have no price to compare; they are asked about elsewhere.
    const priced = (of as (CameLine | BilledLine)[]).filter(
      (l) =>
        !l.rate.isZero() &&
        (!isBill.has(name) || onAccount.has(`${name}\u0000${l.item}`))
    );
    const its = { lines: priced, same: sameLines(priced) };
    known.set(key, its);
    return its;
  };
  const unitsAt = (name: string, month: string) => {
    const units = new Map<string, number>();
    for (const l of goodsAt(name, month).lines)
      units.set(l.item, (units.get(l.item) ?? 0) + l.quantity);
    return units;
  };
  const named = await firstNamed(
    fyo,
    of.entries,
    [...mine, ...typed].map((r) => String(r.name))
  );
  const paper = (r: Row): PairPaper => {
    const name = String(r.name);
    const back = (sentBack.get(name) ?? []).map((d) => d.day.slice(0, 7));
    return {
      ...{ name, party: String(r.party ?? ''), day: day(r) },
      units: unitsAt(name, ''),
      later: [...new Set(back)].sort().map((m) => [m, unitsAt(name, m)]),
      named: named.get(name),
    };
  };
  const decimals = decimalsOf(fyo);
  // Many papers have the same goods at the same prices: each two once.
  const ids = new Map<string, number>();
  const byId: Goods[] = [];
  const compared = new Map<string, boolean>();
  return pairsOf(mine.map(paper), typed.map(paper), {
    of: (name, month) => {
      const its = goodsAt(name, month);
      const id = ids.get(its.same) ?? byId.push(its) - 1;
      ids.set(its.same, id);
      return id;
    },
    isSame: (came, billed) => {
      const key = `${came} ${billed}`;
      const isSame =
        compared.get(key) ??
        priceDifferencesOf(
          byId[came].lines as CameLine[],
          byId[billed].lines as BilledLine[]
        ).every((x) => isRounding(x, decimals));
      compared.set(key, isSame);
      return isSame;
    },
  });
}

interface Goods {
  lines: (CameLine | BilledLine)[];
  /** The same text for the same goods at the same prices. */
  same: string;
}
function sameLines(lines: (CameLine | BilledLine)[]): string {
  // Two prices even out in one place, not in two. Which ones doesn't matter.
  const places = new Map<string, number>();
  const placeOf = (place?: string) => {
    if (place === undefined) return null;
    if (!places.has(place)) places.set(place, places.size);
    return places.get(place);
  };
  return JSON.stringify(
    lines.map((l) => {
      const { near, withVat, own } = l as BilledLine;
      return [
        ...[l.item, l.quantity, l.rate.store, near],
        ...[withVat, own].map((x) => x && [x.rate.store, x.near]),
        placeOf((l as Partial<CameLine>).place),
      ];
    })
  );
}

/** By goods receipt or bill, the month of the first entry that names it. */
async function firstNamed(
  fyo: Fyo,
  entries: Row[],
  names: string[]
): Promise<Map<string, string>> {
  const days = new Map<string, string>();
  for (const e of entries)
    if (e.referenceType === ModelNameEnum.JournalEntry)
      days.set(
        String(e.referenceName),
        storedCalendarDate(e.date as string) ?? ''
      );
  const out = new Map<string, string>();
  for (const [entry, doc] of await textsOf(fyo, [...days.keys()])) {
    const month = days.get(entry)!.slice(0, 7);
    for (const name of names)
      if (
        isNamedIn({ receipts: [name], invoices: [] }, doc) &&
        month < (out.get(name) ?? '9999')
      )
        out.set(name, month);
  }
  return out;
}

interface TakenBack {
  /** Debit notes: what they took back needs no goods receipt. */
  notes: Row[];
  /** Goods returns: what was replaced since came with another goods receipt. */
  backs: Row[];
  asOf: string;
}

/**
 * Which goods receipts belong together, by their bills: each one's first, and
 * each bill's. Oldest first in `originals`. `onlyOrder`: the bills that have an
 * order, with that order, where goods that came from it can be the bill's: no
 * goods receipt is of the bill itself, or those made from it have less than it.
 * `unsure`: those of them where it can't be told which goods are the bill's.
 * `waiting`: of them, what went back and no new goods came for.
 */
export async function together(
  fyo: Fyo,
  originals: Row[],
  bills: Row[],
  sent: TakenBack
) {
  const at = new Map(originals.map((r, i) => [String(r.name), i]));
  const parent = originals.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const join = (a: number, b: number) => {
    const [x, y] = [root(a), root(b)];
    parent[Math.max(x, y)] = Math.min(x, y);
  };
  const ofBill = new Map<string, number>();
  const put = (bill: string, receipt: number) => {
    const had = ofBill.get(bill);
    if (had === undefined) ofBill.set(bill, receipt);
    else join(had, receipt);
  };
  const names = new Set(bills.map((b) => String(b.name)));
  const hasBill = new Set<number>();
  originals.forEach((r, i) => {
    const bill = String(r.backReference ?? '');
    if (!names.has(bill)) return;
    put(bill, i);
    hasBill.add(i);
  });
  for (const b of bills) {
    const i = at.get(String(b.backReference ?? ''));
    if (i === undefined) continue;
    put(String(b.name), i);
    hasBill.add(i);
  }
  // Both from an order: by its lines, where neither has a link of its own. The
  // order doesn't tell which bill is for which receipt, so two such bills for one
  // order line, and all its receipts without a bill, are one entry.
  const unlinked = bills.filter((b) => b.order && !ofBill.has(String(b.name)));
  // A bill whose goods came partly with a goods receipt of its own, partly with
  // one from the order (#474): only for what the bill still lacks.
  const partly = bills.filter((b) => b.order && ofBill.has(String(b.name)));
  const orders = new Set([...unlinked, ...partly].map((b) => String(b.order)));
  const unbilled = originals.filter(
    (r, i) => !hasBill.has(i) && orders.has(String(r.order ?? ''))
  );
  const lacking = new Set<string>();
  const unsure = new Set(unlinked.map((b) => String(b.name)));
  let waiting: Waiting[] = [];
  if (unbilled.length) {
    const ofLine = new Map<string, number[]>();
    const rates = new Map<string, Set<string>>();
    const hasOnePrice = (line: string) => rates.get(line)?.size === 1;
    for (const l of await linesOf(fyo, 'PurchaseReceiptItem', unbilled)) {
      const i = at.get(String(l.parent));
      if (!l.orderItem || i === undefined) continue;
      const line = String(l.orderItem);
      ofLine.set(line, [...(ofLine.get(line) ?? []), i]);
      rates.set(line, (rates.get(line) ?? new Set()).add(String(l.rate)));
    }
    for (const l of await linesOf(fyo, 'PurchaseInvoiceItem', unlinked))
      for (const i of ofLine.get(String(l.orderItem ?? '')) ?? [])
        put(String(l.parent), i);
    const orders = new Set(unbilled.map((r) => r.order));
    const its = partly.filter((b) => orders.has(b.order));
    const rootOf = (b: Row) => root(ofBill.get(String(b.name))!);
    const found = await lacks(
      fyo,
      its.map((b) => ({ ...b, group: rootOf(b) })),
      originals.map((r, i) => ({ ...r, group: root(i) })),
      sent
    );
    waiting = found.waiting;
    for (const { bill, line, isReplaced } of found.lacks) {
      const more = ofLine.get(line) ?? [];
      for (const i of more) put(bill, i);
      if (!more.length) continue;
      lacking.add(bill);
      // New goods for those that went back are the bill's: no question which,
      // where they came at one price.
      if (!isReplaced || !hasOnePrice(line)) unsure.add(bill);
    }
  }
  const first = (i: number) => String(originals[root(i)].name);
  return {
    firstOf: new Map([...at].map(([name, i]) => [name, first(i)])),
    invoiceOwner: new Map([...ofBill].map(([name, i]) => [name, first(i)])),
    onlyOrder: new Map(
      [...unlinked, ...partly.filter((b) => lacking.has(String(b.name)))].map(
        (b) => [String(b.name), String(b.order)]
      )
    ),
    unsure,
    waiting,
  };
}

type OfGroup = Row & { group: number };
interface Lack {
  bill: string;
  /** Of the order. */
  line: string;
  /** Only since goods went back and new ones came. */
  isReplaced: boolean;
}

/** Units of an order line, for `lacks`. */
interface OfLine {
  /** Billed, less what came and what is credited. */
  units: number;
  replaced: number;
  missing: number;
  credited: number;
  /** Credited ones that seemed missing, as more of the order is to come. */
  open: number;
}

/**
 * The order lines of which bills have more than their own goods receipts,
 * together with those that share them. Goods that went back count where the
 * order says that new ones came (issue 379): the others wait for their debit
 * note, `waiting`.
 */
async function lacks(
  fyo: Fyo,
  bills: OfGroup[],
  receipts: OfGroup[],
  { notes, backs, asOf }: TakenBack
): Promise<{ lacks: Lack[]; waiting: Waiting[] }> {
  if (!bills.length) return { lacks: [], waiting: [] };
  const groupOf = (docs: OfGroup[]) =>
    new Map(docs.map((d) => [String(d.name), d.group]));
  const [ofBills, ofReceipts] = [groupOf(bills), groupOf(receipts)];
  const groups = new Set(ofBills.values());
  /** By group and order line: what the bills have more, and new goods. */
  const left = new Map<string, OfLine>();
  const at = (group: number, line: string) => {
    const key = `${group}\u0000${line}`;
    const its = left.get(key) ?? {
      units: 0,
      replaced: 0,
      missing: 0,
      credited: 0,
      open: 0,
    };
    left.set(key, its);
    return its;
  };
  /** Their lines of an order, by group. */
  const read = async (
    schemaName: string,
    docs: Row[],
    group: (d: Row) => number | undefined
  ) => {
    const its = new Map(docs.map((d) => [String(d.name), group(d)]));
    const own = docs.filter((d) => groups.has(its.get(String(d.name)) ?? -1));
    const lines = own.length ? await linesOf(fyo, schemaName, own) : [];
    return lines
      .filter((l) => l.orderItem)
      .map((l) => ({
        ...{ name: String(l.parent), item: String(l.item) },
        ...{ line: String(l.orderItem), group: its.get(String(l.parent))! },
        units: Math.abs(Number(l.quantity ?? 0)),
      }));
  };
  const billed = await read(
    'PurchaseInvoiceItem',
    bills,
    (b) => ofBills.get(String(b.name))!
  );
  for (const l of billed) at(l.group, l.line).units += l.units;
  for (const l of await read('PurchaseReceiptItem', receipts, (r) =>
    ofReceipts.get(String(r.name))
  ))
    at(l.group, l.line).units -= l.units;
  const day = (d: Row) => storedCalendarDate(d.date as string) ?? '';
  const isBy = (d: Row) => day(d) <= asOf;
  for (const l of await read('PurchaseInvoiceItem', notes.filter(isBy), (n) =>
    ofBills.get(String(n.returnAgainst))
  )) {
    const its = at(l.group, l.line);
    its.units -= l.units;
    its.credited += l.units;
  }
  const sent = backs.filter(isBy).sort((a, b) => day(a).localeCompare(day(b)));
  const order = new Map(sent.map((d, i) => [String(d.name), i]));
  const gone = (
    await read('PurchaseReceiptItem', sent, (d) =>
      ofReceipts.get(String(d.returnAgainst))
    )
  ).sort((a, b) => order.get(a.name)! - order.get(b.name)!);
  const missing = gone.length ? await stillMissing(fyo, gone, asOf) : [];
  gone.forEach((l, i) => {
    const its = at(l.group, l.line);
    its.replaced += l.units - missing[i];
    its.missing += missing[i];
  });
  // What is credited waits for nothing, also while more of the order is to come.
  // Then nobody can tell the new goods from the rest of the order (`open`).
  for (const its of left.values()) {
    const gone = its.replaced + its.missing;
    const waits = Math.max(0, Math.min(its.missing, gone - its.credited));
    its.open = its.missing - waits;
    its.missing = waits;
    its.replaced = gone - waits;
  }
  const lines = billed.map((l) => ({ ...l, its: at(l.group, l.line) }));
  const lacking = lines.filter(({ its }) => its.units + its.replaced > 1e-6);
  const waiting: Waiting[] = [];
  // Also of lines that lack nothing: their goods receipts are joined as well.
  const joined = new Set(lacking.map((l) => l.group));
  for (const { its, group, ...l } of lines) {
    if (!joined.has(group)) continue;
    // Goods that no bill was for can have gone back as well: they wait for none.
    const most = Math.min(its.missing, its.units + its.replaced + its.missing);
    if (most > 1e-6)
      waiting.push({ invoice: l.name, item: l.item, units: most });
    // Once, also where two lines or bills have it.
    its.missing = 0;
  }
  return {
    lacks: lacking.map(({ its, ...l }) => ({
      ...{
        bill: l.name,
        line: l.line,
        isReplaced: its.units + its.open <= 1e-6,
      },
    })),
    waiting,
  };
}

/**
 * What these purchase orders say (isUnsure): nothing more comes for a closed
 * one. `before`: drafts that a batch posts first.
 */
export async function readOrders(
  fyo: Fyo,
  orders: Iterable<string>,
  before: string[] = []
): Promise<Map<string, OfOrders>> {
  const { PurchaseOrder, PurchaseOrderItem, PurchaseReceipt } = ModelNameEnum;
  const { PurchaseReceiptItem } = ModelNameEnum;
  const read = async (
    schemaName: string,
    of: string,
    names: Iterable<string>,
    fields: string[]
  ) => {
    const all = [...new Set(names)];
    const out: Row[] = [];
    for (let i = 0; i < all.length; i += NAMES)
      out.push(
        ...((await fyo.db.getAllRaw(schemaName, {
          fields,
          filters: { [of]: ['in', all.slice(i, i + NAMES)] },
        })) as Row[])
      );
    return out;
  };
  const heads = await read(PurchaseOrder, 'name', orders, ['name', 'status']);
  const out = new Map<string, OfOrders>(
    heads.map((o) => [String(o.name), { toCome: new Set(), came: [] }])
  );
  const lines = await read(PurchaseOrderItem, 'parent', out.keys(), [
    ...['name', 'parent', 'item', 'quantity'],
  ]);
  const orderOf = new Map(lines.map((l) => [String(l.name), String(l.parent)]));
  const left = new Map(
    lines.map((l) => [String(l.name), Number(l.quantity ?? 0)])
  );
  const rows = await read(PurchaseReceiptItem, 'orderItem', orderOf.keys(), [
    ...['parent', 'orderItem', 'item', 'quantity', 'rate'],
  ]);
  const live = new Map(
    (
      await read(
        PurchaseReceipt,
        'name',
        rows.map((r) => String(r.parent)),
        ['name', 'submitted', 'cancelled', 'returnAgainst']
      )
    )
      .filter(
        (r) =>
          !Number(r.cancelled) &&
          (Number(r.submitted) || before.includes(String(r.name)))
      )
      .map((r) => [String(r.name), r])
  );
  for (const r of rows) {
    const receipt = String(r.parent);
    if (!live.has(receipt)) continue;
    // A return's quantity is below 0: it can come again.
    const line = String(r.orderItem);
    left.set(line, left.get(line)! - Number(r.quantity ?? 0));
    if (!live.get(receipt)!.returnAgainst)
      out.get(orderOf.get(line)!)!.came.push({
        ...{ receipt, item: String(r.item) },
        rate: fyo.pesa(String(r.rate ?? 0)),
      });
  }
  const closed = new Set(
    heads.filter((o) => o.status === 'closed').map((o) => String(o.name))
  );
  for (const l of lines)
    if (!closed.has(String(l.parent)) && left.get(String(l.name))! > 1e-6)
      out.get(String(l.parent))!.toCome.add(String(l.item));
  return out;
}

/** Of bills that belong together: null when each has its goods receipt. */
export function ordersOf(
  bills: string[],
  onlyOrder: Map<string, string>,
  read: Map<string, OfOrders>,
  /** `together`. */
  unsure: Set<string>
): OfOrders | null {
  const names = new Set(bills.flatMap((name) => onlyOrder.get(name) ?? []));
  const all = [...names].flatMap((name) => read.get(name) ?? []);
  return all.length
    ? {
        toCome: new Set(all.flatMap((x) => [...x.toCome])),
        came: all.flatMap((x) => x.came),
        isSure: !bills.some((name) => unsure.has(name)),
      }
    : null;
}

async function linesOf(
  fyo: Fyo,
  schemaName: string,
  docs: Row[]
): Promise<Row[]> {
  const names = docs.map((d) => String(d.name));
  const out: Row[] = [];
  for (let i = 0; i < names.length; i += 500)
    out.push(
      ...((await fyo.db.getAllRaw(schemaName, {
        fields: ['parent', 'item', 'orderItem', 'quantity', 'rate'],
        filters: { parent: ['in', names.slice(i, i + 500)] },
      })) as Row[])
    );
  return out;
}

/** `name` as a whole word: PREC-100 isn't in "PREC-1001". */
function hasName(text: unknown, name: string): boolean {
  const it = String(text ?? '');
  const isPart = (c: string | undefined) => !!c && /[\p{L}\p{N}_-]/u.test(c);
  for (let i = it.indexOf(name); i >= 0; i = it.indexOf(name, i + 1))
    if (!isPart(it[i - 1]) && !isPart(it[i + name.length])) return true;
  return false;
}

/** What journal entries say, by name, in one read. */
export async function textsOf(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, Row>> {
  const out = new Map<string, Row>();
  for (let i = 0; i < names.length; i += NAMES)
    for (const doc of (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: [
        'name',
        'entryType',
        'referenceNumber',
        'userRemark',
        'remarkEn',
      ],
      filters: { name: ['in', names.slice(i, i + NAMES)] },
    })) as Row[])
      out.set(String(doc.name), doc);
  return out;
}

/** Whether an entry names one of its goods receipts or bills. */
export const isNamedIn = (
  x: Pick<ReceiptNotBilled, 'receipts' | 'invoices'>,
  doc: Row
): boolean =>
  [...x.receipts, ...x.invoices].some((name) =>
    [doc.referenceNumber, doc.userRemark, doc.remarkEn].some((text) =>
      hasName(text, name)
    )
  );

/**
 * Issue 460: puts what corrected an entry's difference to it, if it brings it
 * to exactly 0. The journal entry says which goods receipt or bill it is for; a stock
 * movement can't, so it goes by the items, and only where one entry has them.
 * Both on or after the first goods receipt, not the bill: #460 has goods of
 * December corrected on 31 December, before the bill of January is entered.
 */
async function putCorrections(
  fyo: Fyo,
  out: ReceiptNotBilled[],
  unattributed: Map<string, Money>,
  entries: Row[]
) {
  const { JournalEntry, StockMovement } = ModelNameEnum;
  const isWrong = (x: ReceiptNotBilled) =>
    x.invoices.length > 0 && (!x.open.isZero() || !!x.priceDifferences.length);
  const wrong = out.filter(isWrong);
  if (!wrong.length) return;
  const dayOf = new Map(
    entries.map((e) => [
      `${String(e.referenceType)}\u0000${String(e.referenceName)}`,
      storedCalendarDate(e.date as string) ?? '',
    ])
  );
  const left = (type: string) =>
    [...unattributed.keys()].filter((k) => k.startsWith(`${type}\u0000`));
  const nameOf = (k: string) => k.split('\u0000')[1];

  const byEntry = new Map<ReceiptNotBilled, string[]>();
  const own = left(JournalEntry);
  const docs = await textsOf(fyo, own.map(nameOf));
  for (const k of own) {
    const doc = docs.get(nameOf(k));
    if (!doc) continue;
    const its = out.filter((x) => isNamedIn(x, doc));
    const [one] = its;
    if (its.length !== 1 || !isWrong(one)) continue;
    if ((dayOf.get(k) ?? '') < one.date) continue;
    byEntry.set(one, [...(byEntry.get(one) ?? []), k]);
  }
  if (!byEntry.size) return;

  const itemsOf = new Map<ReceiptNotBilled, Set<string>>();
  for (const x of wrong) {
    const lines = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
      fields: ['item'],
      filters: { parent: ['in', x.receipts] },
    })) as Row[];
    itemsOf.set(x, new Set(lines.map((l) => String(l.item))));
  }
  const moves: { k: string; items: string[] }[] = [];
  for (const k of left(StockMovement)) {
    const lines = (await fyo.db.getAllRaw('StockMovementItem', {
      fields: ['item'],
      filters: { parent: nameOf(k) },
    })) as Row[];
    moves.push({ k, items: lines.map((l) => String(l.item)) });
  }
  const zero = fyo.pesa(0);
  for (const [x, own] of byEntry) {
    const fits = moves
      .filter(
        (m) =>
          m.items.every((i) => itemsOf.get(x)!.has(i)) &&
          (dayOf.get(m.k) ?? '') >= x.date &&
          !wrong.some(
            (y) => y !== x && m.items.some((i) => itemsOf.get(y)!.has(i))
          )
      )
      .map((m) => m.k);
    for (const all of [own, [...own, ...fits]]) {
      const corrected = all.reduce((a, k) => a.add(unattributed.get(k)!), zero);
      if (!x.open.add(corrected).isZero() || corrected.isZero()) continue;
      Object.assign(x, {
        corrected,
        open: zero,
        priceDifferences: [],
        byPrice: null,
        vatLeft: null,
        discountLeft: null,
        correctedBy: all.map((k) => {
          const [referenceType, referenceName] = k.split('\u0000');
          return { referenceType, referenceName };
        }),
      });
      for (const k of all) unattributed.delete(k);
      break;
    }
  }
}

interface Lines {
  fyo: Fyo;
  /** By goods receipt or goods return. */
  came: Map<string, CameLine[]>;
  /** By bill or debit note. */
  billed: Map<string, BilledLine[]>;
  /** What came less what went back, and what is billed after debit notes. */
  goodsOf: (its: DocumentsOf) => {
    all: CameLine[];
    came: CameLine[];
    billed: BilledLine[];
    forPrice: NoteLine[];
  };
  /** VAT in their cost, and no discount. */
  isOnlyVatInCost: (invoices: string[]) => boolean;
  /** One of them has a discount. */
  hasDiscount: (invoices: string[]) => boolean;
  hasVatInCost: (invoices: string[]) => boolean;
}

interface DocumentsOf {
  receipts: string[];
  returns: string[];
  invoices: string[];
  notes: string[];
}

/** The lines of all these documents, in one read of each kind. */
export async function linesFor(
  fyo: Fyo,
  all: {
    receipts: Iterable<string>;
    returns: Iterable<string>;
    invoices: Iterable<string>;
    notes: Iterable<string>;
  }[]
): Promise<Lines> {
  const read = async (
    schemaName: string,
    of: string,
    names: string[],
    fields: string[]
  ) => {
    const out: Row[] = [];
    for (let i = 0; i < names.length; i += NAMES)
      out.push(
        ...((await fyo.db.getAllRaw(schemaName, {
          fields,
          filters: { [of]: ['in', names.slice(i, i + NAMES)] },
          ...(of === 'parent' ? { orderBy: 'idx', order: 'asc' } : {}),
        })) as Row[])
      );
    return out;
  };
  const by = <T>(rows: Row[], to: (l: Row) => T) => {
    const out = new Map<string, T[]>();
    for (const l of rows) {
      const its = out.get(String(l.parent));
      if (its) its.push(to(l));
      else out.set(String(l.parent), [to(l)]);
    }
    return out;
  };
  const receipts = all.flatMap((x) => [...x.receipts, ...x.returns]);
  const invoices = all.flatMap((x) => [...x.invoices, ...x.notes]);
  const {
    PurchaseReceipt,
    PurchaseReceiptItem,
    PurchaseInvoiceItem,
    PurchaseInvoice,
  } = ModelNameEnum;
  const heads = new Map(
    (
      await read(PurchaseInvoice, 'name', invoices, [
        ...['name', 'exchangeRate', 'vatPostedTo'],
        ...['discountAmount', 'discountPercent'],
      ])
    ).map((r) => [String(r.name), r])
  );
  /** What a price with VAT, rounded for each unit, can be off. */
  const half = 0.5 * 10 ** -decimalsOf(fyo) + 1e-6;
  const isInCost = [...heads.values()].some((r) => r.vatPostedTo === 'Cost');
  /** By tax, what it adds to a price of 1. */
  const vat = new Map<string, number>();
  if (isInCost)
    for (const d of (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
      fields: ['parent', 'rate'],
    })) as Row[]) {
      const tax = String(d.parent);
      vat.set(tax, (vat.get(tax) ?? 0) + Number(d.rate ?? 0) / 100);
    }
  const came = by(
    await read(PurchaseReceiptItem, 'parent', receipts, [
      ...['parent', 'item', 'rate', 'quantity', 'location', 'batch'],
    ]),
    (l) => cameLine(fyo, l)
  );
  const billLines = await read(PurchaseInvoiceItem, 'parent', invoices, [
    ...['name', 'parent', 'item', 'rate', 'quantity', 'tax', 'account'],
    ...['itemDiscountAmount', 'itemDiscountPercent'],
  ]);
  const account = fyo.singles.InventorySettings?.stockReceivedButNotBilled;
  const hasAny = (r: Row, fields: string[]) =>
    fields.some((f) => Math.abs(Number(r[f] ?? 0)) > 0);
  /**
   * Bills that post another amount than their price: less a discount, or with
   * their VAT, a line's part of which is rounded for the whole bill, and in
   * dollars with the exchange. `withVat` alone misses both.
   */
  const postsOther = new Set([
    ...[...heads.values()]
      .filter(
        (r) =>
          r.vatPostedTo === 'Cost' ||
          hasAny(r, ['discountAmount', 'discountPercent'])
      )
      .map((r) => String(r.name)),
    ...billLines
      .filter((l) => hasAny(l, ['itemDiscountAmount', 'itemDiscountPercent']))
      .map((l) => String(l.parent)),
  ]);
  /** By line, what a unit posted at: after its discount, with VAT in the cost. */
  const own = new Map<string, Money>();
  if (postsOther.size) {
    const made = await read(PurchaseReceipt, 'name', receipts, [
      ...['name', 'backReference'],
    ]);
    for (const { name, backReference } of made)
      if (postsOther.has(String(backReference ?? '')))
        for (const l of came.get(String(name)) ?? [])
          l.from = String(backReference);
    // Only bills that goods were received from: the others lower them.
    for (const name of postsOther) {
      if (!made.some((r) => r.backReference === name)) continue;
      const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
      for (const l of await receiptLineAmounts(bill))
        if (l.quantity)
          own.set(l.row, l.posted.abs().div(Math.abs(l.quantity)));
    }
  }
  const billed = by(billLines, (l) => {
    const head = heads.get(String(l.parent));
    const net = own.get(String(l.name));
    const line: BilledLine = {
      ...billedLine(fyo, l, Number(head?.exchangeRate ?? 1) || 1),
      ...(net ? { own: { rate: net, near: half } } : {}),
      ...(l.account === account ? {} : { isElsewhere: true }),
    };
    const part = vat.get(String(l.tax ?? ''));
    return part && head?.vatPostedTo === 'Cost'
      ? { ...line, withVat: { rate: line.rate.mul(1 + part), near: half } }
      : line;
  });
  const of = <T>(lines: Map<string, T[]>, names: string[]) =>
    names.flatMap((name) => lines.get(name) ?? []);
  // One on the freight alone took nothing off the goods.
  const discounted = new Set(
    billLines
      .filter(
        (l) =>
          l.account === account &&
          hasAny(l, ['itemDiscountAmount', 'itemDiscountPercent'])
      )
      .map((l) => String(l.parent))
  );
  return {
    fyo,
    came,
    billed,
    isOnlyVatInCost: (names) =>
      names.some((name) => heads.get(name)?.vatPostedTo === 'Cost') &&
      names.every((name) => {
        const head = heads.get(name);
        return (
          !!head &&
          !hasAny(head, ['discountAmount', 'discountPercent']) &&
          !discounted.has(name)
        );
      }),
    hasDiscount: (names) => {
      const all = names.map((name) => heads.get(name));
      return (
        all.every(Boolean) &&
        names.some(
          (name, i) =>
            hasAny(all[i]!, ['discountAmount', 'discountPercent']) ||
            discounted.has(name)
        )
      );
    },
    hasVatInCost: (names) =>
      names.some((name) => heads.get(name)?.vatPostedTo === 'Cost'),
    goodsOf: (its) => {
      const all = of(came, its.receipts);
      const left = afterReturns(all, of(came, its.returns));
      return {
        all,
        came: left,
        ...afterNotes(left, of(billed, its.invoices), of(billed, its.notes)),
      };
    },
  };
}

const cameLine = (fyo: Fyo, l: Row): CameLine => ({
  item: String(l.item),
  rate: fyo.pesa(String(l.rate ?? 0)),
  quantity: Math.abs(Number(l.quantity ?? 0)),
  place: `${String(l.location ?? '')}\u0000${String(l.batch ?? '')}`,
});

/** `near`: half of the smallest amount, and what a number can be off. */
export const billedLine = (
  fyo: Fyo,
  l: Row,
  exchangeRate: number
): BilledLine => ({
  item: String(l.item),
  invoice: String(l.parent),
  rate: inBooks(fyo.pesa(String(l.rate ?? 0)), exchangeRate),
  quantity: Math.abs(Number(l.quantity ?? 0)),
  ...(exchangeRate === 1 ? {} : { near: 0.5 * 10 ** -decimalsOf(fyo) + 1e-6 }),
});

/** Units billed at another price than they came at, by item. */
function differences(
  { fyo, goodsOf, isOnlyVatInCost, hasDiscount, hasVatInCost }: Lines,
  its: DocumentsOf & {
    /** Those of `receipts` dated by the date: the rest is still to come. */
    inBy: string[];
    open: Money;
    orders: OfOrders | null;
    /** Issue 434: its bill only may belong. */
    isTyped: boolean;
    /** Of its bills: these need a debit note. */
    waiting: Waiting[];
  }
): Pick<
  ReceiptNotBilled,
  'priceDifferences' | 'byPrice' | 'vatLeft' | 'discountLeft'
> {
  const none = { byPrice: null, vatLeft: null, discountLeft: null };
  if (!its.invoices.length) return { priceDifferences: [], ...none };
  const { all: received, came: left, ...after } = goodsOf(its);
  // All went back: against what came, as a bill for it has a price too.
  const goods = received.filter((l) => !left.some((x) => x.item === l.item));
  /** Without the items that debit notes put right. */
  const wrong = (all: ReceiptPriceDifference[], notes: NoteLine[]) =>
    all.filter((x) => {
      const sum = all
        .filter((y) => y.item === x.item)
        .reduce((a, y) => a.add(y.difference), fyo.pesa(0));
      const noted = notes
        .filter((n) => n.item === x.item)
        .reduce((a, n) => a.add(n.rate.mul(n.quantity)), fyo.pesa(0));
      return noted.isZero() || !sum.eq(noted);
    });
  const priceDifferences = wrong(
    priceDifferencesOf(
      [...left, ...goods],
      withoutWaiting(after.billed, its.waiting).billed
    ),
    after.forPrice
  );
  // What is left is by the date: goods of a later day are still to come.
  const inBy = goodsOf({ ...its, receipts: its.inBy });
  const apart = withoutWaiting(inBy.billed, its.waiting);
  const { notBilled, ...now } = comparePrices(inBy.came, apart.billed, true);
  // Freight and other services on the bill aren't on the account.
  const notCome = now.notCome.filter((l) => !l.isElsewhere);
  // All of it or nothing: what one item leaves can't be told from the rest.
  const { orders, receipts } = its;
  if (
    orders &&
    now.differences.some((x) =>
      isUnsure(x.item, inBy.came, notBilled, receipts, orders)
    )
  )
    return { priceDifferences, ...none };
  const decimals = decimalsOf(fyo);
  const other = wrong(now.differences, inBy.forPrice).filter(
    (x) => !isRounding(x, decimals)
  );
  const worth = (
    lines: Pick<BilledLine, 'rate' | 'quantity' | 'withVat' | 'own'>[]
  ) =>
    lines.reduce(
      (a, l) => a.add(((l.own ?? l.withVat)?.rate ?? l.rate).mul(l.quantity)),
      fyo.pesa(0)
    );
  const amount = its.open
    .sub(worth(notBilled))
    .add(worth([...notCome, ...apart.waits]));
  const all = [...its.invoices, ...its.notes];
  if (other.length)
    return {
      ...{ priceDifferences, vatLeft: null, discountLeft: null },
      byPrice: {
        ...{ amount, differences: other },
        ...(hasDiscount(all) ? { isDiscounted: true } : {}),
      },
    };
  // A line's VAT is rounded, so each can be off by the smallest amount.
  // In another currency, each unit by half of it (issue 434).
  const least =
    (inBy.billed.length + 1) * 10 ** -decimals +
    inBy.billed.reduce((a, l) => a + (l.near ?? 0) * l.quantity, 0);
  const isApart = !!orders || its.isTyped;
  const isLeft =
    isApart &&
    !now.differences.length &&
    isOnlyVatInCost(all) &&
    amount.float < -least;
  const isDiscount =
    isApart &&
    !now.differences.length &&
    !notBilled.length &&
    !notCome.length &&
    !apart.waits.length &&
    hasDiscount(all) &&
    Math.abs(amount.float) > least;
  return {
    ...{ priceDifferences, byPrice: null, vatLeft: isLeft ? amount : null },
    discountLeft: isDiscount ? { amount, hasVat: hasVatInCost(all) } : null,
  };
}
