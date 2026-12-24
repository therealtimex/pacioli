/**
 * Issue 333: a draft dated after a supplier's bill, but before goods that had
 * left when the bill was entered. The bill put their part on the account they
 * went to, by what was in the books then. Entered later, the draft stands
 * between the two days, where the goods lack that part:
 *
 * - at average cost it goes out at an average without it, too low by a sum
 *   that can be worked out where the receipt's goods are alone;
 * - first in, first out, its own draft leaves the first units to the later
 *   ones, but the stock ledger's replay gives them to the first by its day.
 *   So one draft goes out right, and the next one in between doesn't: no sum.
 *
 * Goods a customer had brought back by then are the same the other way: the
 * bill counted them as there, and on the draft's day they weren't yet.
 *
 * Read-only, and it refuses nothing.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { gonePartsOf } from './goneGoods';
import { atItsPlace } from './keptVat';
import { receiptDiscountParts } from './receiptDiscount';
import { MovementTypeEnum, ValuationMethod } from './types';
import {
  decimalsOf,
  keyOf,
  sourceOf,
  valuationMethodOf,
  valuedEntries,
} from './valuation';
import type { LotPart, PendingStockEntry, ValuedEntry } from './valuation';

export interface PassedOutflow {
  bill: string;
  billDate: string;
  item: string;
  location: string;
  batch: string;
  source: string;
  /**
   * What the draft's cost lacks of the bill's VAT; below zero, it has too
   * much. Null: it isn't known.
   */
  amount: Money | null;
  /**
   * The receipt's goods are alone there, and only sold or issued. Elsewhere
   * the bill entered again would leave more in the wrong place than it does
   * now: a sale would have the VAT of both (keptVat.ts).
   */
  alone: boolean;
}

const RECEIPT = sourceOf(ModelNameEnum.PurchaseReceipt, '');
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const dayOf = (d: unknown) =>
  storedCalendarDate(d as Date | string) ?? String(d ?? '').slice(0, 10);

/** The posted bills of these receipts, dated on or before `date`. */
async function billsOf(fyo: Fyo, receipts: string[], date: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'date', 'backReference', 'returnAgainst'],
    filters: {
      backReference: ['in', receipts],
      submitted: true,
      cancelled: false,
    },
  })) as {
    name: string;
    date: string;
    backReference: string;
    returnAgainst: string | null;
  }[];
  return rows
    .filter((r) => !r.returnAgainst && dayOf(r.date) <= date)
    .map((r) => ({
      bill: r.name,
      billDate: dayOf(r.date),
      receipt: r.backReference,
    }));
}

/** Goods that went out, or that a customer brought back. */
const wentOrCame = (e: { quantity: number; referenceType: string }) =>
  e.quantity < 0 ||
  (e.quantity > 0 && e.referenceType === ModelNameEnum.Shipment);
const hasLot = (e: { lots?: LotPart[] }, source: string) =>
  (e.lots ?? []).some((l) => l.source === source);

/** Whether goods of `items` went out or came back on a day after `date`. */
export async function wentLater(
  fyo: Fyo,
  items: string[],
  date: string
): Promise<boolean> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['date', 'quantity', 'referenceType'],
    // From that day on; which day a row has is told below.
    filters: { item: ['in', items], date: ['>=', date] },
  })) as { date: string; quantity: number; referenceType: string }[];
  return rows.some((r) => dayOf(r.date) > date && wentOrCame(r));
}

/**
 * One cheap look, before the stock is replayed: that, and whether a bill has
 * VAT or a discount in its goods' cost. Without both there is nothing to say.
 */
export async function maybePassed(
  fyo: Fyo,
  items: string[],
  date: string
): Promise<boolean> {
  if (!items.length || !isVietnamCompany(fyo)) return false;
  const posted = { submitted: true, cancelled: false };
  for (const filters of [
    { ...posted, vatPostedTo: 'Cost' },
    { ...posted, discountPostedTo: 'Goods' },
  ] as Record<string, string | boolean>[]) {
    const bills = await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name'],
      filters,
      limit: 1,
    });
    if (bills.length) return await wentLater(fyo, items, date);
  }
  return false;
}

/** For the draft with these stock entries (`pendingStockEntriesOf`). */
export async function passedOutflows(
  fyo: Fyo,
  entries: PendingStockEntry[]
): Promise<PassedOutflow[]> {
  const average = valuationMethodOf(fyo) === ValuationMethod.MovingAverage;
  const outs = entries.filter((e) => e.quantity < 0 && !isAtOwn(e, average));
  if (!outs.length || !isVietnamCompany(fyo)) return [];
  const { date, referenceType, referenceName } = outs[0];
  const items = [...new Set(outs.map((e) => e.item))];
  if (!(await maybePassed(fyo, items, date))) return [];
  const all = (await valuedEntries(fyo, '9999-12-31', items)).filter(
    (e) =>
      e.referenceType !== referenceType || e.referenceName !== referenceName
  );
  const placeOf = (e: { item: string; location: string; batch: string }) =>
    keyOf(e.item, e.location, e.batch);
  const out: PassedOutflow[] = [];
  for (const key of new Set(outs.map(placeOf))) {
    const here = all.filter((e) => placeOf(e) === key);
    if (!here.some((e) => e.date > date && wentOrCame(e))) continue;
    const mine = outs.filter((e) => placeOf(e) === key);
    const lots = new Set(
      mine.flatMap((e) => (e.lots ?? []).map((l) => l.source))
    );
    const receipts = [
      ...new Set(
        here
          .filter(
            (e) =>
              e.quantity > 0 &&
              e.date <= date &&
              e.referenceType === ModelNameEnum.PurchaseReceipt
          )
          .map((e) => e.referenceName)
      ),
    ].filter((r) => average || lots.has(RECEIPT + r));
    if (!receipts.length) continue;
    const bills = await billsOf(fyo, receipts, date);
    if (!bills.length) continue;
    const gone = await gonePartsOf(fyo, new Set(bills.map((b) => b.receipt)));
    for (const b of bills) {
      const parts = gone.filter(
        (p) =>
          p.referenceName === b.bill &&
          !p.amount.isZero() &&
          p.item === mine[0].item &&
          p.out.location === mine[0].location &&
          (p.batch || '') === (mine[0].batch || '')
      );
      // They had all left when the bill was entered.
      const passed = parts.filter((p) => {
        if (p.out.date <= date) return false;
        // First in, first out: with another before it, entered since the bill.
        // One dated before the bill (issue 326) took none of its units.
        return (
          average ||
          here.some(
            (e) =>
              e.quantity < 0 &&
              e.date <= date &&
              e.date >= b.billDate &&
              (!e.created || e.created > p.created) &&
              hasLot(e, RECEIPT + b.receipt)
          )
        );
      });
      const row = here.find(
        (e) => !e.quantity && !e.note && e.referenceName === b.bill
      );
      const cameBack = here.some(
        (e) =>
          e.quantity > 0 &&
          e.date > date &&
          e.referenceType === ModelNameEnum.Shipment &&
          Boolean(e.created && row && e.created < row.created) &&
          hasLot(e, RECEIPT + b.receipt)
      );
      if (!passed.length && !cameBack) continue;
      const alone =
        Boolean(
          atItsPlace(
            fyo,
            here.filter((e) => e.quantity || e.referenceName !== b.bill),
            RECEIPT + b.receipt
          )
        ) && (await onlyGone(fyo, [...here, ...outs]));
      const amount =
        average && alone ? await lacking(fyo, here, mine, b) : null;
      // Less than two of the smallest unit is rounding.
      const slack = fyo.pesa(2).div(String(10 ** decimalsOf(fyo)));
      if (amount?.abs().lt(slack)) continue;
      out.push({
        bill: b.bill,
        billDate: b.billDate,
        item: mine[0].item,
        location: mine[0].location,
        batch: mine[0].batch,
        source: RECEIPT + b.receipt,
        amount,
        alone,
      });
    }
  }
  return out;
}

