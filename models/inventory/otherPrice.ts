/**
 * Pacioli (issue 460): a bill has goods at another price than their goods
 * receipt, so the difference stays on goods received, not yet invoiced, and the
 * stock or the cost of goods sold is wrong by as much.
 *
 * - `billAtOtherPrice`: on the bill's draft, as if it were posted.
 * - `leftAtOtherPrice`: at Month end, what posted bills left and nothing has put
 *   right.
 *
 * Both go by the report's own rule (receivedNotBilled.ts, billedPrices.ts), so
 * all three say the same. Read-only.
 *
 * A bill that has an order but no goods receipt is compared only when it is
 * sure which goods it is for (isUnsure). Otherwise neither says anything: a
 * bill for goods on their way at a new price is right.
 *
 * What puts it right, beside what the report sees (`correctedBy`, a debit note
 * for the price):
 * - an entry on the account that names the goods receipt or its bill takes its
 *   amount off that one;
 * - entries that name none do only if together they are exactly what all named
 *   ones leave;
 * - where two items of one goods receipt come to 0, an entry that names it on
 *   whatever account, as none on this one can show it.
 * Never without an entry: two goods receipts that even out are both wrong.
 * - stock movements on the account, for the part of the goods still here
 *   (movedOnAccount.ts). Where it can't be told what they put right, it stays
 *   named, without an amount.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  BilledLine,
  comparePrices,
  isRounding,
  isToTens,
  isUnsure,
  PriceDifference,
} from './billedPrices';
import { besideMoves, Moved, Named } from './movedOnAccount';
import {
  billedLine,
  isNamedIn,
  linesFor,
  ReceiptNotBilled,
  receivedNotBilled,
  readOrders,
  textsOf,
  ordersOf,
  together,
} from './receivedNotBilled';
import { storedCalendarDate } from 'utils/dates';
import { decimalsOf } from './valuation';

type Row = Record<string, unknown>;
const { PurchaseInvoice, PurchaseInvoiceItem } = ModelNameEnum;
const { PurchaseReceipt, JournalEntry } = ModelNameEnum;
const text = (v: unknown) => String(v ?? '');
const OF_DOCS = [
  ...['name', 'date', 'party', 'backReference', 'returnAgainst', 'order'],
  ...['submitted', 'cancelled'],
];

export interface BillAtOtherPrice {
  account: string;
  /** What would stay: above 0 on its credit side. */
  amount: Money;
  differences: (PriceDifference & { receipts: string[] })[];
  /**
   * Issue 434: the bill's currency, where it isn't the company's. The goods
   * receipt has no price in it, so nobody can tell a later rate from another
   * price, however far apart they are.
   */
  currency?: string;
}

/**
 * Of a bill that is a draft. `before`: goods receipts and bills that a batch
 * posts before it. A bill in another currency is compared at its own rate, as at
 * Month end (issue 434). Its goods receipt at the same price, rounded to tens,
 * isn't named here.
 */
