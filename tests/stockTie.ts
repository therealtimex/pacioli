/**
 * Pacioli (#54, lead core-task r63): the stock tie as at a date, from raw
 * rows only, so a spec can check `stockValueTie` (models/inventory/
 * stockReads.ts) against something other than itself.
 *
 * - **Stock:** the sum of `StockLedgerEntry.value` dated on or before the
 *   date, as stored.
 * - **Ledger:** the live (`reverted` false) `AccountingLedgerEntry` debit −
 *   credit, dated on or before the date, on R5's stock accounts
 *   (tests/booksSound.ts `stockAccountsOf`: every Stock-typed account, and
 *   stock in hand with its ancestors), so the close-time rule and this tie
 *   read the same accounts.
 *
 * It reads neither `stockBalance` nor `stockValueTie`, nor the valuation.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { stockAccountsOf } from './booksSound';

type Raw = Record<string, unknown>;

export interface StockTie {
  asOf: string;
  stock: Money;
  ledger: Money;
}

/** The stock tie as at `asOf` (YYYY-MM-DD, inclusive), from raw rows. */
export async function stockTieAsAt(fyo: Fyo, asOf: string): Promise<StockTie> {
  const onOrBefore = (r: Raw) =>
    (storedCalendarDate(String(r.date ?? '')) ?? '') <= asOf;
  const amount = (v: unknown) => fyo.pesa(String(v ?? 0));

  const stock = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['value', 'date'],
    })) as Raw[]
  )
    .filter(onOrBefore)
    .reduce((a, r) => a.add(amount(r.value)), fyo.pesa(0));

  const accounts = await stockAccountsOf(fyo);
  const ledger = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit', 'date'],
      filters: { reverted: false },
    })) as Raw[]
  )
    .filter((r) => accounts.has(String(r.account)) && onOrBefore(r))
    .reduce(
      (a, r) => a.add(amount(r.debit)).sub(amount(r.credit)),
      fyo.pesa(0)
    );

  return { asOf, stock, ledger };
}
