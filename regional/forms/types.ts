/**
 * Pacioli (#32): the definition of a statutory form, as data.
 *
 * A form (Vietnam's B01a-DNN, a country's balance sheet layout, …) is a list
 * of lines with fixed codes, labels and order. Each line says where its
 * figure comes from:
 *
 * - `accounts`: the sum of account terms, read from the trial balance
 *   (get_trial_balance): accounts chosen by code prefix, name or root type,
 *   a measure (closing balance, period movement, gross debits or credits)
 *   and a side (net, or only the debit or credit balances, per account or
 *   per party), with a sign;
 * - `formula`: other lines added and subtracted ("110 + 120 - 124");
 * - `statement`: a figure of a statement tool (get_profit_and_loss,
 *   get_balance_sheet, get_cash_flow_statement, get_changes_in_equity), or
 *   of India's GST register (`gstr3b`, #24), by path, so a form can carry a
 *   statement's figures without recomputing them;
 * - `cashFlow`: parts of get_cash_flow_statement (#28): a section's lines,
 *   or only the parts of accounts with given codes, or only the receipts
 *   (or payments) among them, so a form such as Vietnam's B03-DNN lays the
 *   statement out in its own lines (#108);
 * - `none`: a line the form has but Pacioli cannot fill yet (with why).
 *
 * The engine (agent-tools/forms/engine.ts) evaluates a form for its columns
 * and shows, for every line, the accounts and figures it was built from.
 * Definitions are validated (agent-tools/forms/validate.ts): codes unique,
 * formulas over existing lines and without cycles, every line reachable, and
 * a coverage report of the chart's accounts. See docs/statutory-forms.md.
 */

export type FormKind = 'position' | 'period';
/**
 * A form's columns. A position form: `current` (at asOf), `opening` (the
 * previous fiscal year's end), `comparative` (a year earlier). A period
 * form: `current` and `comparative` (the period, and a year earlier); and
 * (#108, B09-DNN's movement tables) `periodOpening`, `increase`, `decrease`
 * and `periodClosing`, all over the period, for terms measured `byColumn`.
 */
export type FormColumn =
  | 'current'
  | 'comparative'
  | 'opening'
  | 'periodOpening'
  | 'increase'
  | 'decrease'
  | 'periodClosing'
  /**
   * #110 (core2 r135), an interim form's year to date: the fiscal year's
   * first day to the period's last (Circular 99's "Luỹ kế từ đầu năm đến
   * cuối quý này"), and the same dates a year earlier.
   */
  | 'ytd'
  | 'ytdComparative';

/** #108: the period form's movement columns (one period, four figures). */
export const MOVEMENT_COLUMNS: readonly FormColumn[] = [
  'periodOpening',
  'increase',
  'decrease',
  'periodClosing',
];

export interface Label {
  /** In the form's own language. */
  local: string;
  en: string;
}

/**
 * Which figure of an account (or of each party on it) a term takes, from the
 * trial balance for the column's dates:
 * - `balance`: the closing balance (at the column's date; at the end of the
 *   column's period);
 * - `openingBalance`: the balance at the start of the column's period;
 * - `movement`: the period's debits − credits;
 * - `debitMovement` / `creditMovement`: the period's gross debits / credits;
 * - `byColumn` (#108): what the column asks, in the term's `nature`: the
 *   balance at the period's start (`periodOpening`) or end
 *   (`periodClosing`, and `current`), the movements on the nature's side
 *   (`increase`: debits for a debit-natured account, credits for a
 *   credit-natured one) and on the other (`decrease`). Balances are signed
 *   so the nature is positive.
 */
export type Measure =
  | 'balance'
  | 'openingBalance'
  | 'movement'
  | 'debitMovement'
  | 'creditMovement'
  | 'byColumn';

/**
 * Which side of a balance or movement counts:
 * - `net`: debit − credit (signed);
 * - `debit`: only debit amounts, as positive (per account, or per party with
 *   `byParty`): a receivable's customers who owe;
 * - `credit`: only credit amounts, as positive: its customers who paid in
 *   advance.
 * A gross measure (debitMovement / creditMovement) is always positive and
 * takes `net`.
 */
