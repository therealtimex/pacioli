import { DateTime } from 'luxon';
import { AccountRootType } from 'models/baseModels/Account/types';
import { Money } from 'pesa';
import { BaseField, FieldType, RawValue } from 'schemas/types';

export type ExportExtention = 'csv' | 'json';

export interface ReportCell {
  bold?: boolean;
  italics?: boolean;
  align?: 'left' | 'right' | 'center';
  width?: number;
  value: string;
  rawValue: RawValue | undefined | Date;
  indent?: number;
  color?: 'red' | 'green';
}

export interface ReportRow {
  cells: ReportCell[];
  level?: number;
  isGroup?: boolean;
  isEmpty?: boolean;
  folded?: boolean;
  foldedBelow?: boolean;
}
export type ReportData = ReportRow[];
export interface ColumnField extends Omit<BaseField, 'fieldtype'> {
  fieldtype: FieldType;
  align?: 'left' | 'right' | 'center';
  width?: number;
}

export type BalanceType = 'Credit' | 'Debit';
export type Periodicity = 'Monthly' | 'Quarterly' | 'Half Yearly' | 'Yearly';
export interface FinancialStatementOptions {
  rootType: AccountRootType;
  fromDate: string;
  toDate: string;
  balanceMustBe?: BalanceType;
  periodicity?: Periodicity;
  accumulateValues?: boolean;
}

export interface RawLedgerEntry {
  name: string;
  account: string;
  date: string;
  debit: string;
  credit: string;
  referenceType: string;
  referenceName: string;
  party: string;
  reverted: number;
  reverts: string;
  [key: string]: RawValue;
}

export interface LedgerEntry {
  index?: string;
  name: number;
  account: string;
  date: Date | null;
  /** Signed, exact: the stored ledger value (a negative amount stays negative). */
  debit: Money | null;
  credit: Money | null;
  balance: Money | null;
  referenceType: string;
  referenceName: string;
  party: string;
  reverted: boolean;
  reverts: string;
  /** #42: the row's cost centre and project (income and expense rows only). */
  costCenter?: string | null;
  project?: string | null;
  /** #90: the row's donor restriction (income and 32xx rows only). */
  donorRestriction?: string | null;
}

/**
 * #42 P3: which rows a ledger report keeps by dimension. Undefined: no
 * filter; null: the rows without one ("unassigned"); a cost centre: its
 * rows and its descendants'.
 */
export interface DimensionFilter {
  costCenter?: string | null;
  project?: string | null;
  /**
   * #90: a net asset class: `withDonorRestrictions`, the rows naming a donor
   * restriction; `withoutDonorRestrictions`, the rows naming none.
   */
  netAssetClass?: 'withoutDonorRestrictions' | 'withDonorRestrictions';
}

export type GroupedMap = Map<string, LedgerEntry[]>;

export type DateRange = { fromDate: DateTime; toDate: DateTime };
/** Exact sums per date range (`balance`, or `debit` / `credit`). */
export type ValueMap = Map<DateRange, Record<string, Money>>;

export interface Account {
  name: string;
  rootType: AccountRootType;
  isGroup: boolean;
  parentAccount: string | null;
  /** Pacioli (Spike 08): the account type (Bank, Receivable, …) and code. */
  accountType?: string | null;
  accountNumber?: string | null;
}

export type AccountTree = Record<string, AccountTreeNode>;
export interface AccountTreeNode extends Account {
  children?: AccountTreeNode[];
  valueMap?: ValueMap;
  prune?: boolean;
}

export type AccountList = AccountListNode[];
export interface AccountListNode extends Account {
  valueMap?: ValueMap;
  level?: number;
}

export type AccountNameValueMapMap = Map<string, ValueMap>;
export type BasedOn = 'Fiscal Year' | 'Until Date' | 'Date Range';

export interface TreeNode {
  name: string;
  children?: TreeNode[];
}

export type Tree = Record<string, TreeNode>;

export type RootTypeRow = {
  rootType: AccountRootType;
  rootNodes: AccountTreeNode[];
  rows: ReportData;
};