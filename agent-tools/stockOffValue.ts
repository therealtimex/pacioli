/**
 * Pacioli (issues 208 and 404): stock that doesn't fit its value, for Month
 * end. At a year's end:
 *
 * - goods with no units left but a value, above and below 0 apart (at average
 *   cost, after goods went back to the supplier at another price);
 * - goods in stock with a value below 0, or with fewer units than none;
 * - a difference between the stock and the stock accounts that nothing
 *   explains, as a question: it can be on purpose.
 *
 * At every month's end: that difference where an issue has a "to" location,
 * or a receipt a "from" (before v0.4.29). It moved the goods, and the accounts
 * took them out or in. It never goes away by itself.
 *
 * Read-only: information. It changes no figure and not `ready`. A value in
 * the stock isn't put right by a journal entry: the stock would keep it.
 */
import type { Fyo } from 'fyo';
import { getPeriodLock } from 'models/closing/periodLock';
import {
  oneWayMovements,
  stockBalance,
  stockLedger,
  stockValueTie,
} from 'models/inventory/stockReads';
import type {
  OneWayMovement,
  StockBalanceRow,
  StockLedgerRow,
} from 'models/inventory/stockReads';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { getCurrencyMinorUnit } from 'utils/currency';
import { companyCurrency } from './helpers';
import { amountIn, ddmmyyyy, joinWords } from './lateBills';
import { moneyToString } from './money';
import { dayOf, inParts } from './salesAcrossPeriods';
import type { Row } from './salesAcrossPeriods';
import { STOCK_OFF_WORDS as W } from './stockOffValueWords';
import type { StockOffRow, StockOffRows, StockOffValue } from './viewTypes';

const { AccountingLedgerEntry, StockLedgerEntry } = ModelNameEnum;
/** Names in a sentence; the list has them all. */
const NAMED = 5;
const keyOf = (r: { item: string; location: string; batch: string }) =>
  [r.item, r.location, r.batch].join('\n');

export async function stockOffValue(
  fyo: Fyo,
  toDate: string,
  atYearEnd: boolean,
  limit = 500
): Promise<StockOffValue | null> {
  const moved = await oneWayMovements(fyo, toDate);
  if (!atYearEnd && !moved.length) return null;
  // Accounts of type Stock can be kept by hand where no goods are counted.
  if (!(await fyo.db.count(StockLedgerEntry, {}))) return null;
  const entries = await stockLedger(fyo, { toDate });
  const { rows, total } = await stockBalance(fyo, { asOf: toDate }, entries);
  const off = atYearEnd ? await offRows(fyo, toDate, rows, limit) : {};
  const apart = await notInAccounts(
    fyo,
    toDate,
    atYearEnd,
    moved,
    { entries, total },
    limit
  );
  if (!Object.keys(off).length && !apart) return null;
  return {
    date: toDate,
    currency: companyCurrency(fyo),
    ...off,
    ...(apart ? { notInAccounts: apart } : {}),
  };
}

const smallestUnit = (fyo: Fyo) =>
  10 ** -(getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2);

async function offRows(
  fyo: Fyo,
  toDate: string,
  rows: StockBalanceRow[],
  limit: number
): Promise<Partial<StockOffValue>> {
  const odd = rows.filter((r) => r.quantity <= 0 || r.value.isNegative());
  if (!odd.length) return {};
  // Rounding can leave a smallest unit for each entry: that isn't named.
  const entries = new Map<string, number>();
  for (const e of await inParts(
    fyo,
    StockLedgerEntry,
    ['item', 'location', 'batch', 'date'],
    'item',
    new Set(odd.map((r) => r.item))
  )) {
    if (dayOf(e) > toDate) continue;
    const key = keyOf(place(e));
    entries.set(key, (entries.get(key) ?? 0) + 1);
  }
  const unit = smallestUnit(fyo);
  const isRounding = (r: StockBalanceRow) =>
    Math.abs(r.value.float) <= unit * (entries.get(keyOf(r)) ?? 1) + unit / 1e3;
  const kinds = {
    noGoods: odd.filter(
      (r) => !r.quantity && !r.value.isNegative() && !isRounding(r)
    ),
    noGoodsBelow: odd.filter(
      (r) => !r.quantity && r.value.isNegative() && !isRounding(r)
    ),
    belowNothing: odd.filter((r) => r.quantity > 0 && !isRounding(r)),
    fewerThanNone: odd.filter((r) => r.quantity < 0),
  };
  const elsewhere = (r: StockBalanceRow) =>
    rows
      .filter(
        (o) => o.item === r.item && o.location !== r.location && o.quantity > 0
      )
      .map((o) => o.location);
  const out: Partial<StockOffValue> = {};
  for (const kind of [
    'noGoods',
    'noGoodsBelow',
    'belowNothing',
    'fewerThanNone',
  ] as const) {
    const its = kinds[kind];
    if (!its.length) continue;
    const amount = its.reduce((a, r) => a.add(r.value), fyo.pesa(0));
    out[kind] = {
      count: its.length,
      amount: moneyToString(amount),
      rows: its.slice(0, limit).map((r): StockOffRow => {
        const places = r.quantity ? [] : [...new Set(elsewhere(r))];
        return {
          item: r.item,
          location: r.location,
          ...(r.batch ? { batch: r.batch } : {}),
          quantity: r.quantity,
          value: moneyToString(r.value),
          ...(places.length ? { elsewhere: places } : {}),
        };
      }),
      words: fillReturnWords(W[kind], {
        count: String(its.length),
        amount: amountIn(fyo, amount.abs()),
        date: ddmmyyyy(toDate),
      }),
    } as StockOffRows;
  }
  if (out.noGoods || out.noGoodsBelow || out.belowNothing) {
    const { lockDate } = await getPeriodLock(fyo);
    out.wayOut = lockDate && lockDate >= toDate ? W.wayOutClosed : W.wayOut;
  }
  return out;
}

