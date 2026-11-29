/**
 * Pacioli (#18, lead core2-task r7): the stock ledger, the stock balance and
 * the tie between the stock's value and the stock in hand account, as core
 * reads for the agent tools and views.
 *
 * Dates are calendar dates (YYYY-MM-DD) in the company's time zone. Values
 * are in the company currency, rounded to its minor unit.
 *
 * Valuation (for now): Frappe Books' stock ledger computation
 * (reports/inventory/helpers.ts getStockLedgerEntries), whose balance value
 * is the stock queue's. r7 item 4 moves every outward cost to a value
 * computed once and stored on its stock ledger entry; these reads then read
 * it (`valuedEntries` is the one place that changes).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  getRawStockLedgerEntries,
  getStockLedgerEntries,
} from 'reports/inventory/helpers';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { toCalendarDate } from 'utils/dates';
import { ValuationMethod } from './types';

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
}

const decimals = (fyo: Fyo) =>
  getCurrencyMinorUnit(
    (fyo.singles.SystemSettings?.currency as string) || 'USD'
  )?.decimals ?? 2;

export function valuationMethodOf(fyo: Fyo): ValuationMethod {
  return (
    (fyo.singles.InventorySettings?.valuationMethod as ValuationMethod) ??
    ValuationMethod.FIFO
  );
}

/** Every stock ledger entry to `toDate`, in posting order, valued. */
async function valuedEntries(
  fyo: Fyo,
  toDate: string
): Promise<StockLedgerRow[]> {
  const raw = await getRawStockLedgerEntries(fyo);
  const computed = getStockLedgerEntries(raw, valuationMethodOf(fyo));
  const d = decimals(fyo);
  const money = (v: number) => roundHalfAwayFromZero(fyo.pesa(v), d);
  return computed
    .map((c) => ({
      date: toCalendarDate(c.date) ?? '',
      item: c.item,
      location: c.location,
      batch: c.batch,
      serialNumber: c.serialNumber,
      quantity: c.quantity,
      balanceQuantity: c.balanceQuantity,
      valueChange: money(c.valueChange),
      balanceValue: money(c.balanceValue),
      referenceType: c.referenceType,
      referenceName: c.referenceName,
    }))
    .filter((r) => r.date && r.date <= toDate);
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

/** Quantity and value per item, location and batch as at `asOf`. */
export async function stockBalance(
  fyo: Fyo,
  filters: { asOf: string; item?: string; location?: string }
): Promise<{ asOf: string; rows: StockBalanceRow[]; total: Money }> {
  const last = new Map<string, StockLedgerRow>();
  for (const r of await valuedEntries(fyo, filters.asOf)) {
    last.set(`${r.item}\u0000${r.location}\u0000${r.batch}`, r);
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
 * #18: the stock's value (the stock balance as at `asOf`) against the
 * ledger balance of the stock in hand accounts (InventorySettings.stockInHand
 * and every other leaf account of type Stock), as at the same date.
 */
export async function stockValueTie(
  fyo: Fyo,
  asOf: string
): Promise<{
  asOf: string;
  stockValue: Money;
  ledger: Money;
  accounts: { account: string; balance: Money }[];
  difference: Money;
  ties: boolean;
}> {
  const stockValue = (await stockBalance(fyo, { asOf })).total;
  const stockInHand = fyo.singles.InventorySettings?.stockInHand;
  const typed = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountType: 'Stock', isGroup: false },
    })) as { name: string }[]
  ).map((a) => a.name);
  const names = [
    ...new Set([...(stockInHand ? [String(stockInHand)] : []), ...typed]),
  ].sort();
  const accounts = [];
  let ledger = fyo.pesa(0);
  for (const account of names) {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit', 'date'],
      filters: { account, reverted: false },
    })) as { debit: unknown; credit: unknown; date: string }[];
    const balance = rows
      .filter((r) => (toCalendarDate(r.date) ?? '') <= asOf)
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
