/**
 * r15 read-only reports (agent-tools/VIEW.md): cash flow (#28), changes in
 * equity (#29) and the statutory forms (#32, #27). What the pages show, from
 * the views only, never recomputed. No Vue, no DOM (tested in
 * ui/tests/testApprovalUi.spec.ts).
 */
import { isOneColumn, plColumns } from './statements';
import type { ComparedFirstYear, NoComparison } from './statements';
import type { Exemption } from './view';
import type {
  LedgerQuery,
  Period,
  PeriodAmounts,
  ProfitAndLoss,
  StatementColumn,
} from './statements';

/* ------------------------------------------------------------------ */
/* Cash flow (#28)                                                      */
/* ------------------------------------------------------------------ */

export interface CashFlowLine extends PeriodAmounts {
  line: string;
  label: string;
  accounts: (PeriodAmounts & { account: string; moved?: PeriodAmounts })[];
}

export interface CashFlowBasisAccount {
  account: string;
  rootType: string;
  accountType: string | null;
  accountNumber: string | null;
  section: string;
  line: string | null;
  source: string;
}

export interface CashFlow {
  fromDate: string;
  toDate: string;
  periodicity: string;
  method: string;
  currency: string;
  periods: Period[];
  /** #72: the whole range's ledger (the total column). */
  ledger?: LedgerQuery;
  comparative: {
    compare: string;
    fromDate: string;
    toDate: string;
    periods: Period[];
    ledger?: LedgerQuery;
    /** core2 r165: the year compared with, when it isn't 12 months. */
    fiscalYear?: ComparedFirstYear;
  } | null;
  /** core2 r165 W2 (a): "previous year" on a whole first year that isn't 12 months. */
  noComparison?: NoComparison;
  operating: {
    netProfit: PeriodAmounts;
    adjustments: CashFlowLine[];
    workingCapital: CashFlowLine[];
    total: PeriodAmounts;
  };
  investing: { lines: CashFlowLine[]; total: PeriodAmounts };
  financing: { lines: CashFlowLine[]; total: PeriodAmounts };
  unclassified: {
    accounts: (PeriodAmounts & { account: string })[];
    total: PeriodAmounts;
  };
  netCashFromActivities: PeriodAmounts;
  exchangeEffect: PeriodAmounts;
  netChange: PeriodAmounts;
  openingCash: PeriodAmounts;
  /**
   * #85 (core2 r111/r112): the cash an Opening Entry where the books start
   * brought in after a range's first day, per column and in the Total.
   */
  openingBalances?: PeriodAmounts;
  closingCash: PeriodAmounts;
  reconciles: boolean;
  /** #85 (core2 r112): whether each column, and each Total, ties out. */
  tiesOut?: {
    amounts: boolean[];
    total: boolean;
    comparative?: { amounts: boolean[]; total: boolean };
  };
  basis: {
    chart: string;
    cashAccounts: string[];
    accounts: CashFlowBasisAccount[];
    unclassified: unknown[];
    settings: unknown[];
    closingEntries: unknown[];
    revaluationEntries: unknown[];
    /** #85: each opening entry counted, its column and where its cash is. */
    openingEntryDetails?: CashFlowOpeningEntry[];
  };
  csv?: string;
}

/** #85 (core2 r111): an opening entry the cash flow counts. */
export interface CashFlowOpeningEntry {
  entry: string;
  date: string;
  /** Its index in `periods` (or in comparative.periods). */
  period: number;
  comparative: boolean;
  cash: string;
  countedIn: 'openingCash' | 'openingBalances';
}

/** The core's line keys the UI has words for (models/statements/classification.ts). */
export const CASH_FLOW_LINES = [
  'depreciation',
  'provisions',
  'unrealisedExchange',
  'unrealisedExchangeOnCash',
  'realisedExchange',
  'realisedExchangeOnCash',
  'disposalGainLoss',
  'restrictedLongLivedContributions',
  'receivables',
  'otherReceivables',
  'inventories',
  'prepaid',
  'payables',
  'taxes',
  'employees',
  'accruals',
  'otherPayables',
  'temporary',
  'fixedAssets',
  'fixedAssetDisposals',
  'investments',
  'loansGiven',
  'restrictedLongLivedReceipts',
  'borrowings',
  'ownerContributions',
  'distributions',
  'otherEquity',
] as const;

export interface ReportRow {
  kind: 'section' | 'line' | 'account' | 'total' | 'net';
  /** An i18n key (labelKey) or the text as the view gives it. */
  label: string;
  labelKey: boolean;
  level: number;
  /** One per column (none for a section heading). */
  values: string[];
  /**
   * #72: the account whose ledger a figure opens: an account row's own,
   * or the cash lines' when the statement has one cash account.
   */
  account?: string;
}