export async function billAtOtherPrice(
  draft: Doc,
  before: string[] = []
): Promise<BillAtOtherPrice | null> {
  const { fyo } = draft;
  const account = text(
    fyo.singles.InventorySettings?.stockReceivedButNotBilled
  );
  if (
    !account ||
    draft.schemaName !== PurchaseInvoice ||
    draft.submitted ||
    draft.cancelled ||
    draft.returnAgainst ||
    !(draft.backReference || draft.order)
  )
    return null;
  const exchangeRate = Number(draft.exchangeRate ?? 1) || 1;
  const ofBooks = fyo.singles.SystemSettings?.currency;
  const currency = text(draft.currency ?? ofBooks);
  const isForeign = currency !== text(ofBooks);
  const read = async (schemaName: string) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: OF_DOCS,
        filters: { party: text(draft.party), cancelled: false },
      })) as Row[]
    ).filter(
      (r) =>
        r.name !== draft.name &&
        !Number(r.cancelled) &&
        (Number(r.submitted) || before.includes(text(r.name)))
    );
  const [receipts, bills] = [
    await read(PurchaseReceipt),
    await read(PurchaseInvoice),
  ];
  const own: Row = {
    name: draft.name,
    backReference: draft.backReference,
    order: draft.order,
  };
  const isReturn = (r: Row) => !!r.returnAgainst;
  const originals = receipts
    .filter((r) => !isReturn(r))
    .sort(
      (a, b) =>
        text(a.date).localeCompare(text(b.date)) ||
        text(a.name).localeCompare(text(b.name))
    );
  const { firstOf, invoiceOwner, onlyOrder, unsure } = await together(
    fyo,
    originals,
    [...bills.filter((b) => !isReturn(b)), own],
    {
      notes: bills.filter(isReturn),
      backs: receipts.filter(isReturn),
      asOf: '9999-12-31',
    }
  );
  const first = invoiceOwner.get(text(draft.name));
  if (!first) return null;
  const names = (all: Row[], of: (r: Row) => string | undefined) =>
    all.filter((r) => of(r) === first).map((r) => text(r.name));
  const its = {
    receipts: names(originals, (r) => firstOf.get(text(r.name))),
    returns: names(receipts.filter(isReturn), (r) =>
      firstOf.get(text(r.returnAgainst))
    ),
    invoices: names(
      bills.filter((b) => !isReturn(b)),
      (r) => invoiceOwner.get(text(r.name))
    ),
    notes: names(bills.filter(isReturn), (r) =>
      invoiceOwner.get(text(r.returnAgainst))
    ),
  };
  const lines = await linesFor(fyo, [its]);
  const { came, billed } = lines.goodsOf(its);
  const mine: BilledLine[] = ((draft.items ?? []) as Doc[]).map((l) =>
    billedLine(
      fyo,
      {
        parent: draft.name,
        item: l.item,
        rate: (l.rate as Money).store,
        quantity: l.quantity,
      },
      exchangeRate
    )
  );
  const orders = ordersOf(
    [...its.invoices, String(draft.name)],
    onlyOrder,
    await readOrders(fyo, onlyOrder.values(), before),
    unsure
  );
  const compared = comparePrices(came, [...billed, ...mine], true);
  const differences = compared.differences
    .filter(
      (x) =>
        x.invoice === draft.name &&
        !isRounding(x, decimalsOf(fyo)) &&
        !(isForeign && isToTens(x, decimalsOf(fyo))) &&
        !(
          orders &&
          isUnsure(x.item, came, compared.notBilled, its.receipts, orders)
        )
    )
    .map((x) => ({
      ...x,
      receipts: its.receipts.filter((name) =>
        lines.came.get(name)?.some((l) => l.item === x.item)
      ),
    }));
  if (!differences.length) return null;
  return {
    account,
    amount: differences.reduce((a, x) => a.sub(x.difference), fyo.pesa(0)),
    differences,
    ...(isForeign ? { currency } : {}),
  };
}

export interface LeftAtOtherPrice {
  receipt: ReceiptNotBilled;
  /** What is left: above 0 on the account's credit side. */
  amount: Money;
  /** Entries that name it and don't put it right. */
  entries: string[];
  /** Stock movements that took a part off. */
  moves: string[];
  /**
   * Debit notes of a later day, where it is on the other list by now as another
   * bill came since: how much of it they put right can't be told.
   */
  notes: string[];
  /** Any of them may have put it right: `amount` can't be told. */
  isUnsure: boolean;
}

export interface AllLeftAtOtherPrice {
  account: string;
  receipts: LeftAtOtherPrice[];
  /** What entries that name none of them took off, if anything. */
  unnamed: Money | null;
}

type Read = typeof receivedNotBilled;
type Kind = 'price' | 'vat' | 'discount';
/** Issue 434: `typed`, of any kind, where its bill only may belong. */
const isOn = (x: ReceiptNotBilled, list: Kind | 'typed') =>
  x.isTyped ? list === 'typed' && !!leftBy(x) : leftBy(x)?.kind === list;
/** What it left, and by how many lines, as each is rounded. */
export const leftBy = (
  x: ReceiptNotBilled
): { kind: Kind; amount: Money; lines: number } | null =>
  x.byPrice
    ? {
        kind: 'price',
        amount: x.byPrice.amount,
        lines: x.byPrice.differences.length,
      }
    : x.vatLeft
    ? { kind: 'vat', amount: x.vatLeft, lines: 1 }
    : // Issue 221's list has the discount of an older bill.
    x.discountLeft && !x.discountsNotCleared.length
    ? { kind: 'discount', amount: x.discountLeft.amount, lines: 1 }
    : null;

