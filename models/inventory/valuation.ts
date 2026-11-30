/**
 * Pacioli (#18, lead core2-task r7 item 4): one valuation rule everywhere.
 *
 * Every stock ledger entry carries its value (`StockLedgerEntry.value`,
 * signed like its quantity, in the company currency, rounded to its minor
 * unit). It is computed once, when the document posts, and the posting,
 * the stock ledger, the stock balance and the tie all read it:
 *
 * - **An outward entry** (a shipment, a material issue, the "from" side of
 *   a transfer, a manufacture's consumed lines) costs
 *   what the company's method (`InventorySettings.valuationMethod`, FIFO or
 *   MovingAverage) gives from the stock ledger as at the document's
 *   calendar date (in the company's time zone), entries of the same date in
 *   posting order, per item, location and batch; rounded per line. Taking
 *   all that is left takes exactly its value.
 * - **An inward entry** is valued at what came in: a purchase receipt's or
 *   a material receipt's line (quantity × rate, rounded); the "to" side of
 *   a transfer at the cost of its "from" side; a shipment return at the
 *   returned shipment's cost per unit; a manufacture's produced lines at
 *   the consumed lines' cost (split by their amounts, the last line taking
 *   the rest), so it nets to 0.
 *
 * - **A purchase return** (lead r10 item 1) reverses its receipt: at the
 *   receipt's rate × the quantity returned, rounded per line, out of that
 *   receipt's lot (the entry's `lot`); under moving average the rest's
 *   average follows from what's left. Under FIFO, refused when the lot has
 *   fewer units left than are returned; under moving average, when the
 *   receipt's quantity less its earlier returns is (lead r11, ERPNext's
 *   check). Returns posted before keep their stored value (no `lot`: they
 *   were taken from the head).
 *
 * Entries posted before this rule have no stored value; they are valued as
 * Frappe Books did (inward at their rate, outward by the method at replay)
 * so the reads go on working for them.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate, toCalendarDate } from 'utils/dates';
import { ValuationMethod } from './types';

export const decimalsOf = (fyo: Fyo) =>
  getCurrencyMinorUnit(
    (fyo.singles.SystemSettings?.currency as string) || 'USD'
  )?.decimals ?? 2;

export function valuationMethodOf(fyo: Fyo): ValuationMethod {
  return (
    (fyo.singles.InventorySettings?.valuationMethod as ValuationMethod) ||
    ValuationMethod.FIFO
  );
}

export interface ValuedEntry {
  name: string;
  date: string;
  item: string;
  location: string;
  batch: string;
  serialNumber: string;
  quantity: number;
  /** Signed like the quantity. */
  value: Money;
  referenceType: string;
  referenceName: string;
  /** A linked purchase return's receipt: the lot its units come out of. */
  lot: string;
  /** A customer return's units put back into its shipment's lots (r12). */
  lots?: LotPart[];
  /** Balance of this item, location and batch after the entry. */
  balanceQuantity: number;
  balanceValue: Money;
}

interface Layer {
  quantity: number;
  value: Money;
  /** The document that brought it in (`PurchaseReceipt:PREC-1001`). */
  source?: string;
}

interface KeyState {
  quantity: number;
  value: Money;
  layers: Layer[];
}

/** A part of a line's quantity, by the document that brought it in. */
export interface LotPart {
  source: string;
  quantity: number;
}

const parseLots = (value: unknown): LotPart[] | undefined => {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(String(value)) as LotPart[];
    return Array.isArray(parsed) && parsed.length ? parsed : undefined;
  } catch {
    return undefined;
  }
};

const sourceOf = (referenceType: string, referenceName: string) =>
  `${referenceType}:${referenceName}`;

const keyOf = (item: string, location: string, batch?: string | null) =>
  `${item}\u0000${location}\u0000${batch ?? ''}`;

/**
 * Pacioli (#21, lead r11 item 7 condition 1): a batch is projected in
 * posting order. While `withPendingStockEntries` runs, the stock entries of
 * the batch's earlier drafts count as posted (after every posted entry of
 * their date), so a later item's cost is what it will be when the batch
 * reaches it: two shipments of one item crossing a FIFO lot, or a till's
 * tenth sale of an item. Nothing is written. As withPendingForeignRows
 * (models/baseModels/JournalEntry/foreignCurrency.ts) for book rates.
 */
