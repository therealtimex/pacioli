/**
 * Issue 346: where a bill's VAT or discount goes when another bill of the same
 * receipt is posted: on the units that no bill is for yet (billParts.ts). For
 * a draft; a posted bill is read by what it posted.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { BillParts, madePlace, SOLD } from './billParts';
import { keptGoods } from './keptVat';
import type { PlacedBill, UnitEvent } from './billParts';
import { issuedPlace, receiptEvents, stockPlaceOf } from './receiptEvents';
import { billUnits, EVERY_DAY, receiptBilling } from './receiptBilling';
import type { PostedNotes, ReceiptBilling } from './receiptBilling';
import {
  receiptDiscountParts,
  receiptLineDiscounts,
  receivedNotBilledAccount,
} from './receiptDiscount';
import type {
  PlacedAmount,
  ReceiptDiscountPart,
  ReceiptLineDiscount,
} from './receiptDiscount';
import { shareGone, unitsGone } from './receiptUnits';
import type { UnitsGone } from './receiptUnits';
import { decimalsOf, sourceOf, valuationMethodOf } from './valuation';

const units = (n: number) => Math.round(n * 1e6) / 1e6;
const keyOf = (l: { item?: unknown; batch?: unknown }) =>
  `${String(l.item ?? '')}\u0000${(l.batch as string) || ''}`;

/** Other standing bills of `receipt`; notes aside. */
export async function hasOtherBill(
  fyo: Fyo,
  receipt: string,
  except?: string
): Promise<boolean> {
  const bills = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: { backReference: receipt, submitted: true, cancelled: false },
  })) as { name: string; returnAgainst: string | null }[];
  return bills.some((b) => !b.returnAgainst && b.name !== except);
}

/**
 * The parts of `lines` whose goods another bill of `receipt` is for, by line.
 * None for the others, nor where what happened to the units can't be told
 * (inPartsUnknown refuses those), nor for goods whose sale kept the VAT of a
 * cancelled bill (issue 330): those post as before, and the draft says so.
 */
export async function partsBesideBills(
  invoice: Invoice,
  receipt: string,
  lines: ReceiptLineDiscount[],
  locations: Map<number, string>,
  toDate?: string
): Promise<Map<number, ReceiptDiscountPart[]>> {
  const { fyo } = invoice;
  const out = new Map<number, ReceiptDiscountPart[]>();
  const account = receivedNotBilledAccount(fyo);
  if (!account || !(await hasOtherBill(fyo, receipt, invoice.name))) return out;
  const items = [...new Set(lines.map((l) => l.item))];
  const events = await receiptEvents(fyo, receipt, items, {
    except: invoice.name,
    toDate,
    notes: true,
  });
  const kept = await keptGoods(invoice, receipt);
  const byUnits = new Set<string>();
  for (const [key, own] of events) {
    if (kept.has(key) || !own.some((e) => e.kind === 'bill')) continue;
    if (
      !own.some((e) => e.kind === 'note') ||
      (await isByUnits(invoice, receipt, key, events))
    )
      byUnits.add(key);
  }
  const beside = (key: string) => byUnits.has(key);
  const wanted = new Map(lines.map((l) => [l.index, l]));
  if (!lines.some((l) => beside(keyOf(invoice.items?.[l.index] ?? {}))))
    return out;

  const method = valuationMethodOf(fyo);
  const gone = await unitsGone(fyo, receipt, items, toDate);
  const day =
    storedCalendarDate(invoice.date as Date) ??
    String(invoice.date ?? '').slice(0, 10);
  const story = new Map<string, BillParts>();
  // Every line counts, also one that puts nothing on the goods.
  for (const [index, l] of (invoice.items ?? []).entries()) {
    const key = keyOf(l);
    if (l.account !== account || !beside(key)) continue;
    const parts =
      story.get(key) ?? BillParts.of(method, events.get(key)!).parts;
    story.set(key, parts);
    const asked = Math.abs(Number(l.quantity ?? 0));
    const placed = parts.add({ kind: 'bill', units: asked, day });
    const line = wanted.get(index);
    if (!placed || !line) continue;
    out.set(
      index,
      partsOf(fyo, receipt, line, placed, {
        key,
        asked,
        gone,
        fifo: method === 'FIFO',
        location: locations.get(index) ?? '',
      })
    );
  }
  return out;
}