/** The columns: the periods, the total, and with a comparison its own. */
export function cfColumns(cf: CashFlow): StatementColumn[] {
  return plColumns(cf as unknown as ProfitAndLoss);
}

/** One value per column (cfColumns' order), `none` where there is none. */
function perColumn<T>(
  a: {
    amounts: T[];
    total: T;
    comparative?: { amounts: T[]; total: T } | null;
  },
  cf: CashFlow,
  none: T
): T[] {
  if (isOneColumn(cf)) {
    const one = [a.total];
    if (cf.comparative) one.push(a.comparative?.total ?? none);
    return one;
  }
  const out = [...a.amounts, a.total];
  if (cf.comparative) {
    const c = a.comparative ?? { amounts: [], total: none };
    cf.comparative.periods.forEach((_, i) => out.push(c.amounts[i] ?? none));
    out.push(c.total ?? none);
  }
  return out;
}

function values(a: PeriodAmounts, cf: CashFlow): string[] {
  return perColumn(a, cf, '');
}

const isZero = (v: string) => v === '' || Number(v) === 0;

/** A line's label: the UI's words for a known key, else the view's own. */
export function cfLineLabel(line: string, label: string) {
  return (CASH_FLOW_LINES as readonly string[]).includes(line)
    ? { label: `cf.line.${line}`, labelKey: true }
    : { label, labelKey: false };
}

/**
 * Operating (net profit, adjustments, working capital, total), investing,
 * financing, any unclassified accounts, then the cash: net from activities,
 * exchange effect, net change, opening and closing. Each line's accounts
 * are indented under it.
 */
export function cfRows(cf: CashFlow): ReportRow[] {
  const rows: ReportRow[] = [];
  const head = (key: string) =>
    rows.push({
      kind: 'section',
      label: key,
      labelKey: true,
      level: 0,
      values: [],
    });
  const sum = (
    key: string,
    a: PeriodAmounts,
    kind: 'total' | 'net' = 'total',
    account?: string
  ) =>
    rows.push({
      kind,
      label: key,
      labelKey: true,
      level: 0,
      values: values(a, cf),
      ...(account ? { account } : {}),
    });
  const lines = (ls: CashFlowLine[]) => {
    for (const l of ls) {
      rows.push({
        kind: 'line',
        ...cfLineLabel(l.line, l.label),
        level: 1,
        values: values(l, cf),
      });
      for (const a of l.accounts)
        rows.push({
          kind: 'account',
          label: a.account,
          labelKey: false,
          level: 2,
          values: values(a, cf),
          account: a.account,
        });
    }
  };
  head('cf.operating');
  rows.push({
    kind: 'line',
    label: 'cf.netProfit',
    labelKey: true,
    level: 1,
    values: values(cf.operating.netProfit, cf),
  });
  lines(cf.operating.adjustments);
  lines(cf.operating.workingCapital);
  sum('cf.operatingTotal', cf.operating.total);
  head('cf.investing');
  lines(cf.investing.lines);
  sum('cf.investingTotal', cf.investing.total);
  head('cf.financing');
  lines(cf.financing.lines);
  sum('cf.financingTotal', cf.financing.total);
  if (cf.unclassified.accounts.length) {
    head('cf.unclassified');
    for (const a of cf.unclassified.accounts)
      rows.push({
        kind: 'account',
        label: a.account,
        labelKey: false,
        level: 1,
        values: values(a, cf),
        account: a.account,
      });
    sum('cf.unclassifiedTotal', cf.unclassified.total);
  }
  sum('cf.netCashFromActivities', cf.netCashFromActivities);
  sum('cf.exchangeEffect', cf.exchangeEffect);
  sum('cf.netChange', cf.netChange, 'net');
  // #72: the cash lines open the cash account's ledger when there is one;
  // with several, their openings and closings add up, but no one ledger does.
  const cash =
    cf.basis?.cashAccounts?.length === 1 ? cf.basis.cashAccounts[0] : undefined;
  sum('cf.openingCash', cf.openingCash, 'total', cash);
  // #85 (core2 r112): the opening balances brought in, when any column or
  // Total has some: start + brought in + net change = end.
  if (cf.openingBalances && !values(cf.openingBalances, cf).every(isZero))
    sum('cf.openingBalances', cf.openingBalances);
  sum('cf.closingCash', cf.closingCash, 'net', cash);
  return rows;
}

/** #85 (core2 r112): one column's tie-out, as the view gives it. */
export interface CashFlowTieOut {
  /** The cfColumns key. */
  key: string;
  opening: string;
  /** '' when the column brings nothing in. */
  broughtIn: string;
  /** The entries whose cash is that brought-in figure, with their dates. */
  entries: { entry: string; date: string }[];
  /**
   * #85 S4 (core2 r113): the opening entries dated the column's first day,
   * whose cash is in its start (`countedIn: 'openingCash'`): the range
   * starts where the books start. Only the first column of a side and its
   * Total have any.
   */
  openedBy: string[];
  change: string;
  closing: string;
  ties: boolean;
}

