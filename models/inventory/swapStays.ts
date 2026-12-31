/**
 * Issue 440: a goods return, a debit note or a bill that has an item at
 * several prices can put the difference on the accounts of goods that were
 * gone then (noteSwaps.ts), with either valuation method. If their sale or
 * stock issue is cancelled later, it stays there. Of an account whose every
 * use is cancelled, that is all of it; else a part is right, and nobody can
 * tell which. Other uses that stand can be off too,
 * by an unknown amount: they, or the return, took other goods or another
 * average than they would have. Read-only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import { inParts } from './offAfterCancel';
import { SHORT } from './quantities';
import { postedTimes } from './receiptBilling';
import type { DocumentRef } from './standsFirst';
import { MovementTypeEnum, ValuationMethod } from './types';
import {
  pendingEntries,
  sourceOf,
  valuationMethodOf,
  valuedEntries,
} from './valuation';
import type { SwapMark, ValuedEntry } from './valuation';

const { Shipment, StockMovement, StockLedgerEntry } = ModelNameEnum;
const { MaterialIssue, Manufacture, MaterialTransfer } = MovementTypeEnum;
type Row = Record<string, string | number | null>;

/** Of one item, on one account: what makes its cost too high, and too low. */
export interface SwapStays {
  item: string;
  account: string;
  documents: string[];
  /** The same, with their type. */
  sources: DocumentRef[];
  high: Money;
  low: Money;
  /** Goods of a sale are among them. */
  isSale: boolean;
  /** Another use on it stands: no amount is certain. */
  isUnknown: boolean;
}

export interface SwapsFound {
  stays: SwapStays[];
  /** Items of which another sale or use can be off, with the documents. */
  others: { item: string; documents: string[]; isSale: boolean }[];
}

/** One item on a sale, or on a movement that used it or made others of it. */
interface Use {
  name: string;
  isSale: boolean;
  item: string;
  batch: string;
  location: string;
  /** Null for goods made into others: their part can be on any account. */
  account: string | null;
  posted: number;
  /** When it was cancelled; Infinity if that is asked; null if it stands. */
  back: number | null;
}

/** More than what rounding leaves: 1 dong, or 1 cent. */
export function isSeenIn(fyo: Fyo): (value: Money) => boolean {
  const currency = String(fyo.singles.SystemSettings?.currency ?? '');
  const unit = 10 ** -(getCurrencyMinorUnit(currency)?.decimals ?? 2);
  return (value) => value.abs().gt(unit);
}

const hasSwap = (lots: unknown) =>
  typeof lots === 'string'
    ? lots.includes('"swap"')
    : Array.isArray(lots) && lots.some((l) => (l as { swap?: unknown }).swap);

/** One of a batch's drafts is after all that is posted. */
export const postedAt = (e: { created: string }) =>
  e.created ? Date.parse(e.created) : Infinity;