/** What one line of `asked` units puts in each place. */
export function partsOf(
  fyo: Fyo,
  receipt: string,
  line: Pick<ReceiptLineDiscount, 'index' | 'row' | 'item' | 'discount'> &
    Partial<ReceiptLineDiscount>,
  placed: PlacedBill,
  by: {
    key: string;
    asked: number;
    gone: UnitsGone;
    fifo: boolean;
    /** The receipt's place, for what is on no stock. */
    location: string;
  }
): ReceiptDiscountPart[] {
  const zero = fyo.pesa(0);
  const decimals = decimalsOf(fyo);
  const share = (whole: Money, n: number, of: number) =>
    n >= of
      ? whole
      : roundHalfAwayFromZero(whole.mul(String(n)).div(String(of)), decimals);
  const [, batch] = by.key.split('\u0000');
  const own = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  const part = (location: string, more: Partial<ReceiptDiscountPart>) => ({
    index: line.index,
    row: line.row,
    item: line.item,
    location,
    batch,
    receipt,
    units: 0,
    left: 0,
    discount: zero,
    inStock: zero,
    sold: zero,
    back: zero,
    ...(line.raised ? { raised: true } : {}),
    ...(line.raised && line.discount.isZero() ? { even: true } : {}),
    ...more,
  });

  // The last place takes what rounding leaves.
  let leftUnits = by.asked;
  let rest = line.discount;
  const take = (n: number) => {
    const amount = share(rest, n, leftUnits);
    leftUnits = units(leftUnits - n);
    rest = rest.sub(amount);
    return amount;
  };
  const out: ReceiptDiscountPart[] = [];
  for (const [place, at] of placed.stock) {
    const { location, lot } = stockPlaceOf(place);
    const amount = take(at.units);
    let toGo = amount;
    let open = at.units;
    const rows: PlacedAmount[] = [];
    const add = (n: number, runs: typeof at.runs) => {
      const value = share(toGo, n, open);
      toGo = toGo.sub(value);
      open = units(open - n);
      rows.push({
        units: n,
        amount: value,
        ...(by.fifo
          ? {
              at: runs.map(({ behind, units, back }) => ({
                behind,
                units,
                ...(back ? { back } : {}),
              })),
            }
          : {}),
      });
    };
    // A unit billed in part has another amount than the whole ones.
    const whole = at.runs.filter((r) => !by.fifo || r.billed >= r.units);
    if (whole.length)
      add(
        by.fifo ? units(whole.reduce((a, r) => a + r.units, 0)) : at.units,
        whole
      );
    for (const r of at.runs) if (!whole.includes(r)) add(r.billed, [r]);
    out.push(
      part(location, {
        units: at.units,
        left: at.units,
        discount: amount,
        inStock: amount,
        placed: rows,
        ...(lot === own ? {} : { lot }),
      })
    );
  }
  const away = units(
    [...placed.gone.values()].reduce((a, g) => a + g.units, 0)
  );
  if (away > 0 || leftUnits > 0) {
    const sold = take(away);
    // Billed beyond what came in: it stays on the account.
    const back = rest;
    const { issued, made } = shareGone(
      fyo,
      onlyPlaced(by.gone, by.key, placed),
      by.key,
      away,
      sold
    );
    // The same part as `readByLine` (receiptDiscount.ts) reads it from.
    const [own] = out
      .filter((p) => !p.lot)
      .sort((a, b) => (a.location < b.location ? -1 : 1));
    const to = own ?? out[out.push(part(by.location, {})) - 1];
    // Parts of a unit: what rounding leaves isn't goods.
    if (away + leftUnits > 1e-5) to.units = units(to.units + away + leftUnits);
    to.discount = to.discount.add(sold).add(back);
    to.sold = sold;
    to.back = back;
    if (issued.length) to.issued = issued;
    if (made.length) to.made = made;
  }
  return out;
}

/** Of the units gone, those this bill is for, in the order of places. */
export function onlyPlaced(gone: UnitsGone, key: string, placed: PlacedBill) {
  const at = (place: string) => placed.gone.get(place)?.units ?? 0;
  const issued = (gone.issued.get(key) ?? []).map((x) => ({
    ...x,
    units: at(issuedPlace(x)),
  }));
  const made = (gone.made.get(key) ?? []).map((x) => ({
    ...x,
    units: at(madePlace(x.movement)),
  }));
  return {
    ...gone,
    issued: new Map([[key, issued]]),
    made: new Map([[key, made]]),
  };
}

/**
 * Whether a bill of `key`'s goods beside another can't be placed: what
 * happened to the units isn't in the books, or an earlier bill has its part
 * elsewhere than the rule puts it (posted before issue 346).
 */
export async function inPartsUnknown(
  invoice: Invoice,
  receipt: string,
  keys: string[],
  storedParts: (bill: string) => Promise<ReceiptDiscountPart[]>
): Promise<string | null> {
  const { fyo } = invoice;
  const items = [...new Set(keys.map((k) => k.split('\u0000')[0]))];
  const events = await receiptEvents(fyo, receipt, items, {
    except: invoice.name,
    notes: true,
  });
  for (const key of keys) {
    const own = events.get(key);
    if (!own) return key;
    if (!(await isAsPlaced(fyo, own, key, storedParts))) return key;
  }
  return null;
}

