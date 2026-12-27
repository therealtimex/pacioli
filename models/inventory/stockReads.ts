/**
 * Pacioli (#18, lead core2-task r7): the stock ledger, the stock balance and
 * the tie between the stock's value and the stock in hand account, as core
 * reads for the agent tools and views.
 *
 * Dates are calendar dates (YYYY-MM-DD) in the company's time zone. Values
 * are in the company currency, rounded to its minor unit.
 *
 * Valuation (r7 item 4): each entry's value is the one stored on it when
 * its document posted (models/inventory/valuation.ts), the same value the
 * document posted to stock in hand; so the tie holds exactly.
 */
import type { Fyo } from 'fyo';
import { Total } from './quantities';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { MovementTypeEnum } from './types';
import { isAverageRest } from './stockOrder';
import { isSwap, valuedEntries as storedValues } from './valuation';

export interface StockLedgerRow {
  date: string;
  item: string;
  location: string;
  batch: string;
  serialNumber: string;
  quantity: number;
  balanceQuantity: number;
  /** The value this entry adds (negative for an outward entry). */
  valueChange: Money;
  /** The value of this item at this location (and batch) after it. */
  balanceValue: Money;
  referenceType: string;
  referenceName: string;
  /** Issue 323: a debit note's entry for units still in stock: how many. */
  noted?: number;
  /** Issue 337: it only moves value between goods of a receipt's lines. */
  moved?: true;
  /** Issue 404: a goods return's difference to the average cost. */
  average?: true;
}

export { valuationMethodOf } from './valuation';

/** Every stock ledger entry to `toDate`, in valuation order, valued. */
async function valuedEntries(
  fyo: Fyo,
  toDate: string
): Promise<StockLedgerRow[]> {
  const notedOf = (e: { quantity: number; lots?: { noted?: number }[] }) =>
    e.quantity ? 0 : (e.lots ?? []).reduce((a, l) => a + (l.noted ?? 0), 0);
  return (await storedValues(fyo, toDate)).map((e) => ({
    date: e.date,
    item: e.item,
    location: e.location,
    batch: e.batch,
    serialNumber: e.serialNumber,
    quantity: e.quantity,
    balanceQuantity: e.balanceQuantity,
    valueChange: e.value,
    balanceValue: e.balanceValue,
    referenceType: e.referenceType,
    referenceName: e.referenceName,
    ...(notedOf(e) ? { noted: notedOf(e) } : {}),
    ...(!e.quantity && isSwap(e.lots) ? { moved: true as const } : {}),
    ...(isAverageRest(e.lots) ? { average: true as const } : {}),
  }));
}

/** The stock ledger between two dates, optionally for an item or location. */
export async function stockLedger(
  fyo: Fyo,
  filters: {
    fromDate?: string;
    toDate: string;
    item?: string;
    location?: string;
  }
): Promise<StockLedgerRow[]> {
  return (await valuedEntries(fyo, filters.toDate)).filter(
    (r) =>
      (!filters.fromDate || r.date >= filters.fromDate) &&
      (!filters.item || r.item === filters.item) &&
      (!filters.location || r.location === filters.location)
  );
}

export interface StockBalanceRow {
  item: string;
  location: string;
  batch: string;
  quantity: number;
  value: Money;
}

/**
 * Quantity and value per item, location and batch as at `asOf`.
 *
 * Pacioli (#21, lead r11 item 6): with `pendingSession`, the quantity is
 * what a till of that session has available: the stock balance less the
 * session's pending shipment drafts (a return's adds back). Their value
 * isn't known until they post, so `value` stays the posted stock's.
 */
export async function stockBalance(
  fyo: Fyo,
  filters: {
    asOf: string;
    item?: string;
    location?: string;
    pendingSession?: string;
  },
  /** stockLedger's to `asOf`, unfiltered, if it was read already. */
  entries?: StockLedgerRow[]
): Promise<{ asOf: string; rows: StockBalanceRow[]; total: Money }> {
  const last = new Map<
    string,
    Pick<StockLedgerRow, 'item' | 'location' | 'batch'> & {
      balanceQuantity: number;
      balanceValue: Money;
    }
  >();
  for (const r of entries ?? (await valuedEntries(fyo, filters.asOf))) {
    last.set(`${r.item}\u0000${r.location}\u0000${r.batch}`, r);
  }
  if (filters.pendingSession) {
    for (const p of await pendingShipmentQuantities(
      fyo,
      filters.pendingSession
    )) {
      const k = `${p.item}\u0000${p.location}\u0000${p.batch}`;
      const r = last.get(k) ?? {
        item: p.item,
        location: p.location,
        batch: p.batch,
        balanceQuantity: 0,
        balanceValue: fyo.pesa(0),
      };
      last.set(k, {
        ...r,
        balanceQuantity: new Total(r.balanceQuantity).add(-p.quantity).value,
      });
    }
  }
  const rows = [...last.values()]
    .filter(
      (r) =>
        (!filters.item || r.item === filters.item) &&
        (!filters.location || r.location === filters.location) &&
        (r.balanceQuantity !== 0 || !r.balanceValue.isZero())
    )
    .map((r) => ({
      item: r.item,
      location: r.location,
      batch: r.batch,
      quantity: r.balanceQuantity,
      value: r.balanceValue,
    }))
    .sort((a, b) =>
      `${a.item}\u0000${a.location}\u0000${a.batch}` <
      `${b.item}\u0000${b.location}\u0000${b.batch}`
        ? -1
        : 1
    );
  return {
    asOf: filters.asOf,
    rows,
    total: rows.reduce((a, r) => a.add(r.value), fyo.pesa(0)),
  };
}