/**
 * Each column's tie-out (cfColumns' order): cash at the start + opening
 * balances brought in + net change = cash at the end, and whether the view
 * says it ties (`tiesOut`; a view without it: `reconciles` for all).
 */
export function cfTieOuts(cf: CashFlow): CashFlowTieOut[] {
  const columns = cfColumns(cf);
  const opening = values(cf.openingCash, cf);
  const brought = cf.openingBalances
    ? values(cf.openingBalances, cf)
    : columns.map(() => '');
  const change = values(cf.netChange, cf);
  const closing = values(cf.closingCash, cf);
  const ties = cf.tiesOut
    ? perColumn(cf.tiesOut, cf, false)
    : columns.map(() => cf.reconciles);
  const all = cf.basis?.openingEntryDetails ?? [];
  return columns.map((c, j) => {
    const comparative = c.comparative;
    const period = /^[pc](\d+)$/.exec(c.key);
    // A column takes its own period's entries, a Total its whole side's.
    const mine = all.filter(
      (d) =>
        d.comparative === comparative &&
        (!period || d.period === Number(period[1]))
    );
    const entries = mine
      .filter((d) => d.countedIn === 'openingBalances')
      .map((d) => ({ entry: d.entry, date: d.date }));
    const openedBy = mine
      .filter((d) => d.countedIn === 'openingCash')
      .map((d) => d.entry);
    return {
      key: c.key,
      opening: opening[j],
      broughtIn: isZero(brought[j]) ? '' : brought[j],
      entries,
      openedBy: [...new Set(openedBy)],
      change: change[j],
      closing: closing[j],
      ties: ties[j],
    };
  });
}

/* ------------------------------------------------------------------ */
/* Changes in equity (#29)                                              */
/* ------------------------------------------------------------------ */

export interface EquityRow {
  row: string;
  label: string;
  amounts: Record<string, string>;
  total: string;
}

export interface ChangesInEquity {
  fromDate: string;
  toDate: string;
  currency: string;
  columns: { key: string; label: string }[];
  rows: EquityRow[];
  accounts: (Record<string, string> & {
    account: string;
    component: string;
    movement: string;
  })[];
  closingEntries: unknown[];
  /** #85 (core2 r112): the opening entries in the opening row, dated. */
  openingEntryDetails?: { entry: string; date: string }[];
  comparative: {
    compare: string;
    fromDate: string;
    toDate: string;
    rows: EquityRow[];
    accounts: unknown[];
    closingEntries: unknown[];
    openingEntryDetails?: { entry: string; date: string }[];
    /** core2 r165: the year compared with, when it isn't 12 months. */
    fiscalYear?: ComparedFirstYear;
  } | null;
  /** core2 r165 W2 (a): "previous year" on a whole first year that isn't 12 months. */
  noComparison?: NoComparison;
  basis: {
    chart: string;
    accounts: {
      account: string;
      component: string;
      movement: string;
      source: string;
    }[];
  };
  csv?: string;
}

export const EQUITY_COLUMNS = [
  'capital',
  'sharePremium',
  'otherEquity',
  'retainedEarnings',
  'unclosedProfit',
] as const;
export const EQUITY_ROWS = [
  'opening',
  'profit',
  'contributions',
  'distributions',
  'other',
  'profitClosed',
  'closing',
] as const;

/** A column's or row's label: the UI's words for a known key, else the view's. */
export function equityLabel(
  kind: 'col' | 'row',
  key: string,
  label: string
): { label: string; labelKey: boolean } {
  const known = (
    kind === 'col' ? EQUITY_COLUMNS : EQUITY_ROWS
  ) as readonly string[];
  // "other" is written "others": a key ending in .other reads as a plural.
  return known.includes(key)
    ? {
        label: `ce.${kind}.${key === 'other' ? 'others' : key}`,
        labelKey: true,
      }
    : { label, labelKey: false };
}

/**
 * ui r178 (core2 r168 sweep 5; Product/UX words-r178 Q1 B): on the US
 * nonprofit pack, "Closed to net assets without donor restrictions" is
 * hidden only while every one of its cells, in every table shown (current
 * and comparative), is zero, so it can never hide money from a statement
 * that must foot. Every other row, and every other company, is kept.
 */
export function ceHiddenRows(
  pack: boolean,
  tables: Pick<EquityRow, 'row' | 'amounts' | 'total'>[][]
): string[] {
  if (!pack) return [];
  const cells = tables.flatMap((rows) =>
    rows
      .filter((r) => r.row === 'profitClosed')
      .flatMap((r) => [...Object.values(r.amounts), r.total])
  );
  return cells.every(isZero) ? ['profitClosed'] : [];
}