/** Whether each bill in `events` posted where the rule puts it. */
export async function isAsPlaced(
  fyo: Fyo,
  events: UnitEvent[],
  key: string,
  storedParts: (bill: string) => Promise<ReceiptDiscountPart[]>
): Promise<boolean> {
  const story = new BillParts(valuationMethodOf(fyo));
  for (const e of events) {
    const placed = story.add(e);
    if (e.kind !== 'bill' || !placed || !e.of) continue;
    const own = (await storedParts(e.of)).filter((p) => keyOf(p) === key);
    const sum = (of: (p: ReceiptDiscountPart) => Money) =>
      own.reduce((a, p) => a.add(of(p)), fyo.pesa(0));
    const all = sum((p) => p.discount).sub(sum((p) => p.back));
    // Units billed beyond what came in are in no place.
    const n = [...placed.stock.values(), ...placed.gone.values()].reduce(
      (a, x) => a + x.units,
      0
    );
    if (all.isZero() || !(n > 0)) continue;
    const near = (amount: Money, its: number) =>
      amount
        .sub(all.mul(String(its)).div(String(n)))
        .abs()
        .lte(2 + own.length);
    for (const location of new Set(
      [...placed.stock.keys()].map((p) => stockPlaceOf(p).location)
    )) {
      const here = [...placed.stock].reduce(
        (a, [p, s]) =>
          stockPlaceOf(p).location === location ? a + s.units : a,
        0
      );
      const there = sum((p) =>
        p.location === location ? p.inStock : fyo.pesa(0)
      );
      if (!near(there, here)) return false;
    }
    const issued = own.flatMap((p) => p.issued ?? []);
    let used = 0;
    for (const [place, g] of placed.gone) {
      if (place === SOLD || place.startsWith('["made"')) continue;
      used += g.units;
      const there = issued
        .filter((x) => issuedPlace(x) === place)
        .reduce((a, x) => a.add(x.amount), fyo.pesa(0));
      if (!near(there, g.units)) return false;
    }
    if (!used && issued.length && ![...placed.gone.keys()].some(isMade))
      return false;
  }
  return !story.unsure;
}

const isMade = (place: string) => place.startsWith('["made"');

/**
 * Issue 348: whether a new bill beside a debit note goes by the units: those
 * without a part of a bill, wherever they are, and last the noted ones still
 * in stock, which have theirs. For these it clears what the note left on goods
 * received, not yet invoiced. Not when the books don't tell the units, or the
 * bill has another VAT or discount for noted ones (issue 343 puts the
 * difference on the goods, loweredByNotes.ts).
 */
export async function isByUnits(
  invoice: Invoice,
  receipt: string,
  key: string,
  events?: Map<string, UnitEvent[]>,
  /** `receiptBilling` without `invoice`, when it was read already. */
  billing?: Map<string, ReceiptBilling>
): Promise<boolean> {
  const { fyo } = invoice;
  const [item] = key.split('\u0000');
  const except = invoice.name;
  events ??= await receiptEvents(fyo, receipt, [item], { except, notes: true });
  const own = events.get(key);
  if (!own) return false;
  const stored = async (name: string) =>
    receiptDiscountParts(
      (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)) as Invoice
    );
  if (!(await isAsPlaced(fyo, own, key, stored))) return false;
  billing ??= await receiptBilling(fyo, receipt, EVERY_DAY, {
    schemaName: invoice.schemaName,
    name: except,
  });
  const s = billing.get(key);
  if (!s) return false;
  const asked = (invoice.items ?? [])
    .filter((l) => keyOf(l) === key)
    .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0);
  const { noted, off } = billUnits(fyo, { ...s }, asked);
  if (!(noted > 0)) return true;
  const its = (await receiptLineDiscounts(invoice))
    .filter((l) => keyOf(invoice.items?.[l.index] ?? {}) === key)
    .reduce((a, l) => a.add(l.discount), fyo.pesa(0));
  // To the smallest amount of the currency: `off` is rounded.
  const other = its.mul(String(noted)).div(String(asked)).sub(off).abs();
  return other.float <= 10 ** -decimalsOf(fyo);
}

/**
 * Per outflow (`outOf`), the units each bill of `receipt` is for, by the rule,
 * and those that a goods return put a part of a bill on, or that a debit note
 * took one off: document, then
 * `item\u0000batch`. At average cost a sale takes a part of the bills before
 * it, so its units aren't billed one after another. Without the goods of which
 * that can't be told.
 */
export async function goneByRule(
  fyo: Fyo,
  receipt: string,
  items: string[],
  read: PostedNotes
): Promise<Map<string, Map<string, Map<string, number>>>> {
  const events = await receiptEvents(fyo, receipt, items, {
    notes: true,
    read,
  });
  const out = new Map<string, Map<string, Map<string, number>>>();
  for (const [key, own] of events) {
    const parts = new BillParts(valuationMethodOf(fyo));
    if (BillParts.of(valuationMethodOf(fyo), own).parts.unsure) continue;
    for (const e of own) {
      const placed = parts.add(e);
      if (e.kind !== 'bill' && e.kind !== 'returned' && e.kind !== 'note')
        continue;
      if (!placed || !e.of) continue;
      const outs = new Map<string, number>();
      for (const g of placed.gone.values())
        for (const [by, n] of g.outs) outs.set(by, (outs.get(by) ?? 0) + n);
      if (!out.has(e.of)) out.set(e.of, new Map());
      out.get(e.of)!.set(key, outs);
    }
  }
  return out;
}