/** On `toDate`, the oldest first; not what has been put right since. */
export const leftAtOtherPrice = (fyo: Fyo, toDate: string, read?: Read) =>
  leftOver(fyo, toDate, 'price', read);

/** Issue 474: the same for VAT that bills made from an order left. */
export const vatLeftByOrders = (fyo: Fyo, toDate: string, read?: Read) =>
  leftOver(fyo, toDate, 'vat', read);

/** The same for a discount, with the VAT where that is part of the cost. */
export const discountLeftByOrders = (fyo: Fyo, toDate: string, read?: Read) =>
  leftOver(fyo, toDate, 'discount', read);

/**
 * Issue 434: the same for bills typed by themselves that may belong to goods
 * without a bill, by any of the three. `read` has them paired.
 */
export const leftByTyped = (
  fyo: Fyo,
  toDate: string,
  read: Read = (of, day) => receivedNotBilled(of, day, true)
) => leftOver(fyo, toDate, 'typed', read);

/**
 * One of the lists. Entries and stock movements are read over all, as one can
 * be for a bill on any.
 */
async function leftOver(
  fyo: Fyo,
  toDate: string,
  kind: Kind | 'typed',
  /** Month end shares its reading of the account. */
  read: Read = receivedNotBilled
): Promise<AllLeftAtOtherPrice | null> {
  const then = await read(fyo, toDate);
  if (!then.account || !then.receipts.some((x) => isOn(x, kind))) return null;
  // An entry of a later day puts it right all the same: not entered twice.
  // From that day's start: the next day's can be stored as this one's, in UTC.
  const [later] = await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    filters: { account: then.account, date: ['>', toDate] },
    limit: 1,
  });
  const now = later ? await read(fyo, '9999-12-31') : then;
  const { named, unnamed } = await stillNamed(fyo, then, now);
  const isOwn = (x: LeftAtOtherPrice) => isOn(x.receipt, kind);
  if (!named.some(isOwn)) return null;
  const { open, off } = await afterMoves(fyo, now, named);
  const its = open.filter(isOwn);
  if (!its.length) return null;
  if (!unnamed.isZero()) {
    const [own, other] = [its, open.filter((x) => !isOwn(x))].map((all) =>
      all.some((x) => x.isUnsure)
        ? null
        : all.reduce((a, x) => a + x.amount.float, 0)
    );
    const isIt = (x: number) => Math.abs(x + unnamed.float) <= off;
    // As much as each of the lists leaves: it can't be told which it is for.
    if (
      own !== null &&
      other !== null &&
      (isIt(own) ? !isIt(other) : own && other && isIt(own + other))
    )
      return null;
  }
  return {
    account: then.account,
    receipts: its,
    unnamed: unnamed.isZero() ? null : unnamed,
  };
}

