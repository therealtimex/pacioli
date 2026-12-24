/**
 * Issue 326: goods that go out on a day before a supplier's bill that was
 * entered earlier. The bill put its VAT (or its discount) on units still in
 * stock when it was entered; the draft takes some of them at what they were
 * worth on its own, earlier day. Their part of the bill then stays on the
 * goods left. Entered in the right order, the bill would have put it where
 * those units went.
 *
 * `lateOutflows` says how much that is, from the bill's own value-only stock
 * entries. Read-only, and it refuses nothing.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { MovementTypeEnum, ValuationMethod } from './types';
import {
  decimalsOf,
  isSwap,
  keyOf,
  sourceOf,
  valuationMethodOf,
  valuedEntries,
} from './valuation';
import type { LotPart, PendingStockEntry, ValuedEntry } from './valuation';

export interface LateOutflow {
  /** The bill, and its day. */
  bill: string;
  billDate: string;
  item: string;
  location: string;
  batch: string;
  /** The lot they come from: `sourceOf` its receipt. */
  source: string;
  /** Of its units, those that go out here. */
  units: number;
  /**
   * Their part of the bill: above zero for VAT, which their cost then lacks;
   * below zero for a discount. Null when it can't be worked out.
   */
  amount: Money | null;
  /**
   * Units of a debit note that go back to the supplier: nothing is wrong yet,
   * but first in, first out can give a later sale a wrong cost.
   */
  goesBack?: boolean;
  /** Nothing of the item is left there, so it stays on no goods. */
  noneLeft: boolean;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const dayOf = (d: unknown) =>
  storedCalendarDate(d as Date | string) ?? String(d ?? '').slice(0, 10);

/** The bills dated after `date` that changed what goods of `items` are worth. */
export async function laterBills(
  fyo: Fyo,
  items: string[],
  date: string
): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'date'],
    filters: {
      item: ['in', items],
      quantity: ['in', [0]],
      referenceType: ModelNameEnum.PurchaseInvoice,
    },
  })) as { referenceName: string; date: string }[];
  return new Set(
    rows.filter((r) => dayOf(r.date) > date).map((r) => r.referenceName)
  );
}

const unitsOf = (lots: LotPart[] | undefined, source: string) =>
  (lots ?? [])
    .filter((l) => l.source === source)
    .reduce((a, l) => a + l.quantity, 0);

/**
 * What the draft with these stock entries (`pendingStockEntriesOf`) takes of
 * bills dated after it. In a batch, `withPendingStockEntries` has the earlier
 * drafts, and they count as posted.
 */
