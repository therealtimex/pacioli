/**
 * Issue 440: at average cost, a goods return to a supplier can put an amount
 * on an account of the goods that were gone then (averageRest.ts). Were those
 * used, or made into others, and is that stock movement cancelled later, they
 * are back at the cost they went out at, and the amount stays on the account.
 * For a sale restStays.ts says so; this says it for stock movements, with the
 * account that the return itself put it on. How much of it is theirs isn't
 * certain: it gives the most that can be. Read-only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import { inParts } from './offAfterCancel';
import { SHORT } from './quantities';
import { postedTimes } from './receiptBilling';
import type { RestStays } from './restStays';
import { isAverageRest } from './stockOrder';
import { MovementTypeEnum } from './types';
import { pendingEntries, valuedEntries } from './valuation';
import type { ValuedEntry } from './valuation';

const { PurchaseReceipt, Shipment, StockMovement } = ModelNameEnum;
const { MaterialIssue, Manufacture, MaterialTransfer } = MovementTypeEnum;
type Row = Record<string, string | number | null>;

/** Of one item, on one account. */
export interface UsedStays extends RestStays {
  account: string;
  /** A receipt the goods went back on had the item at several prices. */
  severalPrices: boolean;
}

/** Goods that a movement took out, until it was cancelled. */
interface Used {
  movement: string;
  item: string;
  location: string;
  batch: string;
  posted: number;
  /** When it was cancelled; Infinity for one that is asked to be. */
  back: number;
}

/** One of a batch's drafts is after all that is posted. */
const postedAt = (e: { created: string }) =>
  e.created ? Date.parse(e.created) : Infinity;

/** Of `movement`, as if it were cancelled now; else of all cancelled ones. */
async function usedOf(
  fyo: Fyo,
  items: Set<string>,
  movement?: string
): Promise<Used[]> {
  const heads = (
    (await fyo.db.getAllRaw(StockMovement, {
      fields: ['name', 'movementType', 'created', 'modified'],
      filters: {
        submitted: true,
        cancelled: !movement,
        ...(movement ? { name: movement } : {}),
      },
    })) as Row[]
  ).filter(
    (h) => h.movementType === MaterialIssue || h.movementType === Manufacture
  );
  if (!heads.length) return [];
  const lines = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockMovementItem, {
      fields: ['parent', 'item', 'fromLocation', 'batch'],
      filters: { item: ['in', [...items]] },
    })) as Row[]
  ).filter((l) => l.fromLocation);
  const byName = new Map(heads.map((h) => [String(h.name), h]));
  const its = lines.filter((l) => byName.has(String(l.parent)));
  // A movement without ledger entries has only its own times.
  const times = new Map(
    await inParts(
      [...new Set(its.map((l) => String(l.parent)))],
      async (some) => [...(await postedTimes(fyo, some))]
    )
  );
  return its.map((l) => {
    const h = byName.get(String(l.parent))!;
    const time = times.get(String(h.name));
    return {
      movement: String(h.name),
      item: String(l.item),
      location: String(l.fromLocation),
      batch: String(l.batch ?? ''),
      posted: Date.parse(time?.at || String(h.created)),
      back: movement
        ? Infinity
        : Date.parse(time?.cancelled ?? String(h.modified)),
    };
  });
}

/** Returns → whether their receipt has the item at several prices. */
async function pricesOf(fyo: Fyo, returns: string[]) {
  const heads = (await fyo.db.getAllRaw(PurchaseReceipt, {
    fields: ['name', 'returnAgainst'],
    filters: { name: ['in', returns] },
  })) as Row[];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['parent', 'item', 'rate'],
    filters: { parent: ['in', heads.map((h) => String(h.returnAgainst))] },
  })) as Row[];
  return (name: string, item: string) => {
    const of = heads.find((h) => h.name === name)?.returnAgainst;
    const its = rows.filter((r) => r.parent === of && r.item === item);
    return new Set(its.map((r) => Number(r.rate))).size > 1;
  };
}

/**
 * `movement`: as if it were cancelled now. Without it, those cancelled, until
 * no goods and no value are left there. `known`: what the notice for sales
 * says, so that a return's amount is said once.
 */
