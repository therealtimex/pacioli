/**
 * Pacioli (issue #29): the statement of changes in equity for a period.
 *
 * One column per equity component (models/statements/classification.ts):
 * capital, additional paid-in capital, other equity, retained earnings, and
 * the profit not yet closed into an equity account. The balance sheet
 * carries that profit into equity (profit brought forward + profit for the
 * period), so the columns together are the balance sheet's equity, and each
 * column is the balance sheet's figure for its accounts:
 *
 * - opening: each component's accounts at the day before fromDate (credit −
 *   debit); the profit not yet closed is all income − expense before it;
 *   with an opening entry (entryType "Opening Entry") where the books start
 *   (no live row dated before it), dated in the period, the balances it
 *   starts the books from (#85; lead r111, r112): its rows are the opening,
 *   not owner contributions or other movements of the period; an opening
 *   entry after earlier rows is a movement;
 * - profit for the period: income − expense in the period, closing entries
 *   left out (models/statements/closingEntries.ts), so a closed year shows
 *   its profit, as the profit and loss does;
 * - owner contributions, draws and dividends, other movements: the
 *   period's rows on the component's accounts, by the movement each account
 *   is classified with;
 * - profit closed: the closing entries in the period, which move the profit
 *   not yet closed into retained earnings (or wherever they post);
 * - closing: each component's accounts at toDate, and the profit not yet
 *   closed at toDate.
 *
 * Before a closing entry, the year's profit sits in the profit not yet
 * closed; after it, in retained earnings. Either way the closing balances
 * equal the balance sheet's.
 */
import type { Fyo } from 'fyo';
import {
  COMPONENT_LABELS,
  Classification,
  EQUITY_COMPONENTS,
  EquityComponent,
  EquityMovement,
  loadClassification,
} from 'models/statements/classification';
import {
  ClosingEntry,
  closingEntriesOf,
} from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  bookStartOpenings,
  byChartOrder,
  chartOrderIndex,
  liveRowsUpTo,
  openingEntriesOf,
  opensSpan,
  Span,
} from './ledger';

export const UNCLOSED_PROFIT = 'unclosedProfit';
export type Column = EquityComponent | typeof UNCLOSED_PROFIT;

export const EQUITY_ROWS = [
  'opening',
  'profit',
  'contributions',
  'distributions',
  'other',
  'profitClosed',
  'closing',
] as const;
export type EquityRow = typeof EQUITY_ROWS[number];

export const EQUITY_ROW_LABELS: Record<EquityRow, string> = {
  opening: 'Opening balance',
  profit: 'Profit for the period',
  contributions: 'Owner contributions',
  distributions: 'Draws and dividends',
  other: 'Other movements',
  profitClosed: 'Profit closed to equity',
  closing: 'Closing balance',
};

export const COLUMN_LABELS: Record<Column, string> = {
  ...COMPONENT_LABELS,
  [UNCLOSED_PROFIT]: 'Profit not yet closed',
};

export interface EquityAccountData {
  account: string;
  rootType: string;
  component: EquityComponent;
  movement: EquityMovement;
  source: string | null;
  values: Record<EquityRow, Money>;
}

export interface EquityPeriodData {
  span: Span;
  columns: Column[];
  /** row → column → amount */
  table: Record<EquityRow, Record<Column, Money>>;
  accounts: EquityAccountData[];
  closingEntries: ClosingEntry[];
  /** #85: the opening entries counted in the opening row. */
  openingEntries: string[];
  /** Lead r112: those entries with their dates, by date then name. */
  openingEntryDetails: { entry: string; date: string }[];
}