export async function lateOutflows(
  fyo: Fyo,
  entries: PendingStockEntry[]
): Promise<LateOutflow[]> {
  const outs = entries.filter((e) => e.quantity < 0);
  if (!outs.length || !isVietnamCompany(fyo)) return [];
  const { date, referenceType, referenceName } = outs[0];
  const items = [...new Set(outs.map((e) => e.item))];
  const later = await laterBills(fyo, items, date);
  if (!later.size) return [];

  const own = (e: { referenceType: string; referenceName: string }) =>
    e.referenceType === referenceType && e.referenceName === referenceName;
  const all = (await valuedEntries(fyo, '9999-12-31', items)).filter(
    (e) => !own(e)
  );
  // In the order they were entered; a batch's earlier drafts last.
  const entered = [...all].sort((a, b) =>
    !a.created || !b.created
      ? Number(!a.created) - Number(!b.created)
      : a.created < b.created
      ? -1
      : a.created > b.created
      ? 1
      : 0
  );
  const average = valuationMethodOf(fyo) === ValuationMethod.MovingAverage;
  // Goods that go on to another place, or into others, aren't gone yet.
  const goesOn =
    referenceType === ModelNameEnum.StockMovement &&
    entries.some((e) => e.quantity > 0);

  const inPart = await goodsInPart(fyo, all, [...later]);

  const out: LateOutflow[] = [];
  const taken = new Map<string, number>();
  for (const e of outs) {
    const key = keyOf(e.item, e.location, e.batch);
    const here = entered.filter(
      (x) => keyOf(x.item, x.location, x.batch) === key
    );
    const before = here.reduce((a, x) => a + x.quantity, 0);
    const mine = entries
      .filter((x) => keyOf(x.item, x.location, x.batch) === key)
      .reduce((a, x) => a + x.quantity, 0);
    const noneLeft = !(round(before + mine) > 0);
    for (const l of e.lots?.length ? e.lots : lotOf(e)) {
      // Issue 323: noted units go back at what their bill made them.
      const noted = l.noted ?? 0;
      const n = round(l.quantity - noted);
      const id = `${key}\u0000${l.source}`;
      const skip = taken.get(id) ?? 0;
      taken.set(id, round(skip + l.quantity));
      const base = {
        item: e.item,
        location: e.location,
        batch: e.batch,
        source: l.source,
        noneLeft,
      };
      const found = [...later].flatMap((bill) => {
        const at = here.findIndex((x) => isRowOf(x, bill, l.source));
        return at < 0 ? [] : [{ bill, at, billDate: here[at].date }];
      });
      if (n > 0)
        for (const { bill, at, billDate } of found) {
          const p = partOf(fyo, here, l.source, at, skip, n);
          const sure =
            p.sure &&
            !goesOn &&
            !inPart(bill, e.item, l.source) &&
            !(average && mixedSince(here, l.source, date));
          if (sure && p.amount.isZero()) continue;
          out.push({
            ...base,
            bill,
            billDate,
            units: sure ? p.units : n,
            amount: sure ? p.amount : null,
          });
        }
      else if (noted > 0 && !average && !noneLeft && found.length) {
        const { bill, billDate } = found.reduce((a, b) =>
          b.billDate > a.billDate ? b : a
        );
        out.push({
          ...base,
          bill,
          billDate,
          units: noted,
          amount: null,
          goesBack: true,
        });
      }
    }
  }
  return out;
}

/**
 * Whether goods of the lot went on to another place, or into others, while
 * the bill is for a part of its receipt. A bill entered in the right order
 * looks for its units at every place, so the last units here aren't all its
 * own, and its entries don't say how many are.
 */
async function goodsInPart(
  fyo: Fyo,
  all: ValuedEntry[],
  bills: string[]
): Promise<(bill: string, item: string, source: string) => boolean> {
  const { StockMovement } = ModelNameEnum;
  const names = [
    ...new Set(
      all
        .filter((x) => x.referenceType === StockMovement && x.quantity < 0)
        .map((x) => x.referenceName)
    ),
  ];
  if (!names.length) return () => false;
  const issues = new Set(
    (
      (await fyo.db.getAllRaw(StockMovement, {
        fields: ['name'],
        filters: {
          name: ['in', names],
          movementType: MovementTypeEnum.MaterialIssue,
        },
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  const on = all.filter(
    (x) =>
      x.referenceType === StockMovement &&
      x.quantity < 0 &&
      !issues.has(x.referenceName)
  );
  if (!on.length) return () => false;
  const count = async (schemaName: string, parents: string[]) => {
    const out = new Map<string, number>();
    for (const r of (await fyo.db.getAllRaw(schemaName, {
      fields: ['parent', 'item', 'quantity'],
      filters: { parent: ['in', parents] },
    })) as { parent: string; item: string; quantity: number }[]) {
      const key = `${r.parent}\u0000${r.item}`;
      out.set(key, round((out.get(key) ?? 0) + Number(r.quantity)));
    }
    return out;
  };
  const receipts = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
        fields: ['name', 'backReference'],
        filters: { name: ['in', bills] },
      })) as { name: string; backReference: string | null }[]
    ).map((r) => [r.name, String(r.backReference ?? '')])
  );
  const billed = await count(ModelNameEnum.PurchaseInvoiceItem, bills);
  const received = await count(ModelNameEnum.PurchaseReceiptItem, [
    ...receipts.values(),
  ]);
  const moved = new Set(
    on.flatMap((x) => (x.lots ?? []).map((l) => `${x.item}\u0000${l.source}`))
  );
  return (bill, item, source) =>
    (moved.has(`${item}\u0000${source}`) ||
      source.startsWith(sourceOf(StockMovement, ''))) &&
    !(
      (billed.get(`${bill}\u0000${item}`) ?? 0) >=
      (received.get(`${receipts.get(bill) ?? ''}\u0000${item}`) ?? Infinity)
    );
}