/** One table: a row per movement, a column per component, then the total. */
export function ceTable(
  columns: ChangesInEquity['columns'],
  rows: EquityRow[]
): { key: string; label: string; labelKey: boolean; values: string[] }[] {
  return rows.map((r) => ({
    key: r.row,
    ...equityLabel('row', r.row, r.label),
    values: [...columns.map((c) => r.amounts[c.key] ?? ''), r.total],
  }));
}

/* ------------------------------------------------------------------ */
/* Statutory forms (#32, #27)                                           */
/* ------------------------------------------------------------------ */

export interface Bilingual {
  local: string;
  en: string;
}

export interface FormSummary {
  id: string;
  country: string;
  name: Bilingual;
  basis: string;
  kind: 'position' | 'period';
  columns: { key: string; label: Bilingual }[];
  status: 'preview' | string;
  statusNote: string | null;
  applies: boolean;
  /**
   * core2 r135 (issue 110): an interim statement (Circular 99's B01a-DN,
   * B02a-DN, B03a-DN), read for one of the fiscal year's quarters or its
   * first half (`periods`, the year of the list's asOf), whatever its kind.
   */
  interim?: boolean;
  /** core2 r136b: the full or the condensed interim set (Art. 16(1)). */
  interimSet?: 'full' | 'condensed';
  periods?: InterimPeriodChoice[];
  /**
   * Task vn10 (issue 205): it has lines for loan interest. `cap`: the company
   * has a related party, so the list of accounts feeds the interest cap too.
   */
  loanInterest?: { cap: boolean };
}

/**
 * core2 r135, r137: each interim reading's question and its locale key
 * (forms.interim.reading.*): the page words it in en, vi and pl. A reading
 * the server adds needs a row here (testInterimForms135Page pins it).
 */
export const INTERIM_READING_KEYS: Record<string, string> = {
  'Q-110-5': 'halfYearColumns',
  'Q-110-6': 'financialAndOther',
  'Q-110-7': 'reclassified62',
  'Q-110-8': 'total100',
  'Q-110-9': 'numberingB09a',
  'Q-110-11': 'longYear',
};

/** core2 r135: a quarter of the fiscal year (Q1–Q4), or its first half (H1). */
export interface InterimPeriodChoice {
  /** Q5: a fifth quarter, in a fiscal year over 12 months (core2 r137). */
  key: 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'H1';
  name: Bilingual;
  fromDate: string;
  toDate: string;
}

/**
 * core2 r135: how a form takes its dates: an interim statement takes its
 * period (from, to) even when it is at a date (B01a-DN, at the period's
 * end).
 */
export const formDates = (
  f: Pick<FormSummary, 'kind' | 'interim'>
): 'position' | 'period' => (f.interim ? 'period' : f.kind);

/** core2 r135: the interim period from..to is, or null. */
export const interimPeriodIn = (
  f: Pick<FormSummary, 'periods'>,
  from: string,
  to: string
): InterimPeriodChoice | null =>
  (f.periods ?? []).find((p) => p.fromDate === from && p.toDate === to) ?? null;

/**
 * ui r146 (issue 110-5): the organization type a Vietnamese form is for, by
 * the circular it follows (its basis): Circular 133/2016's forms are
 * tt133's, Circular 99/2025's (B01-DN, B02-DN, B03-DN) tt99's; null for
 * any other form.
 */
export function formTypeOf(
  f: Pick<FormSummary, 'country' | 'basis'>
): 'tt133' | 'tt99' | 'micro' | null {
  if (f.country !== 'Vietnam') return null;
  if (/\b99\/2025\/TT-BTC/.test(f.basis)) return 'tt99';
  // ui r149 (issue 116, 116-4's forms): Circular 58's B01/B02-DNSN, a
  // micro-enterprise's own; another type isn't offered them.
  if (/\b58\/2026\/TT-BTC/.test(f.basis)) return 'micro';
  if (/\b133\/2016\/TT-BTC/.test(f.basis)) return 'tt133';
  return null;
}

/**
 * Another organization type's form, in this company's own country: not
 * offered to it. A form of another country isn't another type's: it stays
 * as before (listed, "not for this company").
 */
export const isOtherTypeForm = (
  f: FormSummary,
  country: string | null | undefined
) => !f.applies && f.country === country && formTypeOf(f) !== null;

export interface FormTerm {
  prefixes?: string[];
  accounts?: string[];
  rootTypes?: string[];
  exclude?: string[];
  measure: string;
  side: 'net' | 'debit' | 'credit';
  byParty?: boolean;
  sign?: 1 | -1;
}