/** The statement for each span, over one classification. */
export async function changesInEquityData(
  fyo: Fyo,
  spans: Span[]
): Promise<{ classification: Classification; periods: EquityPeriodData[] }> {
  const last = spans.reduce(
    (a, p) => (p.toDate > a ? p.toDate : a),
    spans[0].toDate
  );
  const classification = await loadClassification(fyo);
  const rows = await liveRowsUpTo(fyo, last);
  const closingEntries = await closingEntriesOf(fyo, rows, classification);
  const closing = new Set(closingEntries.map((c) => c.name));
  const opening = await openingEntriesOf(fyo);
  const starts = bookStartOpenings(rows, opening);
  const zero = fyo.pesa(0);
  // #89 S4-2 (r117): accounts in the chart's order, as the statements.
  const order = byChartOrder(await chartOrderIndex(fyo));

  const equityAccounts = [...classification.accounts.values()].filter(
    (a) => a.equity
  );
  // #90: on the US nonprofit pack the columns are the net asset classes
  // (without = retainedEarnings, with = otherEquity, as #89 words them),
  // and the result goes straight into its class's column: a row naming a
  // donor restriction into *with*, any other into *without*. So each
  // column's closing is the balance sheet's net assets of that class, and
  // a year-end close moves nothing between columns.
  const byClass = classification.chart === 'US-Nonprofit';
  // Columns: the components the chart has, then the profit not yet closed.
  const columns: Column[] = byClass
    ? (['retainedEarnings', 'otherEquity'] as Column[])
    : [
        ...EQUITY_COMPONENTS.filter((c) =>
          equityAccounts.some((a) => a.equity!.component === c)
        ),
        UNCLOSED_PROFIT,
      ];
  const classColumn = (r: { donorRestriction?: string | null }): Column =>
    r.donorRestriction ? 'otherEquity' : 'retainedEarnings';

  const periods = spans.map((span): EquityPeriodData => {
    const table = Object.fromEntries(
      EQUITY_ROWS.map((r) => [
        r,
        Object.fromEntries(columns.map((c) => [c, zero])),
      ])
    ) as Record<EquityRow, Record<Column, Money>>;
    const add = (row: EquityRow, col: Column, v: Money) => {
      table[row][col] = table[row][col].add(v);
    };
    const openingUsed = new Map<string, string>();
    const perAccount = new Map<string, Record<EquityRow, Money>>();
    const acc = (name: string) => {
      let v = perAccount.get(name);
      if (!v) {
        v = Object.fromEntries(EQUITY_ROWS.map((r) => [r, zero])) as Record<
          EquityRow,
          Money
        >;
        perAccount.set(name, v);
      }
      return v;
    };

    for (const r of rows) {
      if (r.date > span.toDate) continue;
      const c = classification.accounts.get(r.account);
      const cd = r.credit.sub(r.debit);
      const isPL = c?.rootType === 'Income' || c?.rootType === 'Expense';
      const eq = c?.equity ?? null;
      if (!isPL && !eq) continue;
      const col: Column = byClass
        ? isPL
          ? classColumn(r)
          : eq!.component === 'otherEquity'
          ? 'otherEquity'
          : 'retainedEarnings'
        : isPL
        ? UNCLOSED_PROFIT
        : eq!.component;
      const opens = opensSpan(r, span, opening, starts);
      if (opens) openingUsed.set(r.referenceName, r.date);
      const before = r.date < span.fromDate || opens;
      const isClosing =
        r.referenceType === ModelNameEnum.JournalEntry &&
        closing.has(r.referenceName);
      const row: EquityRow = before
        ? 'opening'
        : isClosing
        ? 'profitClosed'
        : isPL
        ? 'profit'
        : eq!.movement;
      add(row, col, cd);
      add('closing', col, cd);
      if (!isPL) {
        const a = acc(r.account);
        a[row] = a[row].add(cd);
        a.closing = a.closing.add(cd);
      }
    }

    const accounts: EquityAccountData[] = equityAccounts
      .filter((a) => perAccount.has(a.account) || !a.isGroup)
      .map((a) => ({
        account: a.account,
        rootType: a.rootType,
        component: a.equity!.component,
        movement: a.equity!.movement,
        source: a.equity!.source,
        values:
          perAccount.get(a.account) ??
          (Object.fromEntries(EQUITY_ROWS.map((r) => [r, zero])) as Record<
            EquityRow,
            Money
          >),
      }))
      .sort((a, b) => order(a.account, b.account));

    return {
      span,
      columns,
      table,
      accounts,
      closingEntries: closingEntries.filter(
        (e) => e.date >= span.fromDate && e.date <= span.toDate
      ),
      openingEntries: [...openingUsed.keys()].sort(),
      openingEntryDetails: [...openingUsed]
        .map(([entry, date]) => ({ entry, date }))
        .sort((x, y) =>
          x.date === y.date
            ? x.entry.localeCompare(y.entry)
            : x.date.localeCompare(y.date)
        ),
    };
  });
  return { classification, periods };
}
