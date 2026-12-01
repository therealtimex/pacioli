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
 * - `none`: a line the form has but Pacioli cannot fill yet (with why).
 *
 * The engine (agent-tools/forms/engine.ts) evaluates a form for its columns
 * and shows, for every line, the accounts and figures it was built from.
 * Definitions are validated (agent-tools/forms/validate.ts): codes unique,
 * formulas over existing lines and without cycles, every line reachable, and
 * a coverage report of the chart's accounts. See docs/statutory-forms.md.
 */

export type FormKind = 'position' | 'period';
export type FormColumn = 'current' | 'comparative' | 'opening';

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
 * - `debitMovement` / `creditMovement`: the period's gross debits / credits.
 */
export type Measure =
  | 'balance'
  | 'openingBalance'
  | 'movement'
  | 'debitMovement'
  | 'creditMovement';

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
}

export type StatementName =
  | 'profitAndLoss'
  | 'balanceSheet'
  | 'cashFlow'
  | 'changesInEquity'
  /** India's GSTR-3B figures, from the GST register (#24). */
  | 'gstr3b';

export type LineSource =
  | { kind: 'accounts'; terms: AccountTerm[] }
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
}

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
  coverage: { rootTypes: string[]; exclude?: string[] };
  /** When this form applies to a company (e.g. its chart has 911 and 4212). */
  appliesTo: {
    country?: string;
    accountCodes?: string[];
    /** Accounts (by name) the chart must have, for charts without codes. */
    accountNames?: string[];
  };
  lines: FormLine[];
  /** Ties the form must hold (see FormCheck). */
  checks?: FormCheck[];
}