export interface PendingStockEntry {
  date: string;
  item: string;
  location: string;
  batch: string;
  serialNumber: string;
  quantity: number;
  /** Signed like the quantity. */
  value: Money;
  referenceType: string;
  referenceName: string;
  lot: string;
  lots?: LotPart[];
}

const pendingStock = new WeakMap<Fyo, PendingStockEntry[]>();

/** Runs `fn` with `entries` counted in every stock read of `fyo`. */
export async function withPendingStockEntries<T>(
  fyo: Fyo,
  entries: PendingStockEntry[],
  fn: () => Promise<T>
): Promise<T> {
  const before = pendingStock.get(fyo);
  pendingStock.set(fyo, entries);
  try {
    return await fn();
  } finally {
    if (before) {
      pendingStock.set(fyo, before);
    } else {
      pendingStock.delete(fyo);
    }
  }
}

/**
 * The stock entries a stock draft would write (Shipment, PurchaseReceipt,
 * StockMovement), valued as it would post now (within any projection);
 * none for another document.
 */
export async function pendingStockEntriesOf(
  doc: Doc
): Promise<PendingStockEntry[]> {
  const getLines = (
    doc as unknown as { _getTransferDetails?: () => TransferLine[] }
  )._getTransferDetails;
  if (
    ![
      ModelNameEnum.Shipment,
      ModelNameEnum.PurchaseReceipt,
      ModelNameEnum.StockMovement,
    ].includes(doc.schemaName as ModelNameEnum) ||
    typeof getLines !== 'function'
  ) {
    return [];
  }
  const lines = getLines.call(doc);
  const values = await documentLineValues(doc, lines);
  const date =
    storedCalendarDate(doc.date as Date | string) ??
    (toCalendarDate(new Date()) as string);
  const out: PendingStockEntry[] = [];
  const zero = doc.fyo.pesa(0);
  for (const [i, line] of lines.entries()) {
    const v = values[i];
    const q = Number(line.quantity ?? 0);
    const base = {
      date,
      item: line.item,
      batch: line.batch ?? '',
      serialNumber: line.serialNumber ?? '',
      referenceType: doc.schemaName,
      referenceName: String(doc.name ?? ''),
    };
    if (line.fromLocation && q) {
      out.push({
        ...base,
        location: line.fromLocation,
        quantity: -q,
        value: -q < 0 ? (v.out ?? zero).neg() : v.in ?? zero,
        lot: '',
        ...(-q > 0 && v.lots?.length ? { lots: v.lots } : {}),
      });
    }
    if (line.toLocation && q) {
      out.push({
        ...base,
        location: line.toLocation,
        quantity: q,
        value: q > 0 ? v.in ?? zero : (v.out ?? zero).neg(),
        lot: q < 0 ? v.lot ?? '' : '',
      });
    }
  }
  return out;
}

/** The live stock ledger entries, in valuation order. */
async function rawEntries(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: [
      'name',
      'date',
      'item',
      'location',
      'batch',
      'serialNumber',
      'quantity',
      'rate',
      'value',
      'referenceType',
      'referenceName',
      'lot',
      'lots',
      'created',
    ],
    orderBy: ['date', 'created', 'name'],
    order: 'asc',
  })) as Record<string, unknown>[];
  // A batch's earlier drafts (withPendingStockEntries), after the posted
  // entries of their date.
  for (const [n, e] of (pendingStock.get(fyo) ?? []).entries()) {
    rows.push({
      name: `pending:${e.referenceType}:${e.referenceName}:${n}`,
      date: e.date,
      item: e.item,
      location: e.location,
      batch: e.batch,
      serialNumber: e.serialNumber,
      quantity: e.quantity,
      rate: null,
      value: e.value.store,
      referenceType: e.referenceType,
      referenceName: e.referenceName,
      lot: e.lot,
      lots: e.lots ? JSON.stringify(e.lots) : null,
    });
  }
  const day = (d: unknown) => storedCalendarDate(d as string) ?? '';
  return rows
    .map((r, i) => ({ r, i, d: day(r.date) }))
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.i - b.i))
    .map(
      ({ r, d }) =>
        ({ ...r, calendarDate: d } as Record<string, unknown> & {
          calendarDate: string;
        })
    );
}

