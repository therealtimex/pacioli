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
 * or a receipt a "from" (before v0.4.29), and they explain all of it. Such a
 * movement moved the goods, and the accounts took them out or in. With another
 * difference beside it, or where two kinds cancel out: at the year's end, as
 * the accountant can have corrected it by then.
 *
 * Read-only: information. It changes no figure and not `ready`. A value in
 * the stock isn't put right by a journal entry: the stock would keep it.
 */
import type { Fyo } from 'fyo';
import { customerReturnsWrongWay } from 'models/inventory/customerReturnsWrongWay';
import { getPeriodLock } from 'models/closing/periodLock';
import { companyTodaySync } from 'models/companyTimeZone';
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
import { madeThatStays } from 'models/inventory/madeStays';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { getCurrencyMinorUnit } from 'utils/currency';
import { companyCurrency } from './helpers';
import { amountIn, dayWords, joinWords } from './lateBills';
import { moneyToString } from './money';
import { inParts } from './salesAcrossPeriods';
import { STOCK_OFF_WORDS as W } from './stockOffValueWords';
import type { StockOffRow, StockOffRows, StockOffValue } from './viewTypes';

const { AccountingLedgerEntry, StockLedgerEntry } = ModelNameEnum;
/** Names in a sentence; the list has them all. */
const NAMED = 5;
const LAST_DAY = '9999-12-31';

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
  const { lockDate } = await getPeriodLock(fyo);
  const isClosed = !!lockDate && lockDate >= toDate;
  const kinds = [off.noGoods, off.noGoodsBelow, off.belowNothing];
  const hasValue = kinds.some(Boolean);
  const some = kinds.reduce((a, k) => a + (k?.leftSinceCount ?? 0), 0);
  const now = kinds.flatMap((k) =>
    (k?.rows ?? []).flatMap((r) => (r.leftSince ? [r.leftSince] : []))
  );
  // Said only when it holds for every one of these lines.
  const isNoneNow =
    now.length === some &&
    now.every((n) => !n.quantity && fyo.pesa(n.value).isZero());
  const areAll = some === kinds.reduce((a, k) => a + (k?.count ?? 0), 0);
  const wayOut = isClosed ? W.wayOutClosed : W.wayOut;
  const ask = isClosed ? W.askClosed : atYearEnd ? W.ask : W.askMonth;
  return {
    date: toDate,
    currency: companyCurrency(fyo),
    ...off,
    ...(apart ? { notInAccounts: apart } : {}),
    ask: hasValue ? joinWords([ask, W.notEntryAlone]) : ask,
    ...(some
      ? {
          leftSinceWords: joinWords([
            fillReturnWords(W.leftSince, { date: dayWords(toDate) }),
            ...(isNoneNow ? [W.leftNothing] : []),
          ]),
        }
      : {}),
    // Where goods left since, the two documents would do harm.
    ...(hasValue && !areAll
      ? { wayOut: some ? joinWords([W.otherLines, wayOut]) : wayOut }
      : {}),
  };
}

const smallestUnit = (fyo: Fyo) =>
  10 ** -(getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2);

const keyOf = (r: { item: string; location: string; batch: string }) =>
  [r.item, r.location, r.batch].join('\u0000');

/**
 * What left a place after `toDate` (sold, used, sent back or moved), with
 * what is there now. All or part of a wrong value left with it, so entering
 * the way out for `toDate` as well would take it out twice. A return that
 * came back since doesn't undo that: the accountant looks at it.
 */
async function leftSince(
  fyo: Fyo,
  toDate: string
): Promise<Map<string, StockOffRow['leftSince']>> {
  const today = companyTodaySync(fyo);
  const all = await stockLedger(fyo, { toDate: LAST_DAY });
  const out = new Map<string, number>();
  const now = new Map<string, StockLedgerRow>();
  for (const e of all) {
    const key = keyOf(e);
    now.set(key, e);
    if (e.date > toDate && e.quantity < 0)
      out.set(key, (out.get(key) ?? 0) - e.quantity);
  }
  return new Map(
    [...out].map(([key, units]) => {
      const e = now.get(key) as StockLedgerRow;
      return [
        key,
        {
          units,
          asOf: e.date > today ? e.date : today,
          quantity: e.balanceQuantity,
          value: moneyToString(e.balanceValue),
        },
      ];
    })
  );
}