export type Side = 'net' | 'debit' | 'credit';

export interface AccountTerm {
  /** Accounts whose code (accountNumber) starts with one of these. */
  prefixes?: string[];
  /** Accounts by exact name (charts without codes). */
  accounts?: string[];
  /**
   * Accounts under these groups (by name), at any depth, the group itself
   * included: charts without codes (India), where a company adds its own
   * accounts under the chart's groups (a bank under "Bank Accounts").
   */
  groups?: string[];
  /** Every account of these root types. */
  rootTypes?: string[];
  /** Codes (prefixes) left out of the term. */
  exclude?: string[];
  /** Accounts left out by name, with everything under them. */
  excludeAccounts?: string[];
  measure: Measure;
  side: Side;
  /** Split the side by party (rows of the trial balance by party). */
  byParty?: boolean;
  /** −1 to subtract it (a contra line shown in brackets). Default 1. */
  sign?: 1 | -1;
  /**
   * #108, with measure `byColumn`: the side an increase is on. `debit`
   * (default) for assets, `credit` for depreciation, liabilities, equity.
   */
  nature?: 'debit' | 'credit';
  /**
   * #108, with measure `byColumn`: in `increase` and `decrease`, the term's
   * accounts are netted first (their movements in the nature), and the net
   * is an increase or a decrease: the year's profit not yet closed, from
   * the income and expense accounts, is one figure, not their gross sums.
   */
  groupNet?: boolean;
  /**
   * #110 (core2 r135): the term is read in these columns only (B01a-DN's
   * 420b: the quarter's profit in `current`, the annual reading in
   * `opening`).
   */
  columns?: FormColumn[];
  /**
   * #110 (core2 r135), an interim position form (B01a-DN): the term's
   * movement over the reporting period (the quarter, or the first half),
   * not at the column's date; the opening entries that start the books in
   * it are balances brought in, never a movement.
   */
  reportingPeriod?: true;
}

export type StatementName =
  | 'profitAndLoss'
  | 'balanceSheet'
  | 'cashFlow'
  | 'changesInEquity'
  /** India's GSTR-3B figures, from the GST register (#24). */
  | 'gstr3b';

/**
 * #108: where in get_cash_flow_statement a `cashFlow` term reads.
 * - a section of lines: `adjustments` and `workingCapital` (operating),
 *   `investing`, `financing`; `unclassified` (its accounts);
 * - a figure: `netProfit`, `exchangeEffect`, `openingCash`,
 *   `openingBalances` (#85), `closingCash`, `netCashFromActivities`.
 * Each is the statement's total over the column's period.
 */
export type CashFlowFrom =
  | 'adjustments'
  | 'workingCapital'
  | 'investing'
  | 'financing'
  | 'unclassified'
  | 'netProfit'
  | 'exchangeEffect'
  | 'openingCash'
  | 'openingBalances'
  | 'closingCash'
  | 'netCashFromActivities';

export interface CashFlowTerm {
  from: CashFlowFrom;
  /** A section: only these lines (their keys), or all but `excludeLines`. */
  lines?: string[];
  excludeLines?: string[];
  /**
   * A section: only the parts of accounts whose code (accountNumber, or
   * its nearest numbered ancestor's) starts with one of these, and not with
   * one of `exclude`. A line with no accounts (an adjustment such as
   * realisedExchangeOnCash) is one part with no code: `prefixes` leave it
   * out, `exclude` keeps it.
   */
  prefixes?: string[];
  exclude?: string[];
  /**
   * A section: only the parts that are receipts (`in`, positive) or
   * payments (`out`, negative), per account, so one line can split into
   * the form's "cash received" and "cash paid".
   */
  side?: 'in' | 'out';
  /** −1 to subtract it. Default 1. */
  sign?: 1 | -1;
}

