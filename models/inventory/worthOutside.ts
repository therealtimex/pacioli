/**
 * Issue 443: at average cost, a goods return from a receipt with one item at
 * several prices leaves the stock in two parts, and the second can take the
 * goods that stay below the cheapest of their prices, or above the dearest.
 * This finds those returns by what the stock was worth just after them. It
 * reads what is posted, and changes nothing.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import { SHORT } from './quantities';
import { parseLots, valuedEntries } from './valuation';
import type { ValuedEntry } from './valuation';

const { PurchaseReceipt, PurchaseInvoice, StockLedgerEntry, StockMovement } =
  ModelNameEnum;

/** `units` in stock just after `document`, worth `value`: one of them less
 * than `from`, or more than `to`, the prices of the goods there. */
export interface WorthOutside {
  item: string;
  document: string;
  units: number;
  value: Money;
  from: Money;
  to: Money;
}

interface Bought {
  receipt: string;
  price: number;
  units: number;
}

function groupBy<T>(all: T[], keyOf: (one: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const one of all) {
    const group = out.get(keyOf(one));
    if (group) group.push(one);
    else out.set(keyOf(one), [one]);
  }
  return out;
}

/** Those up to `toDate` whose goods aren't all sold yet. */
export async function worthsOutside(
  fyo: Fyo,
  { toDate = '9999' }: { toDate?: string } = {}
): Promise<WorthOutside[]> {
  const rows = (await fyo.db.getAllRaw(StockLedgerEntry, {
    fields: ['item', 'lots'],
    filters: { referenceType: PurchaseReceipt, quantity: ['in', [0]] },
  })) as { item: string; lots: string | null }[];
  const currency = String(fyo.singles.SystemSettings?.currency ?? '');
  const unit = 10 ** -(getCurrencyMinorUnit(currency)?.decimals ?? 2);
  const items = [
    ...new Set(
      rows
        .filter((r) => {
          const [lot] = parseLots(r.lots) ?? [];
          return lot?.swap || lot?.average;
        })
        .map((r) => r.item)
    ),
  ];
  if (!items.length) return [];
  const entries = (await valuedEntries(fyo, undefined, items)).filter(
    (e) => e.date <= toDate
  );
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['parent', 'item', 'rate', 'quantity'],
    filters: { item: ['in', items] },
  })) as { parent: string; item: string; rate: string; quantity: number }[];
  const against = new Map(
    (
      (await fyo.db.getAllRaw(PurchaseReceipt, {
        fields: ['name', 'returnAgainst'],
      })) as { name: string; returnAgainst: string | null }[]
    ).map((r) => [r.name, r.returnAgainst])
  );
  const itsOf = groupBy(entries, (e) => e.item);
  const linesOf = groupBy(lines, (l) => `${l.item}\n${l.parent}`);
  const out: WorthOutside[] = [];
  for (const item of items) {
    const its = itsOf.get(item) ?? [];
    const ofDocument = groupBy(its, (e) => e.referenceName);
    const bought: Bought[] = [];
    /** By bill: VAT that isn't deducted added, or a discount taken off. */
    let [isAdded, isLess] = [false, false];
    const seen = new Set<string>();
    let found: WorthOutside | null = null;
    let wasIn = true;
    /** Of all places: a difference between them isn't this. */
    const held = new Map<string, ValuedEntry>();
    const now = () =>
      [...held.values()].reduce(
        (n, h) => ({
          units: n.units + h.balanceQuantity,
          value: n.value.add(h.balanceValue),
        }),
        { units: 0, value: fyo.pesa(0) }
      );
    const rowsOf = (name: string) => linesOf.get(`${item}\n${name}`) ?? [];
    /** A goods return from a receipt that has the item at several prices. */
    const isOfTwo = (e: ValuedEntry) => {
      const receipt =
        e.referenceType === PurchaseReceipt && against.get(e.referenceName);
      return (
        !!receipt &&
        new Set(rowsOf(receipt).map((l) => Number(l.rate))).size > 1
      );
    };
    for (const [at, e] of its.entries()) {
      if (e.referenceType === PurchaseInvoice && !e.quantity) {
        isAdded ||= e.value.isPositive();
        isLess ||= e.value.isNegative();
      }
      // Opening stock, or goods made: not those only moved between places.
      if (e.referenceType === StockMovement && e.quantity > 0) {
        const moved = (ofDocument.get(e.referenceName) ?? []).reduce(
          (n, x) => n + x.quantity,
          0
        );
        if (moved > SHORT)
          bought.push({
            receipt: '',
            price: e.value.float / e.quantity,
            units: e.quantity,
          });
      }
      const receipt = against.get(e.referenceName);
      if (e.referenceType === PurchaseReceipt && !seen.has(e.referenceName)) {
        seen.add(e.referenceName);
        const own = (ofDocument.get(e.referenceName) ?? []).filter(
          (x) => x.quantity > 0
        );
        const rates = rowsOf(e.referenceName).map((l) => ({
          rate: Number(l.rate),
          units: Math.abs(l.quantity),
        }));
        // In the company's money, with what the receipt itself added.
        const sum = rates.reduce((n, r) => n + r.rate * r.units, 0);
        const each = sum ? own.reduce((n, x) => n + x.value.float, 0) / sum : 1;
        for (const { rate, units } of rates)
          if (!receipt)
            bought.push({
              receipt: e.referenceName,
              price: rate * each,
              units,
            });
          else {
            const first = rowsOf(receipt).map((l) => Number(l.rate));
            const lots = bought.filter((b) => b.receipt === receipt);
            const lot = lots[first.indexOf(rate)];
            if (lot) lot.units -= units;
          }
      }
      // The balance is of all its serial numbers.
      held.set([e.location, e.batch].join('\n'), e);
      const { units, value } = now();
      if (units < SHORT && value.abs().lte(unit)) found = null;
      const isLast = its[at + 1]?.referenceName !== e.referenceName;
      if (!isLast) continue;
      const prices = bought.filter((b) => b.units > SHORT).map((b) => b.price);
      const from = prices.length ? Math.min(...prices) : 0;
      const to = prices.length ? Math.max(...prices) : 0;
      // How much a bill changed a unit isn't plain: rather silent than wrong.
      const [least, most] = [isLess ? 0 : 1, isAdded ? 1.3 : 1];
      const room = unit * Math.max(1, units);
      const isIn =
        value.float >= from * least * Math.max(0, units) - room &&
        value.float <= to * most * Math.max(0, units) + room;
      // Off before it, as after a customer's return (issue 440): not this one.
      if (!isIn && wasIn && !found && isOfTwo(e))
        found = {
          item,
          document: e.referenceName,
          units: Math.abs(units) < SHORT ? 0 : units,
          value,
          from: fyo.pesa(from),
          to: fyo.pesa(to),
        };
      wasIn = isIn;
    }
    if (found) out.push(found);
  }
  return out;
}