export interface TraceAccount {
  account: string;
  accountNumber: string | null;
  party?: string | null;
  amount: string;
}

export interface FormTrace {
  column: string;
  terms?: { term: FormTerm; accounts: TraceAccount[] }[];
  formula?: string;
  statement?: string;
  path?: string;
  value?: string;
  none?: string;
}

export interface FormLine {
  code: string;
  label: Bilingual;
  level: number;
  note: string | null;
  top?: boolean;
  memo?: boolean;
  /** Read by the form's checks only: not a line of the form. */
  checkOnly?: true;
  source:
    | { kind: 'accounts'; terms: FormTerm[] }
    | { kind: 'formula'; expression: string }
    | { kind: 'statement'; statement: string; path: string; sign?: 1 | -1 }
    | { kind: 'none'; reason: string };
  amounts: Record<string, string | null>;
  trace: FormTrace[];
  /** issue 108: filled in these columns only; blank (as CSV and PDF) elsewhere. */
  onlyColumns?: string[];
  /**
   * core2 r127: who fills a line Pacioli leaves empty (B09's narrative
   * rows: "Kế toán viết phần thuyết minh này."), in words.
   */
  fill?: { local: string; en: string };
  /**
   * v121 (issue 121): the columns this line's figure can't be told in (its
   * amount there is null): the page shows a dash, with the interim's words.
   */
  indeterminate?: string[];
}

export interface StatutoryForm {
  form: Omit<FormSummary, 'columns' | 'applies'>;
  currency: string;
  columns: {
    key: string;
    label: Bilingual;
    date?: string;
    fromDate?: string;
    toDate?: string;
  }[];
  lines: FormLine[];
  /**
   * core2 r135 (issue 110): an interim statement's period, and the readings
   * Pacioli shows where the circular is unclear (`question`: the team's
   * id, never shown; `words`: the owner's words).
   */
  interim?: {
    key: InterimPeriodChoice['key'];
    kind: 'quarter' | 'half';
    fromDate: string;
    toDate: string;
    fiscalYearStart: string;
    name: Bilingual;
    readings: { question: string; words: Bilingual }[];
    /**
     * v121 (issue 121): per column, why its figures on some accounts can't
     * be told: the opening that starts the books inside the period brings
     * in the year's income and expense to that day as one sum.
     */
    indeterminate?: {
      column: string;
      fromDate: string;
      toDate: string;
      openingDate: string;
      openingEntries: string[];
      accounts: {
        account: string;
        label: string;
        accountNumber: string | null;
        amount: string;
      }[];
      words: Bilingual;
    }[];
  };
  coverage: {
    unmapped: { account: string; accountNumber: string | null }[];
    overlapping: { account: string; accountNumber?: string | null }[];
    oneSided: { account: string; accountNumber?: string | null }[];
  };
  leftOut: { account: string; column: string; balance: string }[];
  /** Issue 419: accounts with a balance and no number: in no line. */
  withoutNumber?: { account: string; label?: string }[];
  /** Issue 263: F01-DNN's cash accounts too high on both sides; or absent. */
  oldWriteOffs?: { account: string; amount: string }[];
  /** Issue 205: the accounts counted as loan interest; absent with none. */
  interest?: { accounts: { code: string; account: string }[] };
  /** Issue 198: the account for loans made, and whether it counts as one. */
  loansMade?: {
    account: string;
    counted: boolean;
    line: string;
    /** Where loans belong: the line above, when counted. */
    receivables: string;
  }[];
  /**
   * The form's own checks, from the engine (core-dev's r8: two lines that
   * must be equal in every column). Absent from an engine before them.
   */
  checks?: {
    id: string;
    label: unknown;
    lines: [string, string];
    /** core2 r120 (issue 108): an account table's check: two columns of a line. */
    columns?: [string, string];
    ties: boolean;
    difference: string;
    /** `against`: the column this one is checked against (F01-DNN). */
    byColumn: {
      column: string;
      against?: string;
      ties: boolean;
      difference: string;
    }[];
  }[];
  /**
   * r40 (#24): what the statements it reads say for the preparer, per
   * column (GSTR-3B: GST_JOURNAL_ENTRIES with the entries, their count and
   * their rows' totals; the GST register's issues with their invoice).
   */
  warnings?: {
    column: string;
    statement: string;
    code: string;
    message: string;
    invoice?: string;
    journalEntries?: string[];
    /** Task vn10: a condensed form's: the full form its lines are named by. */
    fullForm?: string;
    /** Task vn10: B03's CASH_LINES_…: the entries its lines can't place. */
    entries?: {
      referenceType: string;
      referenceName: string;
      date: string;
      /** An advance a later period's bill moved to line 21, and how much. */
      bill?: { referenceType: string; referenceName: string; date: string };
      amount?: string;
    }[];
    count?: number;
    debit?: string;
    credit?: string;
  }[];
  /**
   * ui r149 (issue 116, 116-4's forms): a micro-enterprise's B01/B02-DNSN:
   * whether its tax group submits them and by when, in words (Circular 58
   * Art. 10). Absent from other forms.
   */
  filing?: {
    group?: number | null;
    required?: boolean | null;
    due?: string | null;
    words?: { local: string; en: string } | null;
  } | null;
  /**
   * agent r195 (issue 116): a Circular 58 form whose date or period touches
   * a fiscal year still on Circular 132: those years. Shown, never printed
   * (its CSV and PDF are refused, TT132_YEAR_NOT_PRINTED).
   */
  regime?: {
    tt132: { fiscalYearStart: string; fiscalYearEnd: string }[];
  } | null;
  csv?: string;
}

