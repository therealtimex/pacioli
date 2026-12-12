/**
 * The cash flow statement (issue #28) and the statement of changes in
 * equity (issue #29) for agents: get_cash_flow_statement and
 * get_changes_in_equity, read-only, built on reports/statements/ with the
 * conventions of get_profit_and_loss (statements.ts): calendar days, both
 * ends inclusive; live ledger rows only; exact decimal strings in the
 * company currency; `compare` for a comparative period; `format: "csv"` in
 * fixed columns (*_CSV_COLUMNS, pinned in the tests).
 *
 * The classification both statements use (models/statements/
 * classification.ts) is shown with each report (`basis`), and a company
 * can override it per account with set_statement_classification, a
 * recorded configuration change (no approval: it posts nothing).
 */
import {
  packCode,
  packHead,
  packEquityColumns,
  packEquityRows,
  packText,
  reportingPack,
  ReportingPack,
} from 'models/statements/packWords';
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  AccountClassification,
  CASH_FLOW_LINES,
  CASH_FLOW_SECTIONS,
  CashFlowSection,
  Classification,
  ClassSource,
  CompanySetting,
  EQUITY_COMPONENTS,
  EQUITY_MOVEMENTS,
  EquityComponent,
  EquityMovement,
  lineInfo,
  loadClassification,
  settingName,
} from 'models/statements/classification';
import { ClosingEntry } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { getForwardDateRanges, monthsMap } from 'reports/AccountReport';
import {
  CashFlowData,
  cashFlowData,
  CashFlowLineData,
} from 'reports/statements/cashFlow';
import {
  changesInEquityData,
  Column,
  COLUMN_LABELS,
  EQUITY_ROW_LABELS,
  EQUITY_ROWS,
  EquityPeriodData,
  EquityRow,
} from 'reports/statements/changesInEquity';
import { Span } from 'reports/statements/ledger';
import { DateTime } from 'luxon';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { accountRows, resolveAccount } from '../ledgerAccounts';
import { moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import {
  checkPeriod,
  comparisonFor,
  format,
  MAX_PERIODS,
  PERIODICITY,
  periodOf,
  Pinned,
  PL_COMPARE,
  PlCompare,
  StatementComparative,
  StatementComparisonYear,
  StatementNoComparison,
  StatementFigures,
  StatementPeriod,
  StatementPeriodicity,
} from './statements';
import { csvLine } from './vnReports';
import { accountLabels, labelOf } from 'models/baseModels/Account/accountLabel';

export const CASH_FLOW_CSV_COLUMNS = [
  'section',
  'line',
  'label',
  'account',
  '<one column per period, headed by its label>',
  'total',
  '<with compare: one column per comparative period, headed by its label>',
  '<with compare: comparativeTotal>',
] as const;

export const CHANGES_IN_EQUITY_CSV_COLUMNS = [
  'period',
  'row',
  'label',
  '<one column per component, headed by its key>',
  'total',
] as const;

const money = (v: Money) => moneyToString(v);
const day = (date: string) => DateTime.fromISO(date);

/**
 * The periods of fromDate..toDate in a periodicity, both ends inclusive;
 * #72: months 0 (periodicity "none") is one period, the whole range.
 */
function spansOf(from: string, to: string, months: number): Span[] {
  if (!months) return [{ fromDate: from, toDate: to }];
  return getForwardDateRanges(day(from), day(to).plus({ days: 1 }), months).map(
    (r) => {
      const p = periodOf(r);
      return { fromDate: p.fromDate, toDate: p.toDate };
    }
  );
}

/** core2 r165: the P&L's comparison (statements.comparisonFor). */
async function comparisonOf(
  fyo: Fyo,
  fromDate: string,
  toDate: string,
  compare: PlCompare | undefined
) {
  if (!compare) return { cmp: null };
  return comparisonFor(fyo, fromDate, toDate, compare);
}

/* ------------------------------------------------------------------ */
/* The answers' types (#72, #77; lead core-task r82)                   */
/* ------------------------------------------------------------------ */

/*
 * What get_cash_flow_statement and get_changes_in_equity return, as types
 * (types only), pinned to the answers as statements.ts's are: each tool's
 * `const pinned: Pinned<typeof answer, T> = answer` fails to compile when
 * the answer and its type differ anywhere. Amounts are exact decimal strings.
 */

/** Where `basis.accounts` says an account's classification came from. */
interface BasisAccountBase {
  account: string;
  label: string;
  rootType: string;
  accountType: string | null;
  accountNumber: string | null;
}

/** A cash flow `basis.accounts` row; section null: not classified. */
export interface CashFlowBasisAccount extends BasisAccountBase {
  section: CashFlowSection | null;
  line: string | null;
  source: ClassSource;
  from: string | null;
}

/** A changes in equity `basis.accounts` row. */
export interface EquityBasisAccount extends BasisAccountBase {
  component: EquityComponent;
  movement: EquityMovement;
  source: ClassSource;
  from: string;
}

/** A cash flow account row: its cash effect (credit − debit movement) per period. */
export interface CashFlowAccountRow extends StatementFigures {
  account: string;
  label: string;
}

/** A cash flow line (`line` is its key) and the accounts on it. */
export interface CashFlowLine extends StatementFigures {
  line: string;
  label: string;
  accounts: CashFlowAccountRow[];
}

/** The cash flow's `operating`: net profit, adjustments, working capital, total. */
export interface CashFlowOperating {
  netProfit: StatementFigures;
  adjustments: CashFlowLine[];
  workingCapital: CashFlowLine[];
  total: StatementFigures;
}

/** The cash flow's `investing` or `financing`. */
export interface CashFlowActivity {
  lines: CashFlowLine[];
  total: StatementFigures;
}

/** The cash flow's `unclassified`: accounts with no classification. */
export interface CashFlowUnclassified {
  accounts: CashFlowAccountRow[];
  total: StatementFigures;
}

/** The cash flow's figures (openingCash's total is the first period's, closingCash's the last's). */
export interface CashFlowBody {
  operating: CashFlowOperating;
  investing: CashFlowActivity;
  financing: CashFlowActivity;
  unclassified: CashFlowUnclassified;
  netCashFromActivities: StatementFigures;
  exchangeEffect: StatementFigures;
  netChange: StatementFigures;
  openingCash: StatementFigures;
  /** Lead r111 (#85): the cash an opening entry where the books start brought in after a range's first day. */
  openingBalances: StatementFigures;
  closingCash: StatementFigures;
  reconciles: boolean;
  /**
   * Lead r112 (#85): whether each column ties out (opening cash + opening
   * balances brought in + net change = closing cash, the net change being
   * the cash accounts' own movement), and each range's Total; `reconciles`
   * is all of them.
   */
  tiesOut: CashFlowTiesOut;
}

/** Lead r112 (#85): the tie-out per column, as StatementFigures' shape. */
export interface CashFlowTiesOut {
  amounts: boolean[];
  total: boolean;
  comparative?: { amounts: boolean[]; total: boolean };
}

/** Lead r111 (#85): an opening entry counted in a period, with its cash. */
export interface CashFlowOpeningEntryDetail {
  entry: string;
  date: string;
  /** The index in `periods` (or in comparative.periods when `comparative`). */
  period: number;
  comparative: boolean;
  /** Its rows on the cash accounts, debit − credit. */
  cash: string;
  /** Where that cash is: the period's openingCash or its openingBalances. */
  countedIn: 'openingCash' | 'openingBalances';
}

/** The cash flow's `basis`. */
export interface CashFlowBasis {
  chart: Classification['chart'];
  cashAccounts: string[];
  accounts: CashFlowBasisAccount[];
  unclassified: string[];
  settings: CompanySetting[];
  closingEntries: ClosingEntry[];
  revaluationEntries: string[];
  /** #85: opening entries counted in a period's opening (cash or brought in). */
  openingEntries: string[];
  /** Lead r111: per period counted in, each one's date, cash and where its cash is. */
  openingEntryDetails: CashFlowOpeningEntryDetail[];
}

interface CashFlowHead {
  /** #89: a pack company only: the statement's name for it (e.g. "Statement of Activities"). */
  title?: string;
  /** #89: a pack company only: "us-nonprofit", or (#104) "us-hoa". */
  reportingPack?: 'us-nonprofit' | 'us-hoa';
  fromDate: string;
  toDate: string;
  periodicity: StatementPeriodicity;
  method: 'indirect';
  currency: string;
  source: string;
  periods: StatementPeriod[];
  comparative: StatementComparative | null;
  noComparison?: StatementNoComparison;
}

/** get_cash_flow_statement (format json). */
export interface CashFlowAnswer extends CashFlowHead, CashFlowBody {
  basis: CashFlowBasis;
}

/** get_cash_flow_statement (format csv). */
export interface CashFlowCsvAnswer extends CashFlowHead {
  netProfit: StatementFigures;
  netChange: StatementFigures;
  openingCash: StatementFigures;
  openingBalances: StatementFigures;
  closingCash: StatementFigures;
  reconciles: boolean;
  rowCount: number;
  csv: string;
}

/** A changes in equity column: a component or unclosedProfit. */
export interface ChangesInEquityColumn {
  key: Column;
  label: string;
}

/** A changes in equity row: one amount per column (by key), and the total. */
export interface ChangesInEquityRow {
  row: EquityRow;
  label: string;
  amounts: { [column: string]: string };
  total: string;
}

/** An equity account's rows: one amount per row key (opening, profit, …, closing). */
export interface ChangesInEquityAccountRow extends Record<EquityRow, string> {
  account: string;
  label: string;
  rootType: string;
  component: EquityComponent;
  movement: EquityMovement;
}

/** One period of the statement of changes in equity. */
export interface ChangesInEquityPeriod {
  fromDate: string;
  toDate: string;
  rows: ChangesInEquityRow[];
  accounts: ChangesInEquityAccountRow[];
  closingEntries: ClosingEntry[];
  /** #85: opening entries counted in the opening row. */
  openingEntries: string[];
  /** Lead r112 (#85): those entries with their dates (one after fromDate starts the books mid-range). */
  openingEntryDetails: ChangesInEquityOpeningEntry[];
}

/** Lead r112 (#85): an opening entry counted in the opening row, and its date. */
export interface ChangesInEquityOpeningEntry {
  entry: string;
  date: string;
}

/** The changes in equity `comparative` (with compare). */
export interface ChangesInEquityComparative extends ChangesInEquityPeriod {
  compare: PlCompare;
  /** core2 r165: as the P&L's (the year before is a first year of another length). */
  note?: string;
  fiscalYear?: StatementComparisonYear;
}

/** The changes in equity `basis`. */
export interface ChangesInEquityBasis {
  chart: Classification['chart'];
  accounts: EquityBasisAccount[];
  settings: CompanySetting[];
}

interface ChangesInEquityHead {
  /** #89: a pack company only: the statement's name for it (e.g. "Statement of Activities"). */
  title?: string;
  /** #89: a pack company only: "us-nonprofit", or (#104) "us-hoa". */
  reportingPack?: 'us-nonprofit' | 'us-hoa';
  fromDate: string;
  toDate: string;
  currency: string;
  source: string;
  columns: ChangesInEquityColumn[];
  noComparison?: StatementNoComparison;
}

/** get_changes_in_equity (format json). */
export interface ChangesInEquityAnswer extends ChangesInEquityHead {
  rows: ChangesInEquityRow[];
  accounts: ChangesInEquityAccountRow[];
  closingEntries: ClosingEntry[];
  /** #85: opening entries counted in the opening row. */
  openingEntries: string[];
  /** Lead r112 (#85): those entries with their dates. */
  openingEntryDetails: ChangesInEquityOpeningEntry[];
  comparative: ChangesInEquityComparative | null;
  basis: ChangesInEquityBasis;
}

/** get_changes_in_equity (format csv). */
export interface ChangesInEquityCsvAnswer extends ChangesInEquityHead {
  openingTotal: string;
  profit: string;
  closingTotal: string;
  comparative: { compare: PlCompare; fromDate: string; toDate: string } | null;
  rowCount: number;
  csv: string;
}

/** How each balance-sheet account is classified, for the report's basis. */
function basisAccounts(
  c: Classification,
  statement: 'cashFlow',
  labels: Map<string, string>
): CashFlowBasisAccount[];
function basisAccounts(
  c: Classification,
  statement: 'equity',
  labels: Map<string, string>
): EquityBasisAccount[];
function basisAccounts(
  c: Classification,
  statement: 'cashFlow' | 'equity',
  labels: Map<string, string>
) {
  return [...c.accounts.values()]
    .filter(
      (a) =>
        !a.isGroup &&
        a.rootType !== 'Income' &&
        a.rootType !== 'Expense' &&
        (statement === 'cashFlow' || a.equity)
    )
    .sort((a, b) => a.account.localeCompare(b.account))
    .map((a) =>
      statement === 'cashFlow'
        ? {
            account: a.account,
            label: labelOf(labels, a.account),
            rootType: a.rootType,
            accountType: a.accountType,
            accountNumber: a.accountNumber,
            section: a.cashFlow?.section ?? null,
            line: a.cashFlow?.line ?? null,
            source: a.cashFlow?.source ?? null,
            from: a.cashFlow?.from ?? null,
          }
        : {
            account: a.account,
            label: labelOf(labels, a.account),
            rootType: a.rootType,
            accountType: a.accountType,
            accountNumber: a.accountNumber,
            component: a.equity!.component,
            movement: a.equity!.movement,
            source: a.equity!.source,
            from: a.equity!.from,
          }
    );
}

/* ------------------------------------------------------------------ */
/* Cash flow                                                           */
/* ------------------------------------------------------------------ */

const cfInput = s.object({
  fromDate: s.date('First day of the first period (inclusive).'),
  toDate: s.date('Last day of the last period (inclusive).'),
  periodicity: s.optional(
    s.enum(
      ['monthly', 'quarterly', 'yearly', 'none'] as const,
      'Length of each period (column), counted from fromDate: "monthly" (default), "quarterly" or "yearly". The last period ends at toDate. "none": one period, the whole range, whatever its length.'
    )
  ),
  compare: s.optional(
    s.enum(
      PL_COMPARE,
      'Add comparative columns: "previousYear" (the same dates a year earlier; the range must be at most a year; core2 r165: a whole fiscal year compares with the whole fiscal year before it, and a whole first fiscal year that isn\'t 12 months gets none, as get_profit_and_loss) or "previousPeriod" (the period of the same length just before fromDate), in the same periodicity, as get_profit_and_loss.'
    )
  ),
  format,
});

export const getCashFlowStatementTool: ReadTool = {
  name: 'get_cash_flow_statement',
  kind: 'read',
  description:
    "Cash flow statement (indirect method) for fromDate..toDate (both inclusive) from the live ledger, in periods of a periodicity counted from fromDate (monthly by default), with `compare` for comparative columns as get_profit_and_loss. `operating` starts from `netProfit` (= get_profit_and_loss for the same dates, closing entries and the opening entries counted (see openingCash below) left out), then `adjustments` for non-cash items (depreciation, provisions, unrealised exchange differences, and realised ones on investing and financing items; #90, a US nonprofit pack company: restrictedLongLivedContributions takes out the cash received for a donor restriction marked longLivedAssets, shown in financing as restrictedLongLivedReceipts; at the day's rate, so a refund paid from a EUR bank is the cash paid, the bank's own difference on the exchange effect) and `workingCapital` changes (receivables, inventories, payables, taxes, …); `investing` and `financing` list their `lines`. Each line has its amount per period and `total`, and its `accounts` with theirs: an account's cash effect is its credit − debit movement. `unclassified` holds the movement of any balance-sheet account with no classification (normally empty; see basis.unclassified). `netCashFromActivities` = operating + investing + financing + unclassified; `exchangeEffect` is the exchange differences on foreign-currency cash, taken out of operating: unrealised (revaluation entries; adjustment line `unrealisedExchangeOnCash`) and realised (a foreign-currency bank account paid out or sold at a rate other than its own book rate; adjustment line `realisedExchangeOnCash`); a revaluation's difference on any other balance-sheet account (a foreign loan, receivable or payable) is no cash flow either: it is on the adjustment line `unrealisedExchange`, per account, so that account's own line shows only the cash that moved (a loan received at 5,500 and revalued to 6,000: borrowings 5,500, the 500 loss added back); a realised difference on an investing or financing item (a foreign loan repaid, or a deposit collected, at a rate other than its book value; journal entries posted with their exchange difference (a generated line, or differences that cancel), so an imported one stays in operating) is on that item's line, which shows the cash paid or received at the day's rate, and taken out of operating by the adjustment line `realisedExchange`, per account (a EUR 1,000 loan booked at 25,000 and repaid at 26,000: borrowings −26,000,000, the 1,000,000 loss added back), while realised differences on operating items (receivables, payables, accruals) stay in operating; `netChange` = both; `openingCash` + `openingBalances` + `netChange` = `closingCash`, which equals the balance sheet's cash and bank accounts at each period end; an opening entry (entryType Opening Entry) with no posted row dated before it holds the balances the books start from, wherever it falls: its other lines are no movement of the period (on no line, not in `netProfit`), and its cash is the period's `openingCash` when it is dated the range's first day, else `openingBalances` (opening balances brought in) of the period it falls in; an opening entry dated after earlier rows is read like any other entry, whatever its date; `basis.openingEntries` names those counted and `basis.openingEntryDetails` gives each one's date, period (with `comparative`), cash and where that cash is (`countedIn`); the total column holds too: the first `openingCash` + every period's `openingBalances` and `netChange` = the last `closingCash`; `reconciles` says whether that holds for every period and for the total (and the comparison's), and `tiesOut` says it per column: `amounts` one per period, `total`, and with compare `comparative`. `basis` shows how every balance-sheet account is classified (section, line, and the source: company setting, chart rule, account type or equity classification), the cash accounts, the accounts with no classification, and the closing and revaluation entries recognised in the periods (comparative ones included). Change a classification with set_statement_classification. Amounts are exact decimal strings in the company currency. format \"csv\" gives the rows in the columns section, line, label, account, one column per period (headed by its label), total, and with compare one column per comparative period and comparativeTotal.",
  input: cfInput,
  async run(ctx, args: InferShape<typeof cfInput.shape>) {
    const { fyo } = ctx;
    checkPeriod('fromDate', args.fromDate, 'toDate', args.toDate);
    const periodicity = args.periodicity ?? 'monthly';
    const months =
      periodicity === 'none' ? 0 : monthsMap[PERIODICITY[periodicity]];
    const main = spansOf(args.fromDate, args.toDate, months);
    const plan = await comparisonOf(
      fyo,
      args.fromDate,
      args.toDate,
      args.compare
    );
    const cmp = plan.cmp;
    const comp = cmp ? spansOf(cmp.fromDate, cmp.toDate, months) : [];
    if (main.length + comp.length > MAX_PERIODS) {
      throw fieldError(
        'periodicity',
        `gives ${
          main.length + comp.length
        } periods; at most ${MAX_PERIODS} (choose a longer periodicity or a shorter range)`
      );
    }
    // Lead r111: the comparison's first period and the main first open
    // their ranges.
    const data = await cashFlowData(fyo, [...comp, ...main], [0, comp.length]);
    // #48: account rows show the label (else the name), the key kept.
    const labels = await accountLabels(fyo);
    // #89: a pack company's statement name and words (packWords.ts).
    const pack = await reportingPack(fyo);
    const out = cashFlowResult(
      fyo,
      data,
      main.length,
      comp.length,
      labels,
      pack
    );
    const label = (p: Span) =>
      periodOf({
        fromDate: day(p.fromDate),
        toDate: day(p.toDate).plus({ days: 1 }),
      });

    const head = {
      ...packHead(pack, 'cashFlow'),
      fromDate: args.fromDate,
      toDate: args.toDate,
      periodicity,
      method: 'indirect' as const,
      currency: companyCurrency(fyo),
      source:
        'reports/statements/cashFlow (live ledger rows, classification models/statements/classification); exact pesa sums',
      periods: main.map(label),
      comparative: cmp
        ? { compare: args.compare!, ...cmp, periods: comp.map(label) }
        : null,
      ...(plan.noComparison ? { noComparison: plan.noComparison } : {}),
    };
    const basis = {
      chart: data.classification.chart,
      cashAccounts: data.cashAccounts,
      accounts: basisAccounts(data.classification, 'cashFlow', labels),
      unclassified: basisAccounts(data.classification, 'cashFlow', labels)
        .filter((a) => a.section === null)
        .map((a) => a.account),
      settings: data.classification.settings.filter(
        (x) => x.statement === 'cashFlow'
      ),
      closingEntries: data.closingEntries.filter((e) =>
        data.periods.some((p) => e.date >= p.fromDate && e.date <= p.toDate)
      ),
      revaluationEntries: data.revaluationEntries,
      openingEntries: data.openingEntries,
      openingEntryDetails: data.openingDetails.map(
        (d): CashFlowOpeningEntryDetail => ({
          entry: d.entry,
          date: d.date,
          period: d.period < comp.length ? d.period : d.period - comp.length,
          comparative: d.period < comp.length,
          cash: money(d.cash),
          countedIn: d.countedIn,
        })
      ),
    };
    if (args.format !== 'csv') {
      const answer = { ...head, ...out, basis };
      const pinned: Pinned<typeof answer, CashFlowAnswer> = answer;
      return pinned;
    }

    const values = (f: StatementFigures) => [
      ...f.amounts,
      f.total,
      ...(cmp ? [...f.comparative!.amounts, f.comparative!.total] : []),
    ];
    const rows: string[] = [
      csvLine([
        ...CASH_FLOW_CSV_COLUMNS.slice(0, 4),
        ...head.periods.map((p) => p.label),
        'total',
        ...(cmp
          ? [
              ...head.comparative!.periods.map((p) => p.label),
              'comparativeTotal',
            ]
          : []),
      ]),
    ];
    const lineRows = (section: string, lines: CashFlowLine[]) => {
      for (const l of lines) {
        const line = packCode(pack, l.line);
        rows.push(csvLine([section, line, l.label, '', ...values(l)]));
        for (const a of l.accounts) {
          rows.push(csvLine([section, line, l.label, a.account, ...values(a)]));
        }
      }
    };
    rows.push(
      csvLine([
        'operating',
        packCode(pack, 'netProfit'),
        packText(pack, 'Net profit'),
        '',
        ...values(out.operating.netProfit),
      ])
    );
    lineRows('operating', out.operating.adjustments);
    lineRows('operating', out.operating.workingCapital);
    rows.push(
      csvLine([
        'operating',
        'total',
        'Net cash from operating activities',
        '',
        ...values(out.operating.total),
      ])
    );
    lineRows('investing', out.investing.lines);
    rows.push(
      csvLine([
        'investing',
        'total',
        'Net cash from investing activities',
        '',
        ...values(out.investing.total),
      ])
    );
    lineRows('financing', out.financing.lines);
    rows.push(
      csvLine([
        'financing',
        'total',
        'Net cash from financing activities',
        '',
        ...values(out.financing.total),
      ])
    );
    for (const a of out.unclassified.accounts) {
      rows.push(
        csvLine(['unclassified', '', 'Unclassified', a.account, ...values(a)])
      );
    }
    rows.push(
      csvLine([
        'unclassified',
        'total',
        'Unclassified movements',
        '',
        ...values(out.unclassified.total),
      ])
    );
    for (const [key, labelText, f] of [
      [
        'netCashFromActivities',
        'Net cash from activities',
        out.netCashFromActivities,
      ],
      [
        'exchangeEffect',
        'Effect of exchange rate changes on cash',
        out.exchangeEffect,
      ],
      ['netChange', 'Net change in cash', out.netChange],
      ['openingCash', 'Cash at the beginning of the period', out.openingCash],
      ['openingBalances', 'Opening balances brought in', out.openingBalances],
      ['closingCash', 'Cash at the end of the period', out.closingCash],
    ] as const) {
      rows.push(csvLine(['summary', key, labelText, '', ...values(f)]));
    }
    const answer = {
      ...head,
      netProfit: out.operating.netProfit,
      netChange: out.netChange,
      openingCash: out.openingCash,
      openingBalances: out.openingBalances,
      closingCash: out.closingCash,
      reconciles: out.reconciles,
      rowCount: rows.length - 1,
      csv: `${rows.join('\n')}\n`,
    };
    const pinned: Pinned<typeof answer, CashFlowCsvAnswer> = answer;
    return pinned;
  },
};

/** The engine's per-period figures as the tool's shape. */
function cashFlowResult(
  fyo: Fyo,
  data: CashFlowData,
  mainCount: number,
  compCount: number,
  labels: Map<string, string>,
  pack: ReportingPack | null
) {
  const zero = fyo.pesa(0);
  const sum = (v: Money[]) => v.reduce((a, b) => a.add(b), zero);
  // Spans are [...comparative, ...main].
  const split = (v: Money[]) => ({
    main: v.slice(compCount),
    comp: v.slice(0, compCount),
  });
  const flow = (v: Money[]): StatementFigures => {
    const { main, comp } = split(v);
    return {
      amounts: main.map(money),
      total: money(sum(main)),
      ...(compCount
        ? { comparative: { amounts: comp.map(money), total: money(sum(comp)) } }
        : {}),
    };
  };
  const point = (v: Money[], which: 'first' | 'last'): StatementFigures => {
    const { main, comp } = split(v);
    const pick = (xs: Money[]) =>
      money(which === 'first' ? xs[0] : xs[xs.length - 1]);
    return {
      amounts: main.map(money),
      total: pick(main),
      ...(compCount
        ? { comparative: { amounts: comp.map(money), total: pick(comp) } }
        : {}),
    };
  };
  const add = (...vs: Money[][]) =>
    vs.reduce(
      (a, v) => a.map((x, i) => x.add(v[i])),
      data.periods.map(() => zero)
    );
  const lineOut = (l: CashFlowLineData): CashFlowLine => ({
    line: l.key,
    label: packText(pack, l.label),
    ...flow(l.amounts),
    accounts: l.accounts.map((a) => ({
      account: a.account,
      label: labelOf(labels, a.account),
      ...flow(a.amounts),
    })),
  });
  const sectionTotal = (section: string) =>
    add(
      ...data.lines.filter((l) => l.section === section).map((l) => l.amounts)
    );

  const operatingTotal = add(data.netProfit, sectionTotal('operating'));
  const investingTotal = sectionTotal('investing');
  const financingTotal = sectionTotal('financing');
  const unclassifiedTotal = add(...data.unclassified.map((a) => a.amounts));
  const activities = add(
    operatingTotal,
    investingTotal,
    financingTotal,
    unclassifiedTotal
  );
  const netChange = add(activities, data.exchangeEffect);
  // Lead r111 (#85 S2): every period, and each range's Total (its first
  // opening cash + every period's opening balances brought in and net
  // change = its last closing cash), so a false sum never reconciles.
  const tiesOut = (i: number) =>
    data.openingCash[i]
      .add(data.openingBalances[i])
      .add(netChange[i])
      .eq(data.closingCash[i]) && netChange[i].eq(data.cashMovement[i]);
  const totalTiesOut = (from: number, to: number) =>
    from >= to ||
    data.openingCash[from]
      .add(sum(data.openingBalances.slice(from, to)))
      .add(sum(netChange.slice(from, to)))
      .eq(data.closingCash[to - 1]);
  const columnTies = data.periods.map((_, i) => tiesOut(i));
  const tiesOutOf: CashFlowTiesOut = {
    amounts: columnTies.slice(compCount),
    total: totalTiesOut(compCount, data.periods.length),
    ...(compCount
      ? {
          comparative: {
            amounts: columnTies.slice(0, compCount),
            total: totalTiesOut(0, compCount),
          },
        }
      : {}),
  };
  const reconciles =
    columnTies.every(Boolean) &&
    tiesOutOf.total &&
    (tiesOutOf.comparative?.total ?? true);

  return {
    operating: {
      netProfit: flow(data.netProfit),
      adjustments: data.lines
        .filter((l) => l.section === 'operating' && l.kind === 'adjustment')
        .map(lineOut),
      workingCapital: data.lines
        .filter((l) => l.section === 'operating' && l.kind !== 'adjustment')
        .map(lineOut),
      total: flow(operatingTotal),
    },
    investing: {
      lines: data.lines.filter((l) => l.section === 'investing').map(lineOut),
      total: flow(investingTotal),
    },
    financing: {
      lines: data.lines.filter((l) => l.section === 'financing').map(lineOut),
      total: flow(financingTotal),
    },
    unclassified: {
      accounts: data.unclassified.map((a) => ({
        account: a.account,
        label: labelOf(labels, a.account),
        ...flow(a.amounts),
      })),
      total: flow(unclassifiedTotal),
    },
    netCashFromActivities: flow(activities),
    exchangeEffect: flow(data.exchangeEffect),
    netChange: flow(netChange),
    openingCash: point(data.openingCash, 'first'),
    openingBalances: flow(data.openingBalances),
    closingCash: point(data.closingCash, 'last'),
    reconciles,
    tiesOut: tiesOutOf,
  };
}

/* ------------------------------------------------------------------ */
/* Changes in equity                                                   */
/* ------------------------------------------------------------------ */

const ceInput = s.object({
  fromDate: s.date('First day of the period (inclusive).'),
  toDate: s.date('Last day of the period (inclusive).'),
  compare: s.optional(
    s.enum(
      PL_COMPARE,
      'Add a comparative period: "previousYear" (the same dates a year earlier; the range must be at most a year; core2 r165: a whole fiscal year compares with the whole fiscal year before it, and a whole first fiscal year that isn\'t 12 months gets none, as get_profit_and_loss) or "previousPeriod" (the period of the same length just before fromDate), as get_profit_and_loss.'
    )
  ),
  format,
});

function equityPeriodOut(
  p: EquityPeriodData,
  labels: Map<string, string>,
  pack: ReportingPack | null
) {
  const cols = p.columns;
  const total = (r: Record<Column, Money>) =>
    cols.reduce((a, c) => a.add(r[c]), p.table.opening[cols[0]].mul(0));
  return {
    fromDate: p.span.fromDate,
    toDate: p.span.toDate,
    rows: EQUITY_ROWS.map((row) => ({
      row,
      label: packText(pack, EQUITY_ROW_LABELS[row]),
      amounts: Object.fromEntries(cols.map((c) => [c, money(p.table[row][c])])),
      total: money(total(p.table[row])),
    })),
    accounts: p.accounts.map((a) => ({
      account: a.account,
      label: labelOf(labels, a.account),
      rootType: a.rootType,
      component: a.component,
      movement: a.movement,
      // One amount per row key, every one of EQUITY_ROWS (typed: a spread
      // of fromEntries' index signature would drop them from the type).
      ...(Object.fromEntries(
        EQUITY_ROWS.map((r) => [r, money(a.values[r])])
      ) as Record<EquityRow, string>),
    })),
    closingEntries: p.closingEntries,
    openingEntries: p.openingEntries,
    openingEntryDetails: p.openingEntryDetails,
  };
}

export const getChangesInEquityTool: ReadTool = {
  name: 'get_changes_in_equity',
  kind: 'read',
  description:
    "Statement of changes in equity for fromDate..toDate (both inclusive) from the live ledger. `columns`: one per equity component the chart has (capital, sharePremium = additional paid-in capital, otherEquity, retainedEarnings), then unclosedProfit (the profit not yet closed into an equity account, which the balance sheet carries into equity); every row has an amount per column and a `total`. `rows`: opening (balances at the day before fromDate, credit − debit, plus an opening entry (entryType Opening Entry) dated in the period where the books start (no posted row dated before it), whose lines are the opening and not the period's movements; `openingEntries` names those counted, `openingEntryDetails` gives each one's date: one after fromDate starts the books mid-range), profit (income − expense for the period, closing entries and those opening entries left out: otherwise get_profit_and_loss for the same dates), contributions, distributions (draws and dividends) and other (the period's rows on each component's accounts, by the movement the account is classified with), profitClosed (closing entries in the period: the profit moved from unclosedProfit into retained earnings), and closing (balances at toDate). opening + the movements = closing; each closing (and opening) column equals the balance sheet's figure for its accounts at that date, unclosedProfit its profit brought forward + profit for the period, and the total its equity where the chart keeps equity under the Equity root. `accounts` gives each equity account's rows. Before a closing entry the year's profit is in unclosedProfit, after it in retainedEarnings: either way the closing balances are the balance sheet's. `closingEntries` lists the closing entries recognised in the period (entryType Closing Entry, or a journal entry dated on a month's or the fiscal year's last day, only on income, expense and retained earnings (or a sole proprietor's capital) accounts, that leaves each income, expense and draws or dividends account it posts to at zero for its fiscal year; a correction to retained earnings or capital is not one). `compare` adds `comparative`, the same for a comparison period. `basis` shows how every equity account is classified and why. Draws and dividends are recognised by account only: classify a draws account with set_statement_classification (component, movement \"distributions\"). Amounts are exact decimal strings in the company currency. #90, a US nonprofit pack company: the columns are retainedEarnings (without donor restrictions) and otherEquity (with donor restrictions) only, and the result goes into its class's column (a row naming a donor restriction: with; any other: without), with no unclosedProfit column: each closing is the balance sheet's equity.netAssets for that class, and a year-end close moves nothing between them. format \"csv\" gives the rows in the columns period (current or comparative), row, label, one column per component (headed by its key), total.",
  input: ceInput,
  async run(ctx, args: InferShape<typeof ceInput.shape>) {
    const { fyo } = ctx;
    checkPeriod('fromDate', args.fromDate, 'toDate', args.toDate);
    const plan = await comparisonOf(
      fyo,
      args.fromDate,
      args.toDate,
      args.compare
    );
    const cmp = plan.cmp;
    const spans: Span[] = [
      { fromDate: args.fromDate, toDate: args.toDate },
      ...(cmp ? [{ fromDate: cmp.fromDate, toDate: cmp.toDate }] : []),
    ];
    const { classification, periods } = await changesInEquityData(fyo, spans);
    // #48: account rows show the label (else the name), the key kept.
    const labels = await accountLabels(fyo);
    // #89: a pack company's statement name and words (packWords.ts).
    const pack = await reportingPack(fyo);
    const current = equityPeriodOut(periods[0], labels, pack);
    const comparative = cmp
      ? {
          compare: args.compare!,
          ...equityPeriodOut(periods[1], labels, pack),
          ...(cmp.note ? { note: cmp.note, fiscalYear: cmp.fiscalYear } : {}),
        }
      : null;
    // #89 v2 (Product/UX S3 3): a pack company has no owner rows unless
    // one is not zero, and its columns read without before with.
    const shownRows = (rows: typeof current.rows) =>
      packEquityRows(pack, rows, [
        ...current.rows,
        ...(comparative?.rows ?? []),
      ]);
    current.rows = shownRows(current.rows);
    if (comparative) comparative.rows = shownRows(comparative.rows);
    const columns = packEquityColumns(pack, periods[0].columns).map((c) => ({
      key: c,
      label: packText(pack, COLUMN_LABELS[c]),
    }));
    const head = {
      ...packHead(pack, 'changesInEquity'),
      fromDate: args.fromDate,
      toDate: args.toDate,
      currency: companyCurrency(fyo),
      source:
        'reports/statements/changesInEquity (live ledger rows, classification models/statements/classification); exact pesa sums',
      columns,
      ...(plan.noComparison ? { noComparison: plan.noComparison } : {}),
    };
    const basis = {
      chart: classification.chart,
      accounts: basisAccounts(classification, 'equity', labels),
      settings: classification.settings.filter((x) => x.statement === 'equity'),
    };
    if (args.format !== 'csv') {
      const answer = {
        ...head,
        rows: current.rows,
        accounts: current.accounts,
        closingEntries: current.closingEntries,
        openingEntries: current.openingEntries,
        openingEntryDetails: current.openingEntryDetails,
        comparative,
        basis,
      };
      const pinned: Pinned<typeof answer, ChangesInEquityAnswer> = answer;
      return pinned;
    }
    const lines = [
      csvLine([
        ...CHANGES_IN_EQUITY_CSV_COLUMNS.slice(0, 3),
        ...columns.map((c) => packCode(pack, c.key)),
        'total',
      ]),
    ];
    const put = (period: string, rows: typeof current.rows) => {
      for (const r of rows) {
        lines.push(
          csvLine([
            period,
            packCode(pack, r.row),
            r.label,
            ...columns.map((c) => r.amounts[c.key]),
            r.total,
          ])
        );
      }
    };
    put('current', current.rows);
    if (comparative) put('comparative', comparative.rows);
    const pick = (rows: typeof current.rows, row: string) =>
      rows.find((r) => r.row === row)!.total;
    const answer = {
      ...head,
      openingTotal: pick(current.rows, 'opening'),
      profit: pick(current.rows, 'profit'),
      closingTotal: pick(current.rows, 'closing'),
      comparative: comparative
        ? {
            compare: comparative.compare,
            fromDate: comparative.fromDate,
            toDate: comparative.toDate,
          }
        : null,
      rowCount: lines.length - 1,
      csv: `${lines.join('\n')}\n`,
    };
    const pinned: Pinned<typeof answer, ChangesInEquityCsvAnswer> = answer;
    return pinned;
  },
};

/* ------------------------------------------------------------------ */
/* set_statement_classification                                        */
/* ------------------------------------------------------------------ */

const STATEMENT_CLASSIFICATION = ModelNameEnum.StatementClassification;

const setInput = s.object({
  ...writeFields,
  statement: s.enum(
    ['cashFlow', 'equity'] as const,
    '"cashFlow": the cash flow section and line. "equity": the equity component and movement.'
  ),
  account: s.string({
    max: 200,
    description:
      'The account, by name or code. A group covers every account under it that has no classification of its own: a setting, a chart rule or an account type nearer the account wins (Debtors stays a receivable under a group setting).',
  }),
  section: s.optional(
    s.enum(
      CASH_FLOW_SECTIONS,
      'cashFlow: "cash" (cash and cash equivalents), "operating", "investing" or "financing".'
    )
  ),
  line: s.optional(
    s.string({
      max: 100,
      description: `cashFlow, for operating, investing or financing: the line, one of ${CASH_FLOW_LINES.map(
        (l) => `${l.key} (${l.section})`
      ).join(
        ', '
      )}, or a name of your own (shown under it, in operating as working capital). Not for cash.`,
    })
  ),
  component: s.optional(
    s.enum(
      EQUITY_COMPONENTS,
      'equity: the column, "capital", "sharePremium" (additional paid-in capital), "otherEquity" or "retainedEarnings".'
    )
  ),
  movement: s.optional(
    s.enum(
      EQUITY_MOVEMENTS,
      'equity: what its rows count as, "contributions", "distributions" (draws and dividends) or "other".'
    )
  ),
  clear: s.optional(
    s.boolean(
      'true: remove the company setting for this account and statement, so the default applies again. Give nothing else.'
    )
  ),
});

type SetArgs = InferShape<typeof setInput.shape> & {
  idempotencyKey: string;
  agentId: string;
  reason: string;
};

function effective(c: AccountClassification | undefined) {
  return {
    cashFlow: c?.cashFlow ?? null,
    equity: c?.equity ?? null,
  };
}

async function storedSetting(fyo: Fyo, name: string) {
  const [row] = (await fyo.db.getAllRaw(STATEMENT_CLASSIFICATION, {
    fields: ['section', 'line', 'component', 'movement'],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!row) return null;
  return {
    section: (row.section as string) || null,
    line: (row.line as string) || null,
    component: (row.component as string) || null,
    movement: (row.movement as string) || null,
  };
}

export const setStatementClassificationTool: WriteTool = {
  name: 'set_statement_classification',
  kind: 'write',
  description:
    'Set how an account is classified for this company in the cash flow statement (statement "cashFlow": section and line) or the statement of changes in equity (statement "equity": component and movement), overriding the default from the chart and the account type; or `clear: true` to go back to the default. A setting on a group covers the accounts under it that have no classification of their own: a setting, a chart rule or an account type on the account or a group nearer it wins. A recorded configuration change, no approval: it posts nothing and changes no balance, only where a movement is shown. Income and expense accounts are not classified (they make up the profit): refused; so is an equity component on an asset account. A cash flow setting needs section, and line unless the section is cash; an equity setting needs component and movement. Draws and dividends are recognised only by account: mark a draws account { statement: "equity", component ("capital" for a sole proprietor, "retainedEarnings" for a company), movement: "distributions" }. The same values again: changed false. Leaves an AuditRecord (SettingChanged). Returns the setting and the account\'s effective classification (both statements).',
  input: setInput,
  async run(ctx, input: SetArgs, call) {
    const { fyo } = ctx;
    const all = await accountRows(fyo);
    const account = await resolveAccount(fyo, input.account, all);
    if (account.rootType === 'Income' || account.rootType === 'Expense') {
      throw fieldError(
        'account',
        `"${
          account.name
        }" is an ${account.rootType.toLowerCase()} account; income and expense accounts make up the profit and are not classified`
      );
    }
    // An asset is never equity: a component on cash or a receivable would
    // take its balance out of the balance sheet's equity (verifier-2 r1).
    if (
      input.statement === 'equity' &&
      !input.clear &&
      account.rootType === 'Asset'
    ) {
      throw fieldError(
        'account',
        `"${account.name}" is an asset account; an equity component is for an Equity or Liability account (a draws account belongs under Equity)`
      );
    }
    const name = settingName(input.statement, account.name);
    const cashFields = ['section', 'line'] as const;
    const equityFields = ['component', 'movement'] as const;
    const given = (k: keyof SetArgs) => input[k] !== undefined;

    let after: Record<string, string | null> | null;
    if (input.clear) {
      for (const k of [...cashFields, ...equityFields]) {
        if (given(k)) throw fieldError(k, 'not with clear');
      }
      after = null;
    } else if (input.statement === 'cashFlow') {
      for (const k of equityFields) {
        if (given(k)) throw fieldError(k, 'only for statement "equity"');
      }
      if (!input.section) {
        throw fieldError('section', 'required for statement "cashFlow"');
      }
      if (input.section === 'cash') {
        if (given('line')) throw fieldError('line', 'not for section "cash"');
      } else {
        const line = input.line?.trim();
        if (!line) {
          throw fieldError('line', `required for section "${input.section}"`);
        }
        const known = lineInfo(line);
        if (known && known.section !== input.section) {
          throw fieldError(
            'line',
            `"${line}" is a ${known.section} line; give a ${input.section} line or a name of your own`
          );
        }
      }
      after = {
        section: input.section,
        line: input.section === 'cash' ? null : input.line!.trim(),
        component: null,
        movement: null,
      };
    } else {
      for (const k of cashFields) {
        if (given(k)) throw fieldError(k, 'only for statement "cashFlow"');
      }
      if (!input.component) {
        throw fieldError('component', 'required for statement "equity"');
      }
      if (!input.movement) {
        throw fieldError('movement', 'required for statement "equity"');
      }
      after = {
        section: null,
        line: null,
        component: input.component,
        movement: input.movement,
      };
    }

    const before = await storedSetting(fyo, name);
    const same =
      JSON.stringify(before) === JSON.stringify(after) ||
      (before === null && after === null);
    const result = async (changed: boolean, auditRecord: string | null) => ({
      statement: input.statement,
      account: account.name,
      setting: await storedSetting(fyo, name),
      effective: effective(
        (await loadClassification(fyo)).accounts.get(account.name)
      ),
      changed,
      auditRecord,
    });
    if (call.reference?.schemaName === STATEMENT_CLASSIFICATION) {
      const record = configAuditName(call.key, name);
      if (await fyo.db.exists(ModelNameEnum.AuditRecord, record)) {
        return {
          result: await result(true, record),
          reference: call.reference,
        };
      }
    }
    if (same) {
      return {
        result: await result(false, null),
        reference: { schemaName: STATEMENT_CLASSIFICATION, name },
      };
    }

    const auditRecord = await withDbTransaction(fyo, async () => {
      if (before) {
        const doc = await fyo.doc.getDoc(STATEMENT_CLASSIFICATION, name, {
          skipDocumentCache: true,
        });
        if (after) await doc.setAndSync(after);
        else await doc.delete();
      } else if (after) {
        await fyo.doc
          .getNewDoc(STATEMENT_CLASSIFICATION, {
            name,
            statement: input.statement,
            account: account.name,
            ...after,
          })
          .sync();
      }
      const record = await recordConfigAudit(fyo, {
        tool: 'set_statement_classification',
        kind: 'SettingChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: STATEMENT_CLASSIFICATION,
        targetName: name,
        before,
        after,
      });
      await call.attach(STATEMENT_CLASSIFICATION, name);
      return record;
    });
    return {
      result: await result(true, auditRecord),
      reference: { schemaName: STATEMENT_CLASSIFICATION, name },
    };
  },
};