async function offRows(
  fyo: Fyo,
  toDate: string,
  rows: StockBalanceRow[],
  limit: number
): Promise<Partial<StockOffValue>> {
  const all = rows.filter((r) => r.quantity <= 0 || r.value.isNegative());
  if (!all.length) return {};
  // Issue 480: what a cancelled production left has a notice of its own, and
  // this one's way out would move it to the cost.
  const made = (await madeThatStays(fyo, toDate)).flatMap((m) =>
    m.places.map((p) => ({ ...p, item: m.item }))
  );
  const isMade = (r: StockBalanceRow) => {
    const its = made.filter(
      (m) =>
        m.item === r.item &&
        m.location === r.location &&
        m.batch === (r.batch ?? '')
    );
    const rest = its.reduce((n, m) => n.sub(m.amount), r.value);
    return !r.quantity && !!its.length && rest.abs().lte(smallestUnit(fyo));
  };
  const odd = all.filter((r) => !isMade(r));
  if (!odd.length) return {};
  // The last goods out of a place take all that is left there, rounded
  // (Valuer.cost), so rounding leaves no more than one smallest unit.
  const unit = fyo.pesa(smallestUnit(fyo));
  const isRounding = (r: StockBalanceRow) => r.value.abs().lte(unit);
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
  const inStock = new Map<string, StockBalanceRow[]>();
  for (const r of rows)
    if (r.quantity > 0)
      inStock.set(r.item, [...(inStock.get(r.item) ?? []), r]);
  const elsewhere = (r: StockBalanceRow) =>
    (inStock.get(r.item) ?? [])
      .filter((o) => o.location !== r.location)
      .map((o) => o.location);
  const left =
    kinds.noGoods.length + kinds.noGoodsBelow.length + kinds.belowNothing.length
      ? await leftSince(fyo, toDate)
      : new Map<string, StockOffRow['leftSince']>();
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
    // Fewer than none: a receipt is missing, and nothing is entered for it.
    const since = (r: StockBalanceRow) =>
      kind === 'fewerThanNone' ? undefined : left.get(keyOf(r));
    const moved = its.filter(since).length;
    out[kind] = {
      count: its.length,
      ...(moved ? { leftSinceCount: moved } : {}),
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
          ...(since(r) ? { leftSince: since(r) } : {}),
        };
      }),
      words: fillReturnWords(W[kind], {
        count: String(its.length),
        amount: amountIn(fyo, amount.abs()),
        date: dayWords(toDate),
      }),
    } as StockOffRows;
  }
  return out;
}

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
  const left = difference.sub(explained);
  // A correction by journal entry leaves the movements as they are. So every
  // month only what they explain in full; the rest once a year.
  const isWhole = !isNone(difference) && isNone(left);
  if (!atYearEnd && !isWhole) return null;
  const names = (of: OneWayMovement[]) => {
    const all = [...new Set(of.map((m) => m.name))];
    const some = all.slice(0, NAMED).join(', ');
    return all.length > NAMED ? `${some}, …` : some;
  };
  const vars = { date: dayWords(toDate) };
  const words: HouseholdWords[] = [
    cancelOut
      ? fillReturnWords(W.differNone, vars)
      : fillReturnWords(difference.isNegative() ? W.differLess : W.differ, {
          ...vars,
          difference: amountIn(fyo, difference.abs()),
        }),
  ];
  const steps: HouseholdWords[] = [];
  if (issues.length) {
    words.push(fillReturnWords(W.issues, { names: names(issues) }));
    steps.push(W.issuesSteps);
  }
  if (receipts.length) {
    words.push(fillReturnWords(W.receipts, { names: names(receipts) }));
    steps.push(W.receiptsSteps);
  }
  // Issue 451: Month end names these returns with the same amount and what to do.
  if (!moved.length && (await customerReturnsWrongWay(fyo, toDate))?.isExact) {
    steps.push(W.returnsSteps);
  } else if (!moved.length) {
    words.push(W.unexplained);
    steps.push(W.unexplainedSteps);
  } else {
    steps.push(W.closedFirst);
    if (!isNone(left)) {
      words.push(fillReturnWords(W.left, { left: amountIn(fyo, left.abs()) }));
      steps.push(W.leftSteps);
    }
    if (!isWhole) words.push(W.corrected);
  }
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
    steps: joinWords(steps),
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