/** The view's parameters for a form: a date for a position, a range for a period. */
export function formParams(
  kind: 'position' | 'period',
  from: string,
  to: string
): Record<string, string> {
  return kind === 'position' ? { asOf: to } : { from, to };
}

/**
 * A term in words, for the trace: which accounts, what is measured, which
 * side, by party, subtracted. Returns i18n keys with their parameters, so
 * the page writes them in its language.
 */
export function termParts(term: FormTerm): {
  key: string;
  params?: Record<string, string>;
}[] {
  type Part = { key: string; params?: Record<string, string> };
  const which: Part = term.prefixes?.length
    ? {
        key: 'forms.term.prefixes',
        params: { codes: term.prefixes.join(', ') },
      }
    : term.accounts?.length
    ? {
        key: 'forms.term.accounts',
        params: { accounts: term.accounts.join(', ') },
      }
    : {
        key: 'forms.term.rootTypes',
        params: { types: (term.rootTypes ?? []).join(', ') },
      };
  const parts: Part[] = [which];
  if (term.exclude?.length)
    parts.push({
      key: 'forms.term.exclude',
      params: { codes: term.exclude.join(', ') },
    });
  parts.push({ key: `forms.measure.${term.measure}` });
  if (term.side !== 'net') parts.push({ key: `forms.side.${term.side}` });
  if (term.byParty) parts.push({ key: 'forms.term.byParty' });
  if (term.sign === -1) parts.push({ key: 'forms.term.subtracted' });
  return parts;
}

/** The trace of one column, or null. */
export function traceFor(line: FormLine, column: string): FormTrace | null {
  return line.trace.find((t) => t.column === column) ?? null;
}

/**
 * Whether a line opens a trace: every line the form fills from somewhere.
 * A line with no figures still shows its mapping (which accounts, what is
 * measured), which is what a reviewer checks.
 */
export function hasTrace(line: FormLine): boolean {
  // A section's heading has no figure to trace (task vn10); nor has a line
  // that says who fills it, or which note does (Product/UX vn10 ask 4).
  return (
    line.trace.length > 0 &&
    !(
      line.source?.kind === 'none' &&
      (line.source.reason === 'Section heading.' || !!line.fill)
    )
  );
}

/** V.9 to V.11 and V.13 share a page whose sections have letters. */
const LETTERED: Record<string, Record<string, string>> = {
  'VN-B09-DN-V09': { 'V.10': 'B', 'V.11': 'C', 'V.13': 'D' },
};
/**
 * Task vn10 (Product/UX ask 4, S3-1): the line where an outline's section
 * starts on the note's page ("V.22" → "22"), when it isn't the page's first:
 * a note with a page to itself, or the first on a shared one, has none.
 */
export function sectionLine(
  form: string,
  section: string,
  lines: { code: string }[]
): string | undefined {
  const no = /^V\.(\d+)$/.exec(section)?.[1];
  if (!no) return undefined;
  const code =
    LETTERED[form]?.[section] ??
    lines.find((l) => new RegExp(`^${no}(?!\\d)`).test(l.code))?.code;
  return code && code !== lines[0]?.code ? code : undefined;
}