/**
 * The quantities a till session's pending shipment drafts take out, per
 * item, location and batch (a return shipment's are negative: it brings
 * stock back).
 */
async function pendingShipmentQuantities(
  fyo: Fyo,
  session: string
): Promise<
  { item: string; location: string; batch: string; quantity: number }[]
> {
  const drafts = (
    (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
      fields: ['name'],
      filters: { tillSession: session, submitted: false, cancelled: false },
    })) as { name: string }[]
  ).map((r) => r.name);
  if (!drafts.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.ShipmentItem, {
    fields: ['item', 'location', 'batch', 'quantity'],
    filters: { parent: ['in', drafts] },
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    item: String(r.item),
    location: String(r.location ?? ''),
    batch: String(r.batch ?? ''),
    quantity: Number(r.quantity ?? 0),
  }));
}

/**
 * #18: the stock's value (the stock balance as at `asOf`) against the
 * ledger balance of the stock in hand accounts (InventorySettings.stockInHand
 * and every other leaf account of type Stock), as at the same date.
 */
export async function stockValueTie(
  fyo: Fyo,
  asOf: string,
  /** The stock balance's total as at `asOf`, if it was read already. */
  total?: Money
): Promise<{
  asOf: string;
  stockValue: Money;
  ledger: Money;
  accounts: { account: string; balance: Money }[];
  difference: Money;
  ties: boolean;
}> {
  const stockValue = total ?? (await stockBalance(fyo, { asOf })).total;
  const stockInHand = fyo.singles.InventorySettings?.stockInHand;
  const typed = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountType: 'Stock', isGroup: false },
    })) as { name: string }[]
  ).map((a) => a.name);
  // Pacioli (lead r9 item 2): stock in hand moved from a group to an
  // account under it keeps the group's own entries in the tie, so it reads
  // the same before and after: the setting's ancestors with live entries.
  const ancestors: string[] = [];
  for (
    let parent = stockInHand
        ? ((await fyo.getValue(
            ModelNameEnum.Account,
            String(stockInHand),
            'parentAccount'
          )) as string | undefined)
        : undefined,
      depth = 0;
    parent && depth < 100;
    depth++
  ) {
    const live = await fyo.db.count(ModelNameEnum.AccountingLedgerEntry, {
      filters: { account: parent, reverted: false },
    });
    if (live > 0) {
      ancestors.push(parent);
    }
    parent = (await fyo.getValue(
      ModelNameEnum.Account,
      parent,
      'parentAccount'
    )) as string | undefined;
  }
  const names = [
    ...new Set([
      ...(stockInHand ? [String(stockInHand)] : []),
      ...typed,
      ...ancestors,
    ]),
  ].sort();
  const accounts = [];
  let ledger = fyo.pesa(0);
  for (const account of names) {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit', 'date'],
      filters: { account, reverted: false },
    })) as { debit: unknown; credit: unknown; date: string }[];
    const balance = rows
      .filter((r) => (storedCalendarDate(r.date) ?? '') <= asOf)
      .reduce(
        (a, r) =>
          a
            .add(fyo.pesa(String(r.debit ?? 0)))
            .sub(fyo.pesa(String(r.credit ?? 0))),
        fyo.pesa(0)
      );
    accounts.push({ account, balance });
    ledger = ledger.add(balance);
  }
  const difference = stockValue.sub(ledger);
  return {
    asOf,
    stockValue,
    ledger,
    accounts,
    difference,
    ties: difference.isZero(),
  };
}

export interface OneWayMovement {
  name: string;
  date: string;
  movementType: string;
  /** The line's number, from 1. */
  line: number;
  item: string;
  quantity: number;
  fromLocation: string;
  toLocation: string;
}

/**
 * Posted material issues with a "To" location and receipts with a "From" one
 * (issue 193): the goods only moved, while the ledger changed the value of
 * stock in hand, so the tie is off by it. Refused at posting since
 * (StockMovement.assertOneWay); this finds the ones from before.
 */
export async function oneWayMovements(
  fyo: Fyo,
  asOf: string
): Promise<OneWayMovement[]> {
  const posted = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.StockMovement, {
        fields: ['name', 'date', 'movementType'],
        filters: {
          submitted: true,
          cancelled: false,
          movementType: [
            'in',
            [MovementTypeEnum.MaterialIssue, MovementTypeEnum.MaterialReceipt],
          ],
        },
      })) as { name: string; date: string; movementType: string }[]
    ).map((m) => [m.name, m])
  );
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.StockMovementItem, {
    fields: ['parent', 'idx', 'item', 'quantity', 'fromLocation', 'toLocation'],
  })) as Record<string, unknown>[];
  return lines
    .flatMap((line) => {
      const of = posted.get(String(line.parent));
      const date = storedCalendarDate(of?.date) ?? '';
      if (!of || !line.fromLocation || !line.toLocation || date > asOf)
        return [];
      return {
        name: of.name,
        date,
        movementType: of.movementType,
        line: Number(line.idx ?? 0) + 1,
        item: String(line.item),
        quantity: Number(line.quantity ?? 0),
        fromLocation: String(line.fromLocation),
        toLocation: String(line.toLocation),
      };
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.name.localeCompare(b.name) ||
        a.line - b.line
    );
}