/** Those of `then` that no journal entry has put right. */
async function stillNamed(
  fyo: Fyo,
  then: Awaited<ReturnType<Read>>,
  now: Awaited<ReturnType<Read>>
): Promise<{ named: LeftAtOtherPrice[]; unnamed: Money }> {
  const zero = fyo.pesa(0);
  const left: (LeftAtOtherPrice & { today: Money })[] = [];
  for (const x of then.receipts.filter(leftBy)) {
    const its = now.receipts.filter(
      (y) => leftBy(y) && y.receipts.some((name) => x.receipts.includes(name))
    );
    if (!its.length) continue;
    const today = its.reduce((a, y) => a.add(leftBy(y)!.amount), zero);
    const since = await sinceThen(fyo, then.asOf, x, its);
    if (since.isCredited) continue;
    left.push({
      ...{ receipt: x, entries: [], moves: [], notes: since.notes, today },
      amount: since.isLessBy ? today : leftBy(x)!.amount,
      isUnsure: !!since.notes.length,
    });
  }
  const entries = now.unattributed.filter(
    (u) => u.referenceType === (JournalEntry as string)
  );
  const docs = await textsOf(
    fyo,
    entries.map((e) => e.referenceName)
  );
  let unnamed = zero;
  for (const e of entries) {
    const doc = docs.get(e.referenceName);
    if (!doc || doc.entryType === 'Opening Entry') continue;
    const named = now.receipts.filter((x) => isNamedIn(x, doc));
    const its = left.filter((x) => isNamedIn(x.receipt, doc));
    if (!named.length && !its.length) unnamed = unnamed.add(e.amount);
    const isAll = (of: 'amount' | 'today') =>
      its.reduce((a, x) => a.add(x[of]), e.amount).isZero();
    if (its.length === 1) {
      its[0].amount = its[0].amount.add(e.amount);
      its[0].today = its[0].today.add(e.amount);
      its[0].entries.push(e.referenceName);
    } else if (its.length && (isAll('amount') || isAll('today')))
      for (const x of its) {
        x.amount = zero;
        x.entries.push(e.referenceName);
      }
  }
  // Two items that come to 0: any entry that names it.
  const evened = left.filter((x) => x.amount.isZero() && !x.entries.length);
  const said = evened.length
    ? await textsOf(
        fyo,
        (
          (await fyo.db.getAllRaw(JournalEntry, {
            fields: ['name'],
            filters: { submitted: true, cancelled: false },
          })) as Row[]
        ).map((r) => text(r.name))
      )
    : null;
  const smallest = 10 ** -decimalsOf(fyo);
  const named = left.filter(
    (x) =>
      !(
        x.entries.length &&
        // For what it was then, or with a later bill's.
        Math.min(...[x.amount, x.today].map((a) => Math.abs(a.float))) <=
          leftBy(x.receipt)!.lines * smallest + 1e-6
      ) &&
      !(
        evened.includes(x) &&
        [...said!.values()].some((doc) => isNamedIn(x.receipt, doc))
      )
  );
  return { named, unnamed };
}

/**
 * A goods receipt is on one list, by all of its bills: a later one at another
 * price, or a debit note for the price alone, moves it to the other. What it
 * left before isn't put right by that. `isLessBy`: debit notes alone did, so what
 * is left today is the rest of it. `isCredited`: they took its bills back whole.
 */
async function sinceThen(
  fyo: Fyo,
  toDate: string,
  x: ReceiptNotBilled,
  its: ReceiptNotBilled[]
): Promise<{ notes: string[]; isLessBy: boolean; isCredited: boolean }> {
  const none = { notes: [], isLessBy: false, isCredited: false };
  if (its.some((y) => leftBy(y)!.kind === leftBy(x)!.kind)) return none;
  const isNew = its.some((y) =>
    y.invoices.some((name) => !x.invoices.includes(name))
  );
  if (!isNew) return { ...none, isLessBy: true };
  const all = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['name', 'date'],
    filters: {
      ...{ returnAgainst: ['in', x.invoices] },
      ...{ submitted: true, cancelled: false },
    },
  })) as Row[];
  const notes = all
    .filter((n) => (storedCalendarDate(n.date as string) ?? '') > toDate)
    .map((n) => text(n.name));
  if (!notes.length) return none;
  const units = async (parents: string[]) => {
    const out = new Map<string, number>();
    for (const l of (await fyo.db.getAllRaw(PurchaseInvoiceItem, {
      fields: ['item', 'quantity'],
      filters: { parent: ['in', parents] },
    })) as Row[])
      out.set(
        text(l.item),
        (out.get(text(l.item)) ?? 0) + Math.abs(Number(l.quantity ?? 0))
      );
    return out;
  };
  const back = await units(all.map((n) => text(n.name)));
  const isCredited = [...(await units(x.invoices))].every(
    ([item, n]) => (back.get(item) ?? 0) >= n - LEAST
  );
  return { ...none, notes, isCredited };
}

/**
 * What stock movements on the account leave of these. `off`: what the amounts
 * can be off.
 */