/** Notes whose own name is too long to be read in the list on a phone. */
const SHORT_NOTES: Record<string, string> = {
  'VN-B09-DNN-V13': 'V.13: Đối chiếu vốn chủ sở hữu',
  'VN-B09-DNN-VI': 'VI: Báo cáo kết quả hoạt động kinh doanh',
  'VN-B09-DN-V04': 'V.4, V.5: Phải thu khác, tài sản thiếu',
  'VN-B09-DN-V07': 'V.7, V.8: Hàng tồn kho, tài sản dở dang',
  'VN-B09-DN-V09': 'V.9–V.11, V.13: TSCĐ, bất động sản đầu tư',
  'VN-B09-DN-V12': 'V.12.1: Tài sản sinh học khác',
  'VN-B09-DN-V12B': 'V.12.2: Súc vật đã trưởng thành',
  'VN-B09-DN-V14': 'V.14, V.15: Chờ phân bổ, tài sản khác',
  'VN-B09-DN-V18': 'V.18, V.20–V.22: Cổ tức, phải trả khác',
  'VN-B09-DN-V23': 'V.23, V.26: Trái phiếu, thuế hoãn lại',
  'VN-B09-DN-V27': 'V.27 a): Đối chiếu vốn chủ sở hữu',
  'VN-B09-DN-VII': 'VII: Báo cáo kết quả hoạt động kinh doanh',
};
export interface FormChoices {
  /** The notes' form (B09-DNN), over its tables; null for the others. */
  notes: string | null;
  forms: { form: FormSummary; name: string }[];
}
/**
 * Task vn10: the forms to choose from, in their order, with a form's notes
 * together under one heading and so named by section and subject only. The
 * page's own heading has a note's full name.
 */
export function formChoices(forms: FormSummary[]): FormChoices[] {
  const out: FormChoices[] = [];
  for (const form of forms) {
    const notes = /^VN-(B09-DNN?)(?:-|$)/.exec(form.id)?.[1] ?? null;
    const name = notes
      ? SHORT_NOTES[form.id] ??
        form.name.local
          .replace(`Thuyết minh BCTC (${notes}) `, '')
          .replace(` (Mẫu số ${notes})`, '')
      : form.name.local;
    const last = out[out.length - 1];
    if (last && last.notes === notes) last.forms.push({ form, name });
    else out.push({ notes, forms: [{ form, name }] });
  }
  return out;
}

/** A form's lines, then those only its checks read, which it doesn't print. */
export function linesInOrder(lines: FormLine[]): FormLine[] {
  return [
    ...lines.filter((l) => !l.checkOnly),
    ...lines.filter((l) => l.checkOnly),
  ];
}

/** How many coverage findings there are (unmapped, overlapping, one-sided, left out). */
export function coverageCount(f: StatutoryForm): number {
  return (
    f.coverage.unmapped.length +
    f.coverage.overlapping.length +
    f.coverage.oneSided.length +
    f.leftOut.length
  );
}

/* ------------------------------------------------------------------ */
/* Tax templates (#8), contacts (#10), leads (#13)                      */
/* ------------------------------------------------------------------ */

export interface TaxTemplate {
  name: string;
  details: {
    account: string;
    accountNumber: string | null;
    paymentAccount: string | null;
    rate: number;
  }[];
  totalRate: number;
  /** The first 50 of `documentCount` (issue 332). */
  usedBy: { schemaName: string; name: string; status: string }[];
  documentCount: number;
  lineCount: number;
  defaultFor: unknown[];
  frozen: boolean;
  frozenBy: 'posted' | 'order' | 'document' | null;
  reserved: boolean;
}

export interface AuditChange {
  auditRecord: string;
  tool: string;
  kind: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  note: string | null;
}

export interface Address {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
  lines: string[];
  formatted: string;
}

export interface Contact {
  email: string | null;
  phone: string | null;
  address: Address | null;
}

export interface ContactsView {
  company: Contact & { companyName: string };
  /** Issue 407: `taxExemption` of a US company's customer; null: not exempt. */
  party?: Contact & { party: string; role: string; taxExemption?: Exemption };
}

export interface Lead {
  name: string;
  status: string;
  email: string | null;
  mobile: string | null;
  customer: string | null;
}

export const LEAD_STATUSES = [
  'Open',
  'Replied',
  'Interested',
  'Opportunity',
  'Quotation',
  'DonotContact',
  'Converted',
] as const;

/** A lead status's words key (lead.status.*); null for one the UI does not know. */
export function leadStatusKey(status: string): string | null {
  return (LEAD_STATUSES as readonly string[]).includes(status)
    ? `lead.status.${status}`
    : null;
}

/** A template's rows, rates summed as given ("10%", "2.5%"). */
export function rateText(rate: number): string {
  return `${rate}%`;
}

/**
 * A tax template's change in the history: what each side's rows were
 * ("33381 2% → 33381 2.5%"), for a record with rows before and after.
 */
export function rowsText(side: Record<string, unknown> | null): string {
  const d = side?.details;
  if (!Array.isArray(d)) return '';
  return d
    .map(
      (r: { accountNumber?: string | null; account?: string; rate?: number }) =>
        `${r.accountNumber ?? r.account ?? ''} ${rateText(
          Number(r.rate ?? 0)
        )}`.trim()
    )
    .join(' + ');
}

/** An address on one line: as formatted by the core, else its fields in order. */
export function addressText(a: Partial<Address> | null | undefined): string {
  if (!a) return '';
  if (a.formatted) return a.formatted;
  return [
    a.addressLine1,
    a.addressLine2,
    a.city,
    a.state,
    a.postalCode,
    a.country,
  ]
    .filter(Boolean)
    .join(', ');
}