const place = (r: Row) => ({
  item: String(r.item ?? ''),
  location: String(r.location ?? ''),
  batch: String(r.batch ?? ''),
});

/** What the stock has and its accounts haven't, with what explains it. */
async function notInAccounts(
  fyo: Fyo,
  toDate: string,
  atYearEnd: boolean,
  moved: OneWayMovement[],
  { entries, total }: { entries: StockLedgerRow[]; total: Money },
  limit: number
): Promise<StockOffValue['notInAccounts'] | null> {
  const { difference, accounts } = await stockValueTie(fyo, toDate, total);
  const unit = fyo.pesa(smallestUnit(fyo));
  const isNone = (m: Money) => m.abs().lte(unit);
  const isIssue = (m: OneWayMovement) => m.movementType === 'MaterialIssue';
  const issues = moved.filter(isIssue);
  const receipts = moved.filter((m) => !isIssue(m));
  const explained = moved.length
    ? await explainedBy(
        fyo,
        entries,
        [...new Set(moved.map((m) => m.name))],
        accounts.map((a) => a.account)
      )
    : fyo.pesa(0);
  const cancelOut =
    isNone(difference) &&
    isNone(explained) &&
    !!issues.length &&
    !!receipts.length;
  if (isNone(difference) && !cancelOut) return null;
  if (!moved.length && !atYearEnd) return null;
  const left = difference.sub(explained);
  const names = (of: OneWayMovement[]) => {
    const all = [...new Set(of.map((m) => m.name))];
    const some = all.slice(0, NAMED).join(', ');
    return all.length > NAMED ? `${some}, …` : some;
  };
  const vars = { date: ddmmyyyy(toDate) };
  const words: HouseholdWords[] = [
    cancelOut
      ? fillReturnWords(W.differNone, vars)
      : fillReturnWords(W.differ, {
          ...vars,
          difference: amountIn(fyo, difference.abs()),
        }),
  ];
  if (issues.length)
    words.push(fillReturnWords(W.issues, { names: names(issues) }));
  if (receipts.length)
    words.push(fillReturnWords(W.receipts, { names: names(receipts) }));
  if (moved.length) {
    words.push(W.closedFirst);
    if (!isNone(left))
      words.push(fillReturnWords(W.left, { left: amountIn(fyo, left.abs()) }));
  } else words.push(W.unexplained);
  return {
    difference: moneyToString(difference),
    ...(moved.length
      ? {
          explained: moneyToString(explained),
          count: moved.length,
          oneWayMovements: moved.slice(0, limit),
        }
      : {}),
    words: joinWords(words),
  };
}

/** What these movements did to the stock, less what they did to its accounts. */
async function explainedBy(
  fyo: Fyo,
  entries: StockLedgerRow[],
  names: string[],
  accounts: string[]
): Promise<Money> {
  const wanted = new Set(names);
  const { StockMovement } = ModelNameEnum;
  let sum = fyo.pesa(0);
  for (const e of entries)
    if (e.referenceType === StockMovement && wanted.has(e.referenceName))
      sum = sum.add(e.valueChange);
  const ofStock = new Set(accounts);
  for (const r of await inParts(
    fyo,
    AccountingLedgerEntry,
    ['account', 'debit', 'credit', 'referenceType'],
    'referenceName',
    names
  )) {
    if (r.referenceType !== StockMovement || !ofStock.has(String(r.account)))
      continue;
    sum = sum
      .sub(fyo.pesa(String(r.debit ?? 0)))
      .add(fyo.pesa(String(r.credit ?? 0)));
  }
  return sum;
}