/** All sales and uses of `items`, posted or cancelled. */
async function usesOf(
  fyo: Fyo,
  items: string[],
  asked?: DocumentRef,
  gone?: Set<string>
) {
  const heads: Row[] = [];
  const lines: Row[] = [];
  for (const type of [Shipment, StockMovement]) {
    const isSale = type === Shipment;
    heads.push(
      ...(
        (await fyo.db.getAllRaw(type, {
          fields: [
            ...['name', 'cancelled', 'created', 'modified'],
            isSale ? 'returnAgainst' : 'movementType',
          ],
          filters: { submitted: true },
        })) as Row[]
      )
        .filter((h) => !gone?.has(sourceOf(type, String(h.name))))
        .filter((h) =>
          isSale
            ? !h.returnAgainst
            : h.movementType === MaterialIssue || h.movementType === Manufacture
        )
        .map((h) => ({ ...h, type }))
    );
    const from = isSale ? 'location' : 'fromLocation';
    lines.push(
      ...(
        (await fyo.db.getAllRaw(`${type}Item`, {
          fields: [
            ...['parent', 'item', 'batch', from],
            ...(isSale ? [] : ['account']),
          ],
          filters: { item: ['in', items] },
        })) as Row[]
      ).flatMap((l) => (l[from] ? [{ ...l, type, location: l[from] }] : []))
    );
  }
  const byName = new Map(heads.map((h) => [keyOf(h.type, h.name), h]));
  const its = lines.filter((l) => byName.has(keyOf(l.type, l.parent)));
  const names = [...new Set(its.map((l) => String(l.parent)))];
  const times = new Map(
    await inParts(names, async (some) => [...(await postedTimes(fyo, some))])
  );
  const byDefault = await defaultAccounts(fyo, its);
  return its.map((l): Use => {
    const name = String(l.parent);
    const key = keyOf(l.type, name);
    const h = byName.get(key)!;
    const time = times.get(name);
    const cancelled = time?.cancelled ?? String(h.modified);
    const account = l.account ? String(l.account) : byDefault(l.type, name);
    return {
      ...{ name, item: String(l.item), batch: String(l.batch ?? '') },
      isSale: l.type === Shipment,
      location: String(l.location),
      account: h.movementType === Manufacture ? null : account,
      posted: Date.parse(time?.at || String(h.created)),
      back: Number(h.cancelled)
        ? Date.parse(cancelled)
        : name === asked?.name && l.type === asked.schemaName
        ? Infinity
        : null,
    };
  });
}

/** Names are unique among documents of one type only. */
const keyOf = (type: unknown, name: unknown) =>
  `${String(type)}\n${String(name)}`;

/**
 * The account of lines without their own. They posted to the setting's of
 * their day: the first that is neither the stock's nor another line's.
 */
async function defaultAccounts(fyo: Fyo, lines: Row[]) {
  const { costOfGoodsSold, stockInHand, stockIssueAdjustment } =
    fyo.singles.InventorySettings ?? {};
  const out = new Map<string, string>();
  for (const type of [Shipment, StockMovement]) {
    const names = [
      ...new Set(
        lines
          .filter((l) => l.type === type && !l.account)
          .map((l) => String(l.parent))
      ),
    ];
    // All lines of the movement count, also those of other items.
    const own = new Set<string>();
    if (type === StockMovement)
      for (const l of await inParts(
        names,
        async (some) =>
          (await fyo.db.getAllRaw(`${type}Item`, {
            fields: ['parent', 'account'],
            filters: { parent: ['in', some] },
          })) as Row[]
      ))
        own.add(keyOf(l.parent, l.account));
    const posted = await inParts(
      names,
      async (some) =>
        (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['referenceName', 'account'],
          filters: { referenceType: type, referenceName: ['in', some] },
        })) as Row[]
    );
    for (const { referenceName, account } of posted) {
      const key = keyOf(type, referenceName);
      if (account === stockInHand || own.has(keyOf(referenceName, account)))
        continue;
      if (!out.has(key)) out.set(key, String(account));
    }
  }
  return (type: unknown, name: string) =>
    out.get(keyOf(type, name)) ??
    String(type === Shipment ? costOfGoodsSold : stockIssueAdjustment);
}

/**
 * Where a document put the parts of the sales that it names: on the cost of goods sold of the
 * setting then, not of the sale's day. That is the last account in its entry
 * (asPosted in noteSwaps.ts), and not there if they come to nothing.
 */
function soldOn(fyo: Fyo, { gone = [], sold = [] }: SwapMark) {
  const all = sold.reduce((n, s) => n.add(s.amount), fyo.pesa(0));
  const last = gone[gone.length - 1];
  const account =
    last && fyo.pesa(last.amount).eq(all) ? last.account : undefined;
  const sales = new Set(sold.map((s) => s.shipment));
  return (sale: string) => (sales.has(sale) ? account : undefined);
}

/**
 * Whether the document of row `k` has another row here after it, as when a
 * transfer takes the last goods: they aren't gone between the two.
 */