/** A contact change: which fields changed, before and after, in plain text. */
export function contactChange(
  c: AuditChange
): { field: string; before: string; after: string }[] {
  const out: { field: string; before: string; after: string }[] = [];
  const text = (v: unknown) =>
    v === null || v === undefined
      ? ''
      : typeof v === 'object'
      ? addressText(v as Partial<Address>)
      : String(v);
  for (const field of ['email', 'phone', 'address']) {
    const b = text(c.before?.[field]);
    const a = text(c.after?.[field]);
    if (b !== a) out.push({ field, before: b, after: a });
  }
  return out;
}

/**
 * Issue 407 (Product/UX): who changed it and why, without the tool's name,
 * with which the server's note starts.
 */
export function changeNote(
  c: AuditChange,
  t: (key: string, params?: Record<string, string>) => string
): string {
  const start = `${c.tool} by `;
  return c.note?.startsWith(start)
    ? t('contacts.changedBy', { who: c.note.slice(start.length) })
    : c.note ?? '';
}

/** Issue 407: a change of a US customer's sales tax exemption, else null. */
export function exemptionChange(
  c: AuditChange
): { was: Exemption; now: Exemption } | null {
  const of = (side: AuditChange['before']): Exemption =>
    side?.exempt
      ? { certificate: side.certificate ? String(side.certificate) : null }
      : null;
  return c.after && 'exempt' in c.after
    ? { was: of(c.before), now: of(c.after) }
    : null;
}

export interface TieProblem {
  column: string;
  /** ui r142: each side's column too (F01-DNN: debit against credit). */
  left: { code: string; amount: string; column: string };
  right: { code: string; amount: string; column: string };
  /** left − right, exactly. */
  difference: string;
}

/**
 * Where a form's own checks fail (the engine's `checks`, core-dev's r8: two
 * lines that must be equal, e.g. B01a 200 = 500): each column whose
 * `byColumn` entry does not tie. The page keeps no rule of its own; an
 * engine without checks gives none.
 *
 * ui r142 (core2 r120, issue 108): an account table's check (F01-DNN) is two
 * columns of one line, the total's debit `against` its credit: each side
 * reads its own column.
 */
export function formTieProblems(f: StatutoryForm): TieProblem[] {
  const amount = (code: string, column: string) =>
    f.lines.find((l) => l.code === code)?.amounts[column] ?? '0';
  const out: TieProblem[] = [];
  for (const c of f.checks ?? [])
    for (const col of c.byColumn)
      if (!col.ties)
        out.push({
          column: col.column,
          left: {
            code: c.lines[0],
            amount: amount(c.lines[0], col.column),
            column: col.column,
          },
          right: {
            code: c.lines[1],
            amount: amount(c.lines[1], col.against ?? col.column),
            column: col.against ?? col.column,
          },
          difference: col.difference,
        });
  return out;
}

/**
 * The words of a tie problem, one line per failing column: "<column>: line
 * 200 is …, line 500 is …, a difference of …".
 */
export function tieLines(
  problems: TieProblem[],
  deps: {
    t: (k: string, p?: Record<string, string | number>) => string;
    amt: (v: string) => string;
    columnLabel: (key: string) => string;
    /** ui r143 (Product/UX S4-4): a line by its name, "TC (Total)". */
    lineLabel?: (code: string) => string;
  }
): string[] {
  return problems.map((p) =>
    p.left.column !== p.right.column
      ? deps.t('forms.tie.columns', {
          line: deps.lineLabel?.(p.left.code) ?? p.left.code,
          leftColumn: deps.columnLabel(p.left.column),
          leftAmount: deps.amt(p.left.amount),
          rightColumn: deps.columnLabel(p.right.column),
          rightAmount: deps.amt(p.right.amount),
          difference: deps.amt(p.difference),
        })
      : deps.t('forms.tie.line', {
          column: deps.columnLabel(p.column),
          left: p.left.code,
          leftAmount: deps.amt(p.left.amount),
          right: p.right.code,
          rightAmount: deps.amt(p.right.amount),
          difference: deps.amt(p.difference),
        })
  );
}

/**
 * #85 (core2 r112): the opening entries the opening row takes from inside
 * the range (the books start after fromDate): their day and names, or null.
 * Entries where the books start share one day (the first live row's).
 */
export function ceBroughtIn(
  fromDate: string,
  details: { entry: string; date: string }[] | undefined
): { date: string; entries: string } | null {
  const later = (details ?? []).filter((d) => d.date > fromDate);
  return later.length
    ? { date: later[0].date, entries: later.map((d) => d.entry).join(', ') }
    : null;
}