/** A return to the supplier without lots of its own: its receipt's. */
const lotOf = (e: PendingStockEntry): LotPart[] =>
  e.lot
    ? [
        {
          source: sourceOf(ModelNameEnum.PurchaseReceipt, e.lot),
          quantity: -e.quantity,
        },
      ]
    : [];

/**
 * The value-only entry of `bill` on units of the lot: its VAT or discount, not
 * what it moved for goods of another line (issue 358).
 */
const isRowOf = (x: ValuedEntry, bill: string, source: string) =>
  x.quantity === 0 &&
  x.referenceType === ModelNameEnum.PurchaseInvoice &&
  x.referenceName === bill &&
  !x.note &&
  !isSwap(x.lots) &&
  unitsOf(x.lots, source) > 0;

/** What an entry puts on the lot, or takes off it (below zero). */
function movedOf(x: ValuedEntry, source: string): number {
  const n = unitsOf(x.lots, source);
  if (n) return x.quantity < 0 ? -n : n;
  const own =
    x.quantity > 0
      ? sourceOf(x.referenceType, x.referenceName)
      : x.lot && sourceOf(ModelNameEnum.PurchaseReceipt, x.lot);
  return own === source ? x.quantity : 0;
}

/**
 * Of the bill's entry `here[at]`, what `n` units more take that leave the lot
 * before the bill's day, after `skip` of the same document.
 *
 * A bill is for the last units of the lot (Valuer.lower), so while others are
 * there, those go first and take nothing of it. Entered in the right order,
 * the bill would have found so many units fewer.
 */
function partOf(
  fyo: Fyo,
  here: ValuedEntry[],
  source: string,
  at: number,
  skip: number,
  n: number
): { units: number; amount: Money; sure: boolean } {
  const row = here[at];
  const billed = unitsOf(row.lots, source);
  const moved = (rows: ValuedEntry[]) =>
    rows.reduce((a, x) => a + (x.quantity ? movedOf(x, source) : 0), 0);
  // The lot's units that the bill, when it was entered, left alone.
  const others = Math.max(0, round(moved(here.slice(0, at)) - billed));
  const since = here.slice(at + 1).filter((x) => x.quantity);
  const early = round(skip - moved(since.filter((x) => x.date < row.date)));
  const share = (gone: number) => Math.min(billed, Math.max(0, gone - others));
  const worth = (units: number) =>
    units >= billed
      ? row.value
      : roundHalfAwayFromZero(
          row.value.mul(String(units)).div(String(billed)),
          decimalsOf(fyo)
        );
  const [from, to] = [share(early), share(round(early + n))];
  // Goods a customer brought back since, on a day before the bill's: they may
  // undo a late sale, or one that the bill never counted here.
  const back = since.some((x) => x.date < row.date && movedOf(x, source) > 0);
  const alone = here.every(
    (x, i) =>
      i === at ||
      x.quantity !== 0 ||
      !unitsOf(x.lots, source) ||
      // A debit note since issue 323 leaves the units as they are.
      (Boolean(x.note) && x.value.isZero())
  );
  // A later sale took the others first; in the right order it would not have.
  const passed =
    others > 0 &&
    since.some((x) => x.date >= row.date && movedOf(x, source) < 0);
  return {
    units: round(to - from),
    amount: worth(to).sub(worth(from)),
    sure: alone && !passed && !back,
  };
}

/**
 * At average cost a later outflow took a share of every receipt there: with
 * more than one, how much of the part it holds isn't sure.
 */
function mixedSince(here: ValuedEntry[], source: string, date: string) {
  if (!here.some((x) => x.quantity < 0 && x.date > date)) return false;
  return here.some(
    (x) =>
      x.quantity > 0 &&
      !unitsOf(x.lots, source) &&
      sourceOf(x.referenceType, x.referenceName) !== source
  );
}