export type LineSource =
  | { kind: 'accounts'; terms: AccountTerm[] }
  | { kind: 'cashFlow'; terms: CashFlowTerm[] }
  | { kind: 'formula'; expression: string }
  | {
      kind: 'statement';
      statement: StatementName;
      /**
       * A path into the tool's result: dotted keys, and `[key=value]` to pick
       * an array element, e.g. `netProfit.total`,
       * `equity.profitForPeriod`, `rows[row=profitClosed].amounts.retainedEarnings`.
       */
      path: string;
      sign?: 1 | -1;
    }
  | { kind: 'none'; reason: string };

export interface FormLine {
  code: string;
  label: Label;
  /** Indent level for display (0 = section). */
  level?: number;
  /** A form's notes column (e.g. thuyết minh "V.01"), if it prints one. */
  note?: string;
  /** A total no other line refers to (e.g. 200, 500, 60). */
  top?: boolean;
  /** Shown for information; no total refers to it (e.g. "of which"). */
  memo?: boolean;
  /**
   * core2 r127: a line with no source that someone else fills says who,
   * in words, where its figures would be (the result, the CSV, the PDF):
   * "The accountant writes this note." (regional/forms/fill.ts).
   */
  fill?: Label;
  /**
   * #108: a figure only a check reads (e.g. B03-DNN's 70 against B01a-DNN's
   * 110): in the result, flagged, but not printed (CSV, PDF).
   */
  checkOnly?: boolean;
  /**
   * Task vn10 (#108): a line the printed form doesn't have, shown only when
   * it has something to say: left out of the result, and so of the page, the
   * CSV and the PDF, when its figure (unrounded) is zero in every column.
   * Totals and checks read it either way.
   */
  onlyWithBalance?: true;
  /**
   * #108: the columns the line is filled in; blank in the others (B09-DNN's
   * net book value: at the period's start and end, not its movements).
   */
  onlyColumns?: FormColumn[];
  /**
   * Task vn10 (issue 205): loan interest, the expense or what was paid: read
   * from the accounts the owner ticked (agent-tools/forms/interest.ts). Until
   * some are, `source` stands: none, with the reason.
   */
  interest?: 'expense' | 'paid';
  /**
   * #116 (116-4), Circular 58's B01/B02-DNSN: the books (ids, e.g.
   * VN-S2d-DNSN) the form's instructions read the line from; the line's
   * figure is the ledger's, which those books tie to.
   */
  books?: string[];
  source: LineSource;
}

/**
 * A tie the form must hold, e.g. B01a's 200 = 500 (total assets = total
 * sources). The engine reports each one per column (`checks` in the result),
 * so a page shows any form's checks without a rule of its own.
 */
export interface FormCheck {
  /** Stable id, e.g. "assets-equal-sources". */
  id: string;
  label: Label;
  /** Two line codes whose amounts must be equal in every column. */
  lines: [string, string];
  /**
   * core2 r125 (lead's answer to r124's question 1): said on the check, in
   * a column whose period the books start inside (their earliest live row
   * after its first day, on or before its last): `{date}` is that day. The
   * check still compares; this says why it can't tie.
   */
  booksStartLateNote?: Label;
}

/** A TT133 company's own account for loans made (issue 198). */
export const LOANS_MADE_NUMBER = '12883';
/**
 * Issue 205: how a loan interest line gets its figure, at the end of its
 * reason. A form presented in VND from books in another currency doesn't read
 * the accounts ticked (engine.ts), and says so in its place.
 */
export const INTEREST_TICK =
  'Give the figure from the loan records, or open an account for interest numbered under 635 (such as 6351), and the owner ticks it on this form.';
export const INTEREST_TICK_VND =
  "Give the figure from the loan records: a form presented in VND from books in another currency doesn't read the accounts ticked for interest.";

/**
 * What its balance is read as, shown in a line's source: still under 128 and
 * 1288 for other forms.
 */
export const LOANS_MADE_CODE = '12883 (cho vay)';
/** How to open it, in the forms' notes; left out once the company has it. */
export const LOANS_MADE_HOW =
  'To have Pacioli do it, open account 12883 under 128 with "cho vay" or "loan" in its name from the start (a name can\'t be changed once the account is used), and move the loans to it from 1288 by a journal entry, which a person approves. Last year\'s column keeps them where they were then, and the long-term part stays for your accountant.';