async function afterMoves(
  fyo: Fyo,
  now: Awaited<ReturnType<Read>>,
  named: LeftAtOtherPrice[]
): Promise<{ open: LeftAtOtherPrice[]; off: number }> {
  const smallest = 10 ** -decimalsOf(fyo);
  const moves = await movesOn(fyo, now, smallest);
  if (!moves.length) return { open: named, off: LEAST };
  const isIts = (y: ReceiptNotBilled) =>
    named.some((x) => x.receipt.receipts.some((r) => y.receipts.includes(r)));
  const others = now.receipts.filter((y) => !isIts(y) && !y.open.isZero());
  const itemsOf = async (its: ReceiptNotBilled[]) => {
    const out = new Set<string>();
    for (const y of its)
      for (const l of (await fyo.db.getAllRaw(
        ModelNameEnum.PurchaseReceiptItem,
        { fields: ['item'], filters: { parent: ['in', y.receipts] } }
      )) as Row[])
        out.add(text(l.item));
    return out;
  };
  const itemsOfOthers = await itemsOf(others);
  const them: Named[] = [];
  for (const x of named) {
    const byItem = new Map<string, number>();
    for (const d of x.receipt.byPrice?.differences ?? [])
      byItem.set(d.item, (byItem.get(d.item) ?? 0) - d.difference.float);
    // VAT alone: which item has how much isn't known.
    if (!x.receipt.byPrice)
      for (const item of await itemsOf([x.receipt])) byItem.set(item, 0);
    them.push({
      ...{ date: x.receipt.date, amount: x.amount.float, byItem },
      hasEntry: !!x.entries.length,
    });
  }
  const verdicts = besideMoves(them, moves, itemsOfOthers, smallest);
  const open = named.flatMap((x, i) => {
    const v = verdicts[i];
    if (v.is === 'right') return [];
    if (v.is === 'unsure') return [{ ...x, moves: v.moves, isUnsure: true }];
    return v.moves.length
      ? [{ ...x, amount: fyo.pesa(v.amount), moves: v.moves }]
      : [x];
  });
  const used = moves.filter((m) => open.some((x) => x.moves.includes(m.name)));
  const off = used.reduce((a, m) => a + m.off, 0) + LEAST;
  return { open, off };
}

const LEAST = 1e-6;

/** The stock movements on the account that nothing else has. */
async function movesOn(
  fyo: Fyo,
  now: Awaited<ReturnType<typeof receivedNotBilled>>,
  smallest: number
): Promise<Moved[]> {
  const { StockMovement, StockLedgerEntry } = ModelNameEnum;
  const its = now.unattributed.filter(
    (u) => u.referenceType === (StockMovement as string)
  );
  const names = its.map((u) => u.referenceName);
  const read = async (schemaName: string, of: string, fields: string[]) => {
    const out = new Map<string, Row[]>();
    for (let i = 0; i < names.length; i += 500)
      for (const r of (await fyo.db.getAllRaw(schemaName, {
        fields: [of, ...fields],
        filters: { [of]: ['in', names.slice(i, i + 500)] },
      })) as Row[])
        out.set(text(r[of]), [...(out.get(text(r[of])) ?? []), r]);
    return out;
  };
  if (!names.length) return [];
  const heads = await read(StockMovement, 'name', ['date']);
  const lines = await read('StockMovementItem', 'parent', ['item', 'quantity']);
  const values = await read(StockLedgerEntry, 'referenceName', [
    ...['referenceType', 'item', 'value', 'quantity'],
  ]);
  return its.map(({ referenceName: name, amount }) => {
    const byItem = new Map<string, number>();
    const units = new Map<string, number>();
    const add = (to: Map<string, number>, e: Row, field: string) =>
      to.set(text(e.item), (to.get(text(e.item)) ?? 0) + Number(e[field] ?? 0));
    for (const e of values.get(name) ?? []) {
      if (e.referenceType !== (StockMovement as string)) continue;
      add(byItem, e, 'value');
      add(units, e, 'quantity');
    }
    const all = lines.get(name) ?? [];
    const total = [...byItem.values()].reduce((a, x) => a + x, 0);
    return {
      name,
      date: storedCalendarDate(heads.get(name)?.[0]?.date as string) ?? '',
      items: [...new Set(all.map((l) => text(l.item)))],
      // Another line of it can be on another account.
      byItem: Math.abs(total - amount.float) <= smallest / 2 ? byItem : null,
      units,
      amount: amount.float,
      off: amount.isPositive()
        ? all.reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0) *
          (smallest / 2)
        : 0,
    };
  });
}