class Valuer {
  fyo: Fyo;
  method: ValuationMethod;
  decimals: number;
  states = new Map<string, KeyState>();

  constructor(fyo: Fyo) {
    this.fyo = fyo;
    this.method = valuationMethodOf(fyo);
    this.decimals = decimalsOf(fyo);
  }

  round(v: Money) {
    return roundHalfAwayFromZero(v, this.decimals);
  }

  state(key: string): KeyState {
    let s = this.states.get(key);
    if (!s) {
      s = { quantity: 0, value: this.fyo.pesa(0), layers: [] };
      this.states.set(key, s);
    }
    return s;
  }

  /** The cost of taking `quantity` out, by the method (not applied). */
  cost(key: string, quantity: number): Money {
    const s = this.state(key);
    const zero = this.fyo.pesa(0);
    if (quantity <= 0 || s.quantity <= 0) {
      return zero;
    }
    if (quantity >= s.quantity) {
      // All that is left: exactly its value (more is not available; the
      // stock manager refuses it).
      return s.value;
    }
    if (this.method === ValuationMethod.MovingAverage) {
      return this.round(s.value.mul(String(quantity)).div(String(s.quantity)));
    }
    let left = quantity;
    let total = zero;
    for (const l of s.layers) {
      if (left <= 0) break;
      const take = Math.min(left, l.quantity);
      total = total.add(
        take === l.quantity
          ? l.value
          : l.value.mul(String(take)).div(String(l.quantity))
      );
      left -= take;
    }
    return this.round(total);
  }

  /** The units left in a lot (a receipt's layer) of this key. */
  lotLeft(key: string, lot: string): number {
    return this.state(key)
      .layers.filter((l) => l.source === lot)
      .reduce((a, l) => a + l.quantity, 0);
  }

  /**
   * Apply an entry with its (signed) value. An inward entry is a layer
   * from `source`; an outward one takes from the head, or from `lot`'s
   * layers first (a linked purchase return, lead r10 item 1).
   */
  apply(
    key: string,
    quantity: number,
    value: Money,
    opts: { source?: string; lot?: string; lots?: LotPart[] } = {}
  ): LotPart[] {
    const s = this.state(key);
    const taken: LotPart[] = [];
    if (quantity > 0) {
      // Lead r12 item 2: units back into the lots they were taken from
      // (a customer return), its value split by quantity; the rest (none
      // recorded) is a layer of this document.
      let rest = quantity;
      let restValue = value;
      const parts = (opts.lots ?? []).filter((l) => l.quantity > 0);
      for (const [i, l] of parts.entries()) {
        const q = Math.min(l.quantity, rest);
        if (q <= 0) break;
        const last = i === parts.length - 1 && q === rest;
        const part = last
          ? restValue
          : this.round(value.mul(String(q)).div(String(quantity)));
        s.layers.push({ quantity: q, value: part, source: l.source });
        rest -= q;
        restValue = restValue.sub(part);
      }
      if (rest > 0) {
        s.layers.push({
          quantity: rest,
          value: restValue,
          source: opts.source,
        });
      }
    } else if (quantity < 0) {
      let left = -quantity;
      let removed = this.fyo.pesa(0);
      const order = opts.lot
        ? [
            ...s.layers.filter((l) => l.source === opts.lot),
            ...s.layers.filter((l) => l.source !== opts.lot),
          ]
        : [...s.layers];
      let last: Layer | undefined;
      for (const l of order) {
        if (left <= 0) break;
        const take = Math.min(left, l.quantity);
        const part =
          take === l.quantity
            ? l.value
            : l.value.mul(String(take)).div(String(l.quantity));
        l.quantity -= take;
        l.value = l.value.sub(part);
        removed = removed.add(part);
        left -= take;
        last = l;
        if (take > 0 && l.source) {
          const t = taken.find((x) => x.source === l.source);
          if (t) t.quantity += take;
          else taken.push({ source: l.source, quantity: take });
        }
      }
      // The layers carry what the stored value took, so they keep adding
      // up to the balance value: the difference stays with the layer taken
      // from (the head, or the lot) while it has units, else the head.
      const kept = s.layers.filter((l) => l.quantity > 0);
      const diff = removed.add(value);
      if (!diff.isZero() && kept.length) {
        const to = last && last.quantity > 0 ? last : kept[0];
        to.value = to.value.add(diff);
      }
      s.layers = kept;
    }
    s.quantity += quantity;
    s.value = s.value.add(value);
    if (s.quantity === 0 && s.layers.length === 0) {
      s.layers = [];
    }
    return taken;
  }
}

