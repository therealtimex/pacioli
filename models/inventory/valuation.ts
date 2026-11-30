/**
 * Pacioli (#18, lead core2-task r7 item 4): one valuation rule everywhere.
 *
 * Every stock ledger entry carries its value (`StockLedgerEntry.value`,
 * signed like its quantity, in the company currency, rounded to its minor
 * unit). It is computed once, when the document posts, and the posting,
 * the stock ledger, the stock balance and the tie all read it:
 *
 * - **An outward entry** (a shipment, a material issue, the "from" side of
 *   a transfer, a manufacture's consumed lines, a purchase return) costs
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
 * Entries posted before this rule have no stored value; they are valued as
 * Frappe Books did (inward at their rate, outward by the method at replay)
 * so the reads go on working for them.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { toCalendarDate } from 'utils/dates';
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
  /** Balance of this item, location and batch after the entry. */
  balanceQuantity: number;
  balanceValue: Money;
}

interface KeyState {
  quantity: number;
  value: Money;
  layers: { quantity: number; value: Money }[];
}

const keyOf = (item: string, location: string, batch?: string | null) =>
  `${item}\u0000${location}\u0000${batch ?? ''}`;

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
      'created',
    ],
    orderBy: ['date', 'created', 'name'],
    order: 'asc',
  })) as Record<string, unknown>[];
  const day = (d: unknown) => toCalendarDate(d as string) ?? '';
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

  /** Apply an entry with its (signed) value. */
  apply(key: string, quantity: number, value: Money) {
    const s = this.state(key);
    if (quantity > 0) {
      s.layers.push({ quantity, value });
    } else if (quantity < 0) {
      let left = -quantity;
      let removed = this.fyo.pesa(0);
      while (left > 0 && s.layers.length) {
        const l = s.layers[0];
        const take = Math.min(left, l.quantity);
        const part =
          take === l.quantity
            ? l.value
            : l.value.mul(String(take)).div(String(l.quantity));
        l.quantity -= take;
        l.value = l.value.sub(part);
        removed = removed.add(part);
        left -= take;
        if (l.quantity <= 0) s.layers.shift();
      }
      // The layers carry what the stored value took, so they keep adding
      // up to the balance value.
      const diff = removed.add(value);
      if (!diff.isZero() && s.layers.length) {
        s.layers[0].value = s.layers[0].value.add(diff);
      }
    }
    s.quantity += quantity;
    s.value = s.value.add(value);
    if (s.quantity === 0 && s.layers.length === 0) {
      s.layers = [];
    }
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
    v.apply(key, quantity, value);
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
    toCalendarDate(doc.date as Date | string) ??
    (toCalendarDate(new Date()) as string);
  for (const e of await valuedEntries(fyo, date)) {
    if (e.referenceType === doc.schemaName && e.referenceName === doc.name) {
      continue;
    }
    v.apply(keyOf(e.item, e.location, e.batch), e.quantity, e.value);
  }

  const returnedCost = await returnedUnitCosts(doc);
  const zero = fyo.pesa(0);
  const manufacture = doc.movementType === 'Manufacture';
  const out: LineValues[] = [];
  for (const line of lines) {
    const q = Number(line.quantity ?? 0);
    const value: LineValues = { out: null, in: null };
    // A side's entry quantity: −q from, +q to (a return's q is negative).
    if (line.fromLocation) {
      const qty = -q;
      const key = keyOf(line.item, line.fromLocation, line.batch);
      if (qty < 0) {
        const cost = v.cost(key, -qty);
        v.apply(key, qty, cost.neg());
        value.out = cost;
      } else if (qty > 0) {
        const inValue = inwardValue(line, qty);
        v.apply(key, qty, inValue);
        value.in = inValue;
      }
    }
    if (line.toLocation) {
      const qty = q;
      const key = keyOf(line.item, line.toLocation, line.batch);
      if (qty > 0) {
        const inValue =
          line.fromLocation && value.out ? value.out : inwardValue(line, qty);
        v.apply(key, qty, inValue);
        value.in = inValue;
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
    const d = toCalendarDate(r.date) ?? '';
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