export async function usesThatStay(
  fyo: Fyo,
  {
    movement,
    toDate = '9999',
    known = [],
  }: { movement?: string; toDate?: string; known?: RestStays[] } = {}
): Promise<UsedStays[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'lots'],
    filters: { referenceType: PurchaseReceipt, quantity: ['in', [0]] },
  })) as { item: string; lots: string | null }[];
  // A batch's earlier drafts count as posted.
  const items = new Set(
    [...rows, ...pendingEntries(fyo)]
      .filter((r) => isAverageRest(r.lots))
      .map((r) => r.item)
  );
  if (!items.size) return [];
  const used = await usedOf(fyo, items, movement);
  if (!used.length) return [];
  const entries = (
    await valuedEntries(fyo, undefined, [...new Set(used.map((u) => u.item))])
  ).filter((e) => e.date <= toDate);
  const transfers = new Set(
    (
      (await fyo.db.getAllRaw(StockMovement, {
        fields: ['name'],
        filters: { movementType: MaterialTransfer, cancelled: false },
      })) as { name: string }[]
    ).map((m) => m.name)
  );
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold;
  /** More than what rounding leaves: 1 dong, or 1 cent. */
  const currency = String(fyo.singles.SystemSettings?.currency ?? '');
  const unit = 10 ** -(getCurrencyMinorUnit(currency)?.decimals ?? 2);
  const isSeen = (value: Money) => value.abs().gt(unit);

  const found: { rest: ValuedEntry; account: string }[] = [];
  for (const item of new Set(used.map((u) => u.item))) {
    const its = entries.filter((e) => e.item === item);
    const isMoved = its.some((e) => transfers.has(e.referenceName));
    const isHere = (a: string, b: string) => isMoved || a === b;
    /**
     * Until all have gone again, or if a customer brought some of those back.
     * Is one of the sales cancelled, they were never all gone.
     */
    const isLeft = (u: Used) => {
      const held = new Map<string, ValuedEntry>();
      let last = -1;
      for (const [k, e] of its.entries()) {
        held.set(`${e.location}\n${e.batch}`, e);
        if (postedAt(e) <= u.back || !isHere(e.location, u.location)) continue;
        const here = [...held.values()].filter((h) =>
          isHere(h.location, u.location)
        );
        const units = here.reduce((n, h) => n + h.balanceQuantity, 0);
        const value = here.reduce((n, h) => n.add(h.balanceValue), fyo.pesa(0));
        if (units < SHORT && !isSeen(value)) last = k;
      }
      if (last < 0) return true;
      return its.some(
        (e, k) => k > last && e.referenceType === Shipment && e.quantity > 0
      );
    };
    const staying = used.filter(
      (u) => u.item === item && (movement || isLeft(u))
    );
    const said = known.find((r) => r.item === item)?.documents ?? [];
    for (const rest of its) {
      const account = rest.lots?.[0]?.average?.account;
      if (!account || rest.quantity) continue;
      if (account === cost && said.includes(rest.referenceName)) continue;
      // One of a later day has none: the return leaves the stock as it is then.
      const isBack = staying.some(
        (u) =>
          u.posted <= postedAt(rest) &&
          u.back > postedAt(rest) &&
          u.batch === rest.batch &&
          isHere(u.location, rest.location)
      );
      if (isBack) found.push({ rest, account });
    }
  }
  if (!found.length) return [];
  const isSeveral = await pricesOf(fyo, [
    ...new Set(found.map((f) => f.rest.referenceName)),
  ]);
  const out: UsedStays[] = [];
  const keys = new Map(
    found.map((f) => [`${f.rest.item}\n${f.account}`, f] as const)
  );
  for (const { rest, account } of keys.values()) {
    const { item } = rest;
    const its = found
      .filter((f) => f.rest.item === item && f.account === account)
      .map((f) => f.rest);
    let [high, low] = [fyo.pesa(0), fyo.pesa(0)];
    for (const { value } of its)
      if (value.isNegative()) high = high.sub(value);
      else low = low.add(value);
    const most = high.gt(low) ? high : low;
    if (!isSeen(most)) continue;
    const documents = [...new Set(its.map((r) => r.referenceName))];
    out.push({
      ...{ item, account, documents, most },
      way: low.isZero() ? 'high' : high.isZero() ? 'low' : 'either',
      severalPrices: documents.some((d) => isSeveral(d, item)),
    });
  }
  return out;
}