/**
 * Every live stock ledger entry to `toDate` (or all), valued, with the
 * balance of its item, location and batch after it.
 */
export async function valuedEntries(
  fyo: Fyo,
  toDate = '9999-12-31'
): Promise<ValuedEntry[]> {
  const v = new Valuer(fyo);
  const out: ValuedEntry[] = [];
  for (const r of await rawEntries(fyo)) {
    if (r.calendarDate > toDate) break;
    const item = String(r.item);
    const location = String(r.location);
    const batch = (r.batch as string) || '';
    const quantity = Number(r.quantity);
    const key = keyOf(item, location, batch);
    let value: Money;
    if (r.value !== null && r.value !== undefined && r.value !== '') {
      value = fyo.pesa(String(r.value));
    } else if (quantity > 0) {
      value = v.round(fyo.pesa(String(r.rate ?? 0)).mul(String(quantity)));
    } else {
      value = v.cost(key, -quantity).neg();
    }
    const lot = (r.lot as string) || '';
    const lots = quantity > 0 ? parseLots(r.lots) : undefined;
    v.apply(key, quantity, value, {
      source: sourceOf(String(r.referenceType), String(r.referenceName)),
      lot: lot ? sourceOf(ModelNameEnum.PurchaseReceipt, lot) : undefined,
      lots,
    });
    const s = v.state(key);
    out.push({
      name: String(r.name),
      date: r.calendarDate,
      item,
      location,
      batch,
      serialNumber: (r.serialNumber as string) || '',
      quantity,
      value,
      referenceType: String(r.referenceType),
      referenceName: String(r.referenceName),
      lot,
      ...(lots ? { lots } : {}),
      balanceQuantity: s.quantity,
      balanceValue: s.value,
    });
  }
  return out;
}

export interface TransferLine {
  item: string;
  rate?: Money;
  quantity: number;
  batch?: string;
  serialNumber?: string;
  fromLocation?: string;
  toLocation?: string;
  isReturn?: boolean;
}

/** Each line's value out of its "from" side and into its "to" side. */
export interface LineValues {
  out: Money | null;
  in: Money | null;
  /** A linked purchase return's receipt (stored on its entry as `lot`). */
  lot?: string | null;
  /**
   * Lead r12 item 2: a shipment's outward line records the lots (sources)
   * it took; a customer return linked to it puts its units back into those
   * lots (stored on the entry as `lots`, JSON).
   */
  lots?: LotPart[] | null;
}

/**
 * The values a document's lines will post, by the rule above, as at its
 * calendar date: the stock ledger replayed to that date (its own entries,
 * if any, left out), then its lines in order.
 */