export interface FormDefinition {
  /** Stable id, e.g. "VN-B01a-DNN". */
  id: string;
  country: string;
  name: Label;
  /** The rule it follows, e.g. "Thông tư 133/2016/TT-BTC, Phụ lục 1". */
  basis: string;
  /** `preview` until a local accountant has reviewed the mapping. */
  status: 'preview' | 'reviewed';
  statusNote?: string;
  /** `position`: at a date (asOf). `period`: for fromDate..toDate. */
  kind: FormKind;
  columns: FormColumn[];
  columnLabels: Partial<Record<FormColumn, Label>>;
  /**
   * core2 116-3 (verifier-2 r127 S3 1), a cash flow form (B03): when the
   * books start inside a period, after its first day, with an opening
   * entry, that entry is balances brought in (the cash flow statement's
   * 60), so the account lines leave its rows out of the period (01's
   * profit, 16's tax paid). A P&L form over such a span keeps them (B02
   * reads the year's revenue).
   */
  openingBroughtIn?: boolean;
  /**
   * Task vn10 (#108, #110), Vietnam's B03: the cash flow statement's
   * investing and financing lines show cash that moved, received and paid
   * apart (agent-tools/forms/cashLines.ts). Other forms read the statement
   * as it is.
   */
  cashLines?: boolean;
  /**
   * #116 (116-4), Circular 58's B01/B02-DNSN: the result says when the
   * statements are due for the company's micro tax group at the period's
   * end (regional/vnMicro.ts MICRO_GROUPS' `statements`): the fiscal year's
   * end + dueDays for groups 2 and 4, none for groups 1 and 3.
   */
  microStatements?: boolean;
  /** Period forms: leave year-end closing entries out of movements. */
  excludeClosingEntries?: boolean;
  /**
   * With excludeClosingEntries: accounts the chart uses only to close (codes
   * or names, e.g. TT133's 911). Every journal entry with a row on one of
   * them is left out too, so a close made with ordinary journal entries, or
   * imported with the books, does not count as revenue or cost.
   */
  closingAccounts?: string[];
  /** Labels of the CSV's fixed columns, in the form's language. */
  csvHeaders: { label: string; code: string; note: string };
  /**
   * The accounts every account line together must cover: the coverage
   * report lists the chart's leaf accounts of these root types that no
   * account term takes (or that two terms take on the same side).
   */
  coverage: {
    rootTypes: string[];
    exclude?: string[];
    /**
     * Task vn10 (#108): for a note, which reads a few accounts only: a leaf
     * account is in the report when the form (its checks too) reads it or an
     * account above it, but no line takes it. One numbered unlike its
     * parent (900 under 156) is missed by the line and by its check alike.
     * `exclude`: what a check reads that another note's lines take.
     */
    underRead?: boolean;
  };
  /**
   * Issue 198, Circular 133 (Điều 81): loans made, kept in 1288, belong under
   * other receivables. The forms tell them apart when they are in an account
   * numbered `LOANS_MADE_NUMBER` whose name says loans; that account, and
   * every account under it, are then read as `LOANS_MADE_CODE`.
   * `now` and `right`: where the form has it without that name, and with it.
   */
  loansMade?: { now: string; right: string };
  /** When this form applies to a company (e.g. its chart has 911 and 4212). */
  appliesTo: {
    country?: string;
    accountCodes?: string[];
    /** Accounts (by name) the chart must have, for charts without codes. */
    accountNames?: string[];
    /**
     * #110: organization types the form is not for, though the chart has
     * the accounts above (Circular 133's forms on a Circular 99 company,
     * whose chart also has 911 and 4212). Such a company is refused it.
     */
    exceptOrganizationTypes?: string[];
    /**
     * Task 112b (the lead, 12-09): not for a company whose type keeps the
     * chart hidden underneath (`hiddenChart` in models/organizationType:
     * household, micro). Circular 133's DNN books and forms: such a type
     * keeps its own circular's books instead.
     */
    exceptHiddenChart?: boolean;
    /**
     * #110 part 2: the only organization types the form is for (Circular
     * 99's B01-DN, B02-DN, B03-DN: tt99). Any other company, one with no
     * stored type included, is refused it. #112: Circular 152's books
     * (household) use it too.
     */
    organizationTypes?: string[];
  };
  lines: FormLine[];
  /** Ties the form must hold (see FormCheck). */
  checks?: FormCheck[];
  /**
   * #110 (core2 r135), Circular 99's interim statements (Art. 15(2)): read
   * for one quarter of the fiscal year (the fourth too) or its first half,
   * given as fromDate..toDate whatever the kind (a position form is at
   * toDate); any other period is refused, and list_statutory_forms says
   * which periods it is for. Column labels may say `{period}` ("Quý II",
   * "6 tháng đầu năm") and `{unit}` ("quý", "kỳ"). `readings`: where the
   * text is silent or unclear, the reading shown, in owner words, with the
   * question (an id for the team, never shown to an owner).
   */
  /**
   * #110 (core2 r136), a condensed form (Circular 99's B01b/B02b/B03b-DN):
   * the full form's lines are evaluated, and only these are given (in this
   * order), with the lines only a check reads: the condensed form's figures
   * are the full form's, line for line.
   */
  shownLines?: string[];
  /** Task vn10: the full form whose line numbers a condensed one's notices use. */
  fullForm?: string;
  interim?: {
    readings: {
      question: string;
      words: Label;
      /**
       * Said only for this kind of period (the first half's columns), or
       * (core2 r137) when the fiscal year or the one before isn't 12 months.
       */
      on?: 'quarter' | 'half' | 'longYear';
    }[];
    /** core2 r136b: the set it belongs to (Art. 16(1)); none for B09a. */
    set?: 'full' | 'condensed';
  };
  /**
   * #108: `transposed` prints the lines as columns and the columns as rows
   * (CSV, PDF), as B09-DNN's owners' equity table is laid out; the result
   * keeps lines × columns.
   */
  layout?: 'transposed';
}