/**
 * Units that go back to the supplier at the receipt's own price: a debit
 * note's, and at average cost all of them.
 */
const isAtOwn = (e: PendingStockEntry, average: boolean) =>
  (average && Boolean(e.lot)) ||
  (Boolean(e.lots?.length) &&
    e.lots!.every((l) => (l.noted ?? 0) >= l.quantity - 1e-6));

/**
 * In a batch: whether the draft with `entries` stands so with a bill that is
 * posted before it, but isn't in the books yet. `before`: the stock entries
 * there when the bill is posted; `since`: the batch's between the two.
 */
export function standsBeforeCounted(
  entries: PendingStockEntry[],
  bill: { billDate: string; source: string },
  before: Pick<
    PendingStockEntry,
    | 'item'
    | 'location'
    | 'batch'
    | 'date'
    | 'quantity'
    | 'referenceType'
    | 'lots'
  >[],
  since: PendingStockEntry[],
  average: boolean
): boolean {
  return entries.some((x) => {
    if (x.quantity >= 0 || isAtOwn(x, average) || x.date < bill.billDate)
      return false;
    if (!average && !hasLot(x, bill.source)) return false;
    const its = (e: typeof before[number]) =>
      e.item === x.item &&
      e.location === x.location &&
      e.batch === x.batch &&
      hasLot(e, bill.source);
    const later = before.filter(
      (e) => its(e) && e.date > x.date && wentOrCame(e)
    );
    if (!later.length) return false;
    return (
      average ||
      later.some((e) => e.quantity > 0) ||
      since.some(
        (e) =>
          its(e) &&
          e.quantity < 0 &&
          e.date <= x.date &&
          e.date >= bill.billDate
      )
    );
  });
}

/** Whether what left was sold or issued: not moved, made or sent back. */
async function onlyGone(
  fyo: Fyo,
  rows: { quantity: number; referenceType: string; referenceName: string }[]
): Promise<boolean> {
  const left = rows.filter(
    (e) => e.quantity < 0 && e.referenceType !== ModelNameEnum.Shipment
  );
  if (left.some((e) => e.referenceType !== ModelNameEnum.StockMovement))
    return false;
  for (const name of new Set(left.map((e) => e.referenceName))) {
    const type = await fyo.getValue(
      ModelNameEnum.StockMovement,
      name,
      'movementType'
    );
    if (type !== MovementTypeEnum.MaterialIssue) return false;
  }
  return true;
}

/**
 * At average cost, where the receipt's goods are alone: the draft's units at
 * its price with the whole bill, less their cost now. Not with a discount, or
 * a bill for a part of the receipt.
 */
async function lacking(
  fyo: Fyo,
  here: ValuedEntry[],
  mine: PendingStockEntry[],
  b: { bill: string; receipt: string }
): Promise<Money | null> {
  const doc = (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, b.bill, {
    skipDocumentCache: true,
  })) as Invoice;
  if (!doc.getTotalDiscount().isZero()) return null;
  const received = here.filter(
    (e) =>
      e.quantity > 0 &&
      sourceOf(e.referenceType, e.referenceName) === RECEIPT + b.receipt
  );
  const units = received.reduce((a, e) => a + e.quantity, 0);
  const parts = (await receiptDiscountParts(doc)).filter(
    (p) => p.item === mine[0].item
  );
  const billed = parts.reduce((a, p) => a + p.units, 0);
  if (!same(billed, units)) return null;
  const worth = parts.reduce(
    (a, p) => a.sub(p.discount),
    received.reduce((a, e) => a.add(e.value), fyo.pesa(0))
  );
  const n = mine.reduce((a, e) => a - e.quantity, 0);
  const cost = mine.reduce((a, e) => a.sub(e.value), fyo.pesa(0));
  return roundHalfAwayFromZero(
    worth.mul(String(n)).div(String(units)),
    decimalsOf(fyo)
  ).sub(cost);
}