export async function documentLineValues(
  doc: Doc,
  lines: TransferLine[]
): Promise<LineValues[]> {
  const fyo = doc.fyo;
  const v = new Valuer(fyo);
  const date =
    storedCalendarDate(doc.date as Date | string) ??
    (toCalendarDate(new Date()) as string);
  for (const e of await valuedEntries(fyo, date)) {
    if (e.referenceType === doc.schemaName && e.referenceName === doc.name) {
      continue;
    }
    v.apply(keyOf(e.item, e.location, e.batch), e.quantity, e.value, {
      source: sourceOf(e.referenceType, e.referenceName),
      lot: e.lot ? sourceOf(ModelNameEnum.PurchaseReceipt, e.lot) : undefined,
      lots: e.lots,
    });
  }

  const returnedCost = await returnedUnitCosts(doc);
  // Lead r12 item 2: a customer return's units go back into the lots its
  // shipment took (what earlier returns haven't put back yet).
  const shipmentLots = await returnedShipmentLots(doc);
  const isShipment = doc.schemaName === ModelNameEnum.Shipment && !doc.isReturn;
  const receiptRates = await returnedReceiptRates(doc);
  // Per receipt item (and batch): units returned against the receipt
  // already, and by this document's earlier lines (moving average).
  const returning = await earlierReturnsOf(doc);
  const ownSource = sourceOf(doc.schemaName, String(doc.name ?? ''));
  const zero = fyo.pesa(0);
  const manufacture = doc.movementType === 'Manufacture';
  const out: LineValues[] = [];
  for (const [index, line] of lines.entries()) {
    const q = Number(line.quantity ?? 0);
    const value: LineValues = { out: null, in: null };
    // A side's entry quantity: −q from, +q to (a return's q is negative).
    if (line.fromLocation) {
      const qty = -q;
      const key = keyOf(line.item, line.fromLocation, line.batch);
      if (qty < 0) {
        const cost = v.cost(key, -qty);
        const taken = v.apply(key, qty, cost.neg());
        value.out = cost;
        if (isShipment && taken.length) value.lots = taken;
      } else if (qty > 0) {
        const inValue = inwardValue(line, qty);
        const back = takeLots(shipmentLots.get(key), qty);
        v.apply(key, qty, inValue, { source: ownSource, lots: back });
        value.in = inValue;
        if (back.length) value.lots = back;
      }
    }
    if (line.toLocation) {
      const qty = q;
      const key = keyOf(line.item, line.toLocation, line.batch);
      const rate = receiptRates.get(`${line.item}\u0000${line.batch ?? ''}`);
      if (qty > 0) {
        const inValue =
          line.fromLocation && value.out ? value.out : inwardValue(line, qty);
        v.apply(key, qty, inValue, { source: ownSource });
        value.in = inValue;
      } else if (qty < 0 && rate) {
        // Pacioli (lead r10 item 1): a purchase return linked to its
        // receipt reverses it, at the receipt's rate, out of that
        // receipt's lot; refused when the lot has fewer units left.
        const lot = sourceOf(ModelNameEnum.PurchaseReceipt, rate.receipt);
        const rateKey = `${line.item}\u0000${line.batch ?? ''}`;
        if (v.method === ValuationMethod.MovingAverage) {
          // Lead r11 decision 2 (ERPNext's check): up to the receipt's
          // quantity less its earlier returns; what's in stock at the
          // location is the stock manager's check. "Oldest first" is FIFO's.
          const left = rate.received - (returning.get(rateKey) ?? 0);
          if (left < -qty) {
            throw new ValidationError(
              `Row ${index + 1}: ${rate.receipt} has ${left} of ${
                line.item
              } left to return (${-qty} returned): ${rate.received} received, ${
                rate.received - left
              } returned already.`
            );
          }
          // verifier-2 r35 item 1: at the receipt's rate it must not take
          // more value than the location holds, or the stock goes negative
          // (a credit at zero quantity) and the next issue breaks the tie.
          const returned = v.round(rate.rate.mul(String(-qty)));
          const onHand = v.state(key).value;
          if (returned.gt(onHand)) {
            const fmt = (m: Money) => fyo.format(m, 'Currency');
            throw new ValidationError(
              `Row ${index + 1}: ${-qty} of ${line.item} at ${
                rate.receipt
              }'s rate is ${fmt(returned)}, more than the ${fmt(
                onHand
              )} of stock at ${
                line.toLocation
              } on ${date} (moving average): the stock left was issued at a lower average. Return fewer, or record the difference with the supplier's debit note.`
            );
          }
        } else {
          const left = v.lotLeft(key, lot);
          if (left < -qty) {
            // Lead r11 decision 1 / r12 item 2: a customer return puts its
            // units back into its shipment's lots; one of a shipment posted
            // before lots were recorded can't, and the message says so.
            const customerReturned = v
              .state(key)
              .layers.filter(
                (l) =>
                  l.quantity > 0 &&
                  l.source?.startsWith(`${ModelNameEnum.Shipment}:`)
              )
              .reduce((a, l) => a + l.quantity, 0);
            throw new ValidationError(
              `Row ${index + 1}: ${rate.receipt} has ${left} of ${
                line.item
              } left to return (${-qty} returned); the rest has been issued or returned already.${
                customerReturned
                  ? ` ${customerReturned} that customers returned are in stock, but they came back against a shipment posted before its lots were recorded, so they can't be sent back against the original receipt.`
                  : ''
              }`
            );
          }
        }
        returning.set(rateKey, (returning.get(rateKey) ?? 0) - qty);
        const cost = v.round(rate.rate.mul(String(-qty)));
        v.apply(key, qty, cost.neg(), { lot });
        value.out = cost;
        value.lot = rate.receipt;
      } else if (qty < 0) {
        const cost = v.cost(key, -qty);
        v.apply(key, qty, cost.neg());
        value.out = cost;
      }
    }
    out.push(value);
  }

  if (manufacture) {
    // Produced lines (a "to" side only) take the consumed lines' cost.
    const consumed = out
      .filter((_, i) => lines[i].fromLocation && !lines[i].toLocation)
      .reduce((a, x) => a.add(x.out ?? zero), zero);
    const produced = lines
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.toLocation && !l.fromLocation);
    const weights = produced.map(({ l }) =>
      v.round((l.rate ?? zero).mul(String(l.quantity ?? 0)))
    );
    const weightTotal = weights.reduce((a, w) => a.add(w), zero);
    let given = zero;
    produced.forEach(({ i }, j) => {
      const share =
        j === produced.length - 1
          ? consumed.sub(given)
          : weightTotal.isZero()
          ? v.round(consumed.div(String(produced.length)))
          : v.round(consumed.mul(weights[j].float).div(weightTotal.float));
      given = given.add(share);
      out[i].in = share;
    });
  }
  return out;

  function inwardValue(line: TransferLine, qty: number): Money {
    const unit = returnedCost.get(`${line.item}\u0000${line.batch ?? ''}`);
    if (doc.isReturn && unit) {
      return v.round(unit.mul(String(qty)));
    }
    return v.round((line.rate ?? zero).mul(String(qty)));
  }
}

/**
 * Pacioli (lead r10 item 1): a purchase return linked to its receipt goes
 * out at that receipt's rate per item (and batch): its lines' rate when
 * they agree, else their value over their quantity. From the receipt's
 * stored entries (inward), their rate for one posted before values were
 * stored.
 */
async function returnedReceiptRates(
  doc: Doc
): Promise<Map<string, { receipt: string; rate: Money; received: number }>> {
  const out = new Map<
    string,
    { receipt: string; rate: Money; received: number }
  >();
  if (
    doc.schemaName !== ModelNameEnum.PurchaseReceipt ||
    !doc.isReturn ||
    !doc.returnAgainst
  ) {
    return out;
  }
  const receipt = String(doc.returnAgainst);
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity', 'rate', 'value'],
    filters: {
      referenceType: ModelNameEnum.PurchaseReceipt,
      referenceName: receipt,
    },
  })) as Record<string, unknown>[];
  const by = new Map<string, { q: number; v: Money; rates: Set<string> }>();
  for (const r of rows) {
    const q = Number(r.quantity);
    if (!(q > 0)) continue;
    const k = `${String(r.item)}\u0000${(r.batch as string) || ''}`;
    const rate = doc.fyo.pesa(String(r.rate ?? 0));
    const value =
      r.value === null || r.value === undefined || r.value === ''
        ? rate.mul(String(q))
        : doc.fyo.pesa(String(r.value));
    const s = by.get(k) ?? { q: 0, v: doc.fyo.pesa(0), rates: new Set() };
    s.q += q;
    s.v = s.v.add(value);
    s.rates.add(rate.store);
    by.set(k, s);
  }
  for (const [k, s] of by) {
    const rate =
      s.rates.size === 1 ? doc.fyo.pesa([...s.rates][0]) : s.v.div(String(s.q));
    out.set(k, { receipt, rate, received: s.q });
  }
  return out;
}

/**
 * Units of a purchase return's receipt (per item and batch) returned
 * against it by other posted returns: their stock entries.
 */
async function earlierReturnsOf(doc: Doc): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (
    doc.schemaName !== ModelNameEnum.PurchaseReceipt ||
    !doc.isReturn ||
    !doc.returnAgainst
  ) {
    return out;
  }
  const others = (
    (await doc.fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
      fields: ['name'],
      filters: {
        returnAgainst: String(doc.returnAgainst),
        submitted: true,
        cancelled: false,
      },
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .filter((n) => n !== doc.name);
  if (!others.length) return out;
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity'],
    filters: {
      referenceType: ModelNameEnum.PurchaseReceipt,
      referenceName: ['in', others],
    },
  })) as Record<string, unknown>[];
  for (const r of rows) {
    const k = `${String(r.item)}\u0000${(r.batch as string) || ''}`;
    out.set(k, (out.get(k) ?? 0) - Number(r.quantity));
  }
  return out;
}

/** Up to `quantity` from `lots` (taken in order; what is taken is removed). */
function takeLots(lots: LotPart[] | undefined, quantity: number): LotPart[] {
  const out: LotPart[] = [];
  let rest = quantity;
  for (const l of lots ?? []) {
    if (rest <= 0) break;
    const q = Math.min(l.quantity, rest);
    if (q <= 0) continue;
    out.push({ source: l.source, quantity: q });
    l.quantity -= q;
    rest -= q;
  }
  return out;
}

/**
 * Lead r12 item 2: the lots a returned shipment took (its entries' `lots`,
 * per item, location and batch), less what its other posted returns put
 * back. Empty for anything but a customer return of a shipment that
 * recorded them (shipments posted before r12 didn't).
 */
async function returnedShipmentLots(doc: Doc): Promise<Map<string, LotPart[]>> {
  const out = new Map<string, LotPart[]>();
  if (
    doc.schemaName !== ModelNameEnum.Shipment ||
    !doc.isReturn ||
    !doc.returnAgainst
  ) {
    return out;
  }
  const fyo = doc.fyo;
  const rowsOf = async (names: string[]) =>
    names.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
          fields: ['item', 'location', 'batch', 'lots'],
          filters: {
            referenceType: ModelNameEnum.Shipment,
            referenceName: ['in', names],
          },
        })) as Record<string, unknown>[])
      : [];
  for (const r of await rowsOf([String(doc.returnAgainst)])) {
    const key = keyOf(String(r.item), String(r.location), r.batch as string);
    const list = out.get(key) ?? [];
    for (const l of parseLots(r.lots) ?? []) {
      const t = list.find((x) => x.source === l.source);
      if (t) t.quantity += l.quantity;
      else list.push({ ...l });
    }
    out.set(key, list);
  }
  // A return undoes its shipment from the most recent take: the lots it
  // took last are put back first.
  for (const list of out.values()) list.reverse();
  if (!out.size) return out;
  const others = (
    (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
      fields: ['name'],
      filters: {
        returnAgainst: String(doc.returnAgainst),
        submitted: true,
        cancelled: false,
      },
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .filter((n) => n !== doc.name);
  for (const r of await rowsOf(others)) {
    const key = keyOf(String(r.item), String(r.location), r.batch as string);
    const list = out.get(key);
    for (const l of parseLots(r.lots) ?? []) {
      const t = list?.find((x) => x.source === l.source);
      if (t) t.quantity = Math.max(0, t.quantity - l.quantity);
    }
  }
  return out;
}

/**
 * A shipment return's goods come back at the returned shipment's cost per
 * unit (its stored values; none for one posted before the rule).
 */
async function returnedUnitCosts(doc: Doc): Promise<Map<string, Money>> {
  const out = new Map<string, Money>();
  if (!doc.isReturn || !doc.returnAgainst) {
    return out;
  }
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity', 'value'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: String(doc.returnAgainst),
    },
  })) as Record<string, unknown>[];
  const sums = new Map<string, { q: number; v: Money }>();
  for (const r of rows) {
    if (r.value === null || r.value === undefined || r.value === '') continue;
    const k = `${String(r.item)}\u0000${(r.batch as string) || ''}`;
    const s = sums.get(k) ?? { q: 0, v: doc.fyo.pesa(0) };
    s.q += Math.abs(Number(r.quantity));
    s.v = s.v.add(doc.fyo.pesa(String(r.value)).abs());
    sums.set(k, s);
  }
  for (const [k, s] of sums) {
    if (s.q > 0) out.set(k, s.v.div(String(s.q)));
  }
  return out;
}

/** The values this document's own stored entries hold, per line side. */
export async function postedEntryValues(doc: Doc): Promise<{
  inward: Money;
  outward: Money;
  complete: boolean;
}> {
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['quantity', 'value'],
    filters: { referenceType: doc.schemaName, referenceName: String(doc.name) },
  })) as Record<string, unknown>[];
  let inward = doc.fyo.pesa(0);
  let outward = doc.fyo.pesa(0);
  let complete = rows.length > 0;
  for (const r of rows) {
    if (r.value === null || r.value === undefined || r.value === '') {
      complete = false;
      continue;
    }
    const value = doc.fyo.pesa(String(r.value));
    if (Number(r.quantity) > 0) inward = inward.add(value);
    else outward = outward.add(value.neg());
  }
  return { inward, outward, complete };
}

export interface LaterEntry {
  date: string;
  quantity: number;
  referenceType: string;
  referenceName: string;
}

/**
 * Pacioli (#18, r7 item 4; verifier-2 r21): the quantity of an item at a
 * location (and batch) by calendar date in the company's time zone: on or
 * before `date` (entries of that day already posted count, posting order),
 * and the later entries in order (calendar date, then posting order), so a
 * back-dated outward entry can be checked against the running balance at
 * every later date, not only the net of them.
 */
export async function stockQuantityAround(
  fyo: Fyo,
  input: { item: string; location: string; batch?: string; date: string }
): Promise<{ before: number; after: number | null; later: LaterEntry[] }> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['date', 'quantity', 'batch', 'referenceType', 'referenceName'],
    filters: { item: input.item, location: input.location },
    orderBy: ['date', 'created', 'name'],
    order: 'asc',
  })) as {
    date: string;
    quantity: number;
    batch?: string | null;
    referenceType: string;
    referenceName: string;
  }[];
  let before = 0;
  let after: number | null = null;
  const later: (LaterEntry & { i: number })[] = [];
  rows.forEach((r, i) => {
    if (input.batch && (r.batch || '') !== input.batch) return;
    const d = storedCalendarDate(r.date) ?? '';
    if (d <= input.date) {
      before += Number(r.quantity);
    } else {
      after = (after ?? 0) + Number(r.quantity);
      later.push({
        i,
        date: d,
        quantity: Number(r.quantity),
        referenceType: r.referenceType,
        referenceName: r.referenceName,
      });
    }
  });
  later.sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.i - b.i
  );
  return {
    before,
    after,
    later: later.map((e) => ({
      date: e.date,
      quantity: e.quantity,
      referenceType: e.referenceType,
      referenceName: e.referenceName,
    })),
  };
}

/**
 * Pacioli (#18, verifier-2 r20): what a stock document will post, as the
 * approval signs it: the rows its getPosting() builds (account, debit,
 * credit), merged per account and side, sorted. Kept on the document as
 * `postingPreview` (a read-only formula, so a save and request_approval's
 * projection both refresh it); a valuation or an account that changes after
 * approval changes it, and the gate finds the approval stale.
 */
export async function postingPreviewOf(doc: {
  getPosting(): Promise<{
    entries: { account?: string; debit?: Money; credit?: Money }[];
  } | null>;
  fyo: Fyo;
}): Promise<string> {
  const posting = await doc.getPosting();
  const rows = new Map<
    string,
    { account: string; debit: Money; credit: Money }
  >();
  for (const e of posting?.entries ?? []) {
    const account = String(e.account ?? '');
    const r = rows.get(account) ?? {
      account,
      debit: doc.fyo.pesa(0),
      credit: doc.fyo.pesa(0),
    };
    r.debit = r.debit.add(e.debit ?? 0);
    r.credit = r.credit.add(e.credit ?? 0);
    rows.set(account, r);
  }
  const d = decimalsOf(doc.fyo);
  return JSON.stringify(
    [...rows.values()]
      .sort((a, b) =>
        a.account < b.account ? -1 : a.account > b.account ? 1 : 0
      )
      .map((r) => ({
        account: r.account,
        debit: r.debit.round(d),
        credit: r.credit.round(d),
      }))
  );
}