export function isMidway(
  its: ValuedEntry[],
  k: number,
  isHere: (place: string) => boolean
): boolean {
  const { referenceType, referenceName } = its[k];
  for (let i = k + 1; i < its.length; i += 1) {
    const e = its[i];
    if (e.referenceName !== referenceName || e.referenceType !== referenceType)
      return false;
    if (isHere(e.location)) return true;
  }
  return false;
}

/**
 * Whether goods that were back at `back` can still be there: until no goods
 * and no value of theirs are left, or if a customer brought some back since.
 * Each place is walked once, for all of them.
 */
export function stillLeft(
  fyo: Fyo,
  /** Of the item, in order. */
  its: ValuedEntry[],
  isMoved: boolean,
  isSeen: (value: Money) => boolean
): (goods: { location: string; back: number }) => boolean {
  /** After which rows nothing is left at `location`. */
  const emptyAt = (location: string) => {
    const isHere = (place: string) => isMoved || place === location;
    const held = new Map<string, ValuedEntry>();
    const out: number[] = [];
    for (const [k, e] of its.entries()) {
      if (!isHere(e.location)) continue;
      held.set(`${e.location}\n${e.batch}`, e);
      if (isMidway(its, k, isHere)) continue;
      const here = [...held.values()];
      if (here.reduce((n, h) => n + h.balanceQuantity, 0) >= SHORT) continue;
      const value = here.reduce((n, h) => n.add(h.balanceValue), fyo.pesa(0));
      if (!isSeen(value)) out.push(k);
    }
    return out;
  };
  const empty = new Map<string, number[]>();
  const broughtBack = its.reduce(
    (last, e, k) => (e.referenceType === Shipment && e.quantity > 0 ? k : last),
    -1
  );
  return ({ location, back }) => {
    const place = isMoved ? '' : location;
    if (!empty.has(place)) empty.set(place, emptyAt(place));
    const after = empty.get(place)!.filter((k) => postedAt(its[k]) > back);
    return !after.length || broughtBack > after[after.length - 1];
  };
}

/** The movements that brought goods to another place. */
export const transfersOf = async (fyo: Fyo): Promise<Set<string>> =>
  new Set(
    (
      (await fyo.db.getAllRaw(StockMovement, {
        fields: ['name'],
        filters: { movementType: MaterialTransfer, cancelled: false },
      })) as { name: string }[]
    ).map((m) => m.name)
  );

/**
 * `asked`: as if that sale or movement were cancelled now, and `gone`
 * (`sourceOf`) before it. Without it, those that are cancelled, until neither
 * goods nor a value of them are left.
 */