/* ------------------------------------------------------------------ */
/* Account tables (#108: F01-DNN)                                      */
/* ------------------------------------------------------------------ */

/** An account table's six columns: each balance and the movements, Dr | Cr. */
export type AccountTableColumn =
  | 'openingDebit'
  | 'openingCredit'
  | 'periodDebit'
  | 'periodCredit'
  | 'closingDebit'
  | 'closingCredit';

/**
 * #108: a form that is a table of accounts, not lines (Vietnam's F01-DNN,
 * Bảng cân đối tài khoản): one row per account of the chart down to
 * `maxLevel`, in code order, from the country's trial balance, and a total
 * row. Its checks compare two columns of the total (debits = credits).
 * get_statutory_form gives it in the shape of a lines form: lines are the
 * accounts (code = the account number), the columns are the six.
 */
export interface AccountTableDefinition {
  id: string;
  country: string;
  name: Label;
  basis: string;
  status: 'preview' | 'reviewed';
  statusNote?: string;
  kind: 'period';
  /** The trial balance it reads (one so far: Vietnam's, by TT133 code). */
  table: 'tt133TrialBalance';
  /** The deepest account level shown (1: 111, 112; 2: 1111, 1121). */
  maxLevel: number;
  /**
   * #108 (r121): accounts whose balances are not netted across objects: an
   * object's debit balance goes to Nợ and another's credit balance to Có.
   * `byParty`: per party (131, 331); `byAccount`: per account below the
   * code (1388, 333, 334, 338). The others net as the trial balance does.
   */
  bothSides?: { byParty: string[]; byAccount: string[] };
  columns: AccountTableColumn[];
  columnLabels: Record<AccountTableColumn, Label>;
  totalLabel: Label;
  csvHeaders: { code: string; name: string };
  appliesTo: FormDefinition['appliesTo'];
  checks: {
    id: string;
    label: Label;
    /** Two columns of the total row that must be equal. */
    columns: [AccountTableColumn, AccountTableColumn];
  }[];
}