export async function swapsThatStay(
  fyo: Fyo,
  {
    asked,
    gone,
    orShared,
    toDate = '9999',
  }: {
    asked?: DocumentRef;
    gone?: Set<string>;
    /** Also what another use that stands may have put there, for the steps. */
    orShared?: boolean;
    toDate?: string;
  } = {}
): Promise<SwapsFound> {
  const out: SwapsFound = { stays: [], others: [] };
  const isSeen = isSeenIn(fyo);
  const rows = (await fyo.db.getAllRaw(StockLedgerEntry, {
    fields: ['item', 'lots'],
    filters: { quantity: ['in', [0]] },
  })) as { item: string; lots: unknown }[];
  // A batch's earlier drafts count as posted.
  const items = new Set(
    [...rows, ...pendingEntries(fyo)]
      .filter((r) => hasSwap(r.lots))
      .map((r) => r.item)
  );
  if (!items.size) return out;
  const uses = await usesOf(fyo, [...items], asked, gone);
  const isBack = (u: Use) => (asked ? u.back === Infinity : u.back !== null);
  const back = uses.filter(isBack);
  if (!back.length) return out;
  const isFifo = valuationMethodOf(fyo) === ValuationMethod.FIFO;
  const transfers = await transfersOf(fyo);
  const entries = await valuedEntries(fyo, undefined, [
    ...new Set(back.map((u) => u.item)),
  ]);
  for (const item of new Set(back.map((u) => u.item))) {
    const its = entries.filter((e) => e.item === item && e.date <= toDate);
    const isMoved = its.some((e) => transfers.has(e.referenceName));
    const isLeft = stillLeft(fyo, its, isMoved, isSeen);
    const staying = back.filter(
      (u) =>
        u.item === item &&
        (asked || isLeft({ location: u.location, back: u.back! }))
    );
    const standing = uses.filter(
      (u) => u.item === item && !staying.includes(u)
    );
    const found = its.flatMap((e) => {
      const swap = e.quantity ? undefined : e.lots?.[0]?.swap;
      if (!swap?.gone?.length || swap.cents) return [];
      if (gone?.has(sourceOf(e.referenceType, e.referenceName))) return [];
      const { gone: put } = swap;
      const at = postedAt(e);
      const isIts = (u: Use) =>
        u.batch === e.batch && u.posted <= at && (u.back ?? Infinity) > at;
      // Of a sale, by the document; else, or of another sale, by its own.
      const sale = soldOn(fyo, swap);
      const accountOf = (u: Use) =>
        (u.isSale ? sale(u.name) : null) ?? u.account;
      const cancelled = staying.filter(isIts);
      if (!cancelled.length) return [];
      const accounts = new Set(cancelled.flatMap((u) => accountOf(u) ?? []));
      // Goods made into others that were gone too: what no use that stands can
      // have put there.
      if (cancelled.some((u) => u.account === null)) {
        const its = standing.filter((u) => u.back === null && isIts(u));
        for (const { account } of put)
          if (
            orShared ||
            !its.some((u) => (accountOf(u) ?? account) === account)
          )
            accounts.add(account);
      }
      return [{ e, put, cancelled, accountOf, accounts }];
    });
    if (!found.length) continue;
    // Another use that was entered before a cancel, and stands.
    const isOther = (u: Use) =>
      u.back === null &&
      staying.some((x) => x.batch === u.batch && u.posted < x.back!);
    const accounts = new Set(found.flatMap((f) => [...f.accounts]));
    for (const account of accounts) {
      const own = found.filter((f) => f.accounts.has(account));
      let [high, low] = [fyo.pesa(0), fyo.pesa(0)];
      const documents = new Set<string>();
      const sources = new Map<string, DocumentRef>();
      for (const { e, put } of own)
        for (const g of put) {
          if (g.account !== account) continue;
          documents.add(e.referenceName);
          sources.set(sourceOf(e.referenceType, e.referenceName), {
            schemaName: e.referenceType,
            name: e.referenceName,
          });
          const amount = fyo.pesa(g.amount);
          if (amount.isNegative()) low = low.sub(amount);
          else high = high.add(amount);
        }
      // Of another use that stands, a part of it is right, not to be told by
      // units: later uses took another average or, first in, first out, other
      // goods.
      const isShared = standing.some(
        (u) =>
          isOther(u) &&
          ((u.account ?? account) === account ||
            own.some((f) => f.accountOf(u) === account)) &&
          (isFifo ||
            own.some((f) => u.batch === f.e.batch && u.posted <= postedAt(f.e)))
      );
      if (!isShared) {
        const net = high.sub(low);
        high = net.isNegative() ? fyo.pesa(0) : net;
        low = net.isNegative() ? net.neg() : fyo.pesa(0);
      }
      if (!isSeen(high) && !isSeen(low)) continue;
      out.stays.push({
        ...{ item, account, high, low },
        documents: [...documents],
        sources: [...sources.values()],
        isUnknown: isShared,
        isSale: own.some((f) =>
          f.cancelled.some((u) => u.isSale && f.accountOf(u) === account)
        ),
      });
    }
    const named = new Set(
      out.stays.filter((s) => s.item === item).map((s) => s.account)
    );
    if (
      standing.some(
        (u) => isOther(u) && (isFifo || !named.has(u.account ?? ''))
      )
    )
      out.others.push({
        item,
        documents: [...new Set(found.map((f) => f.e.referenceName))],
        isSale: staying.some((u) => u.isSale),
      });
  }
  return out;
}
