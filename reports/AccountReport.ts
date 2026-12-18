import { companyTodaySync } from 'models/companyTimeZone';
import { Fyo, t } from 'fyo';
import { cloneDeep } from 'lodash';
import { DateTime } from 'luxon';
import { AccountRootType } from 'models/baseModels/Account/types';
import { isCredit } from 'models/helpers';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { toCalendarDate } from 'utils/dates';
import { LedgerReport } from 'reports/LedgerReport';
import {
  Account,
  AccountList,
  AccountListNode,
  AccountNameValueMapMap,
  AccountTree,
  AccountTreeNode,
  BasedOn,
  ColumnField,
  DateRange,
  GroupedMap,
  LedgerEntry,
  Periodicity,
  ReportCell,
  ReportData,
  ReportRow,
  ValueMap,
} from 'reports/types';
import { Field } from 'schemas/types';
import { getMapFromList } from 'utils';
import { QueryFilter } from 'utils/db/types';

export const ACC_NAME_WIDTH = 2;
export const ACC_BAL_WIDTH = 1.25;

export abstract class AccountReport extends LedgerReport {
  /** With basedOn 'Date Range': the first day of the first period. */
  fromDate?: string;
  /** The last day (inclusive). */
  toDate?: string;
  count = 3;
  fromYear?: number;
  toYear?: number;
  consolidateColumns = false;
  hideGroupAmounts = false;
  periodicity: Periodicity = 'Monthly';
  basedOn: BasedOn = 'Until Date';

  _rawData: LedgerEntry[] = [];
  _dateRanges?: DateRange[];

  accountMap?: Record<string, Account>;

  async setDefaultFilters(): Promise<void> {
    if (this.basedOn === 'Until Date' && !this.toDate) {
      this.toDate = DateTime.fromISO(companyTodaySync(this.fyo))
        .plus({ days: 1 })
        .toISODate();
    }

    if (this.basedOn === 'Fiscal Year' && !this.toYear) {
      this.fromYear = DateTime.fromISO(companyTodaySync(this.fyo)).year;
      this.toYear = this.fromYear + 1;
    }

    if (this.basedOn === 'Date Range') {
      this.toDate ??= companyTodaySync(this.fyo);
      this.fromDate ??= DateTime.fromISO(this.toDate)
        .minus({ months: monthsMap[this.periodicity] * (this.count || 1) })
        .plus({ days: 1 })
        .toISODate();
    }

    await this._setDateRanges();
  }

  async _setDateRanges() {
    this._dateRanges = await this._getDateRanges();
  }

  getRootNodes(
    rootType: AccountRootType,
    accountTree: AccountTree
  ): AccountTreeNode[] | undefined {
    const rootNodeList = Object.values(accountTree);
    return rootNodeList.filter((n) => n.rootType === rootType);
  }

  getEmptyRow(): ReportRow {
    const columns = this.getColumns();
    return {
      isEmpty: true,
      cells: columns.map(
        (c) =>
          ({
            value: '',
            rawValue: '',
            width: c.width,
            align: 'left',
          } as ReportCell)
      ),
    };
  }

  getTotalNode(rootNodes: AccountTreeNode[], name: string): AccountListNode {
    /**
     * Pacioli (Spike 08): the roots' own rolled-up values. Upstream summed
     * the tree's leaves, which left out rows posted on a group account and
     * emptied each root's `children` as it walked them (`shift()`).
     */
    const totalMap: ValueMap = new Map();
    for (const key of this._dateRanges!) {
      let total = this.fyo.pesa(0);
      for (const node of rootNodes) {
        total = total.add(node.valueMap?.get(key)?.balance ?? 0);
      }
      totalMap.set(key, { balance: total });
    }

    return { name, valueMap: totalMap, level: 0 } as AccountListNode;
  }

  getReportRowsFromAccountList(accountList: AccountList): ReportData {
    return accountList.map((al) => {
      return this.getRowFromAccountListNode(al);
    });
  }

  getRowFromAccountListNode(al: AccountListNode) {
    const nameCell = {
      value: al.name,
      rawValue: al.name,
      align: 'left',
      width: ACC_NAME_WIDTH,
      bold: !al.level,
      indent: al.level ?? 0,
    } as ReportCell;

    const balanceCells = this._dateRanges!.map((k) => {
      const balance = al.valueMap?.get(k)?.balance ?? this.fyo.pesa(0);
      // Sums are exact (pesa); rawValue is a number only for the UI/export.
      const rawValue = balance.float;
      let value = this.fyo.format(balance, 'Currency');
      if (this.hideGroupAmounts && al.isGroup) {
        value = '';
      }

      return {
        rawValue,
        value,
        align: 'right',
        width: ACC_BAL_WIDTH,
      } as ReportCell;
    });

    return {
      cells: [nameCell, balanceCells].flat(),
      level: al.level,
      isGroup: !!al.isGroup,
      folded: false,
      foldedBelow: false,
    } as ReportRow;
  }

  async _getGroupedByDateRanges(
    map: GroupedMap
  ): Promise<AccountNameValueMapMap> {
    const accountValueMap: AccountNameValueMapMap = new Map();
    if (!this.accountMap) {
      await this._setAndReturnAccountMap();
    }

    for (const account of map.keys()) {
      const valueMap: ValueMap = new Map();

      /**
       * Set Balance for every DateRange key
       */
      for (const entry of map.get(account)!) {
        const key = this._getRangeMapKey(entry);
        if (key === null) {
          continue;
        }

        if (!this.accountMap?.[entry.account]) {
          await this._setAndReturnAccountMap(true);
        }

        const totalBalance = valueMap.get(key)?.balance ?? this.fyo.pesa(0);
        const balance = (entry.debit ?? this.fyo.pesa(0)).sub(
          entry.credit ?? 0
        );
        const rootType = this.accountMap![entry.account]?.rootType;

        if (isCredit(rootType)) {
          valueMap.set(key, { balance: totalBalance.sub(balance) });
        } else {
          valueMap.set(key, { balance: totalBalance.add(balance) });
        }
      }
      accountValueMap.set(account, valueMap);
    }

    return accountValueMap;
  }

  async _getAccountTree(rangeGroupedMap: AccountNameValueMapMap) {
    const accountTree = cloneDeep(
      await this._setAndReturnAccountMap()
    ) as AccountTree;

    setPruneFlagOnAccountTreeNodes(accountTree);
    setValueMapOnAccountTreeNodes(accountTree, rangeGroupedMap);
    setChildrenOnAccountTreeNodes(accountTree);
    deleteNonRootAccountTreeNodes(accountTree);
    pruneAccountTree(accountTree);

    return accountTree;
  }

  async _setAndReturnAccountMap(force = false) {
    if (this.accountMap && !force) {
      return this.accountMap;
    }

    const accountList: Account[] = (
      await this.fyo.db.getAllRaw('Account', {
        fields: [
          'name',
          'rootType',
          'isGroup',
          'parentAccount',
          'accountType',
          'accountNumber',
        ],
        // #89 v2 (Product/UX S3 1): the chart's own order. The default
        // (`created` descending) listed lines backwards, and setup makes a
        // whole chart within a few milliseconds, so ties fell anywhere:
        // Indirect before Direct Income, Retained Earnings before Capital
        // Stock. Setup creates a chart depth first in its file's order,
        // so insertion order (rowid) is that order; accountOrder then puts
        // numbered siblings in number order.
        orderBy: 'rowid',
        order: 'asc',
      })
    ).map((rv) => ({
      name: rv.name as string,
      rootType: rv.rootType as AccountRootType,
      isGroup: Boolean(rv.isGroup),
      parentAccount: rv.parentAccount as string | null,
      accountType: (rv.accountType as string) || null,
      accountNumber: (rv.accountNumber as string) || null,
    }));

    const accountMap = getMapFromList(accountOrder(accountList), 'name');
    this.accountMap = accountMap;
    return accountMap;
  }

  _getRangeMapKey(entry: LedgerEntry): DateRange | null {
    const entryDate = DateTime.fromISO(
      entry.date!.toISOString().split('T')[0]
    ).toMillis();

    for (const dr of this._dateRanges!) {
      const toDate = dr.toDate.toMillis();
      const fromDate = dr.fromDate.toMillis();

      if (entryDate >= fromDate && entryDate < toDate) {
        return dr;
      }
    }

    return null;
  }

  // Fix arythmetic on dates when adding or substracting months. If the
  // reference date was the last day in month, ensure that the resulting date is
  // also the last day.
  _fixMonthsJump(refDate: DateTime, date: DateTime): DateTime {
    if (refDate.day == refDate.daysInMonth && date.day != date.daysInMonth) {
      return date.set({ day: date.daysInMonth });
    } else {
      return date;
    }
  }

  async _getDateRanges(): Promise<DateRange[]> {
    const endpoints = await this._getFromAndToDates();
    const fromDate = DateTime.fromISO(endpoints.fromDate);
    const toDate = DateTime.fromISO(endpoints.toDate);

    if (this.consolidateColumns) {
      return [
        {
          toDate,
          fromDate,
        },
      ];
    }

    const months: number = monthsMap[this.periodicity];
    if (this.basedOn === 'Date Range') {
      return getForwardDateRanges(fromDate, toDate, months);
    }

    const dateRanges: DateRange[] = [
      {
        toDate,
        fromDate: this._fixMonthsJump(toDate, toDate.minus({ months })),
      },
    ];

    let count = this.count ?? 1;
    if (this.basedOn === 'Fiscal Year') {
      count = Math.ceil(((this.toYear! - this.fromYear!) * 12) / months);
    }

    for (let i = 1; i < count; i++) {
      const lastRange = dateRanges.at(-1)!;
      dateRanges.push({
        toDate: lastRange.fromDate,
        fromDate: this._fixMonthsJump(
          toDate,
          lastRange.fromDate.minus({ months })
        ),
      });
    }

    return dateRanges.sort((b, a) => b.toDate.toMillis() - a.toDate.toMillis());
  }

  async _getFromAndToDates() {
    let toDate: string;
    let fromDate: string;

    if (this.basedOn === 'Date Range') {
      toDate = DateTime.fromISO(this.toDate!).plus({ days: 1 }).toISODate();
      fromDate = this.fromDate!;
    } else if (this.basedOn === 'Until Date') {
      toDate = DateTime.fromISO(this.toDate!).plus({ days: 1 }).toISODate();
      const months = monthsMap[this.periodicity] * Math.max(this.count ?? 1, 1);
      fromDate = DateTime.fromISO(this.toDate!).minus({ months }).toISODate();
    } else {
      const fy = await getFiscalEndpoints(
        this.toYear!,
        this.fromYear!,
        this.fyo
      );
      toDate = DateTime.fromISO(fy.toDate).plus({ days: 1 }).toISODate();
      fromDate = fy.fromDate;
    }

    return { fromDate, toDate };
  }

  async _getQueryFilters(): Promise<QueryFilter> {
    const filters: QueryFilter = {};
    const { fromDate, toDate } = await this._getFromAndToDates();

    const dateFilter: string[] = [];
    dateFilter.push('<', toDate);
    dateFilter.push('>=', fromDate);

    filters.date = dateFilter;
    filters.reverted = false;
    return filters;
  }

  getFilters(): Field[] {
    const periodNameMap: Record<Periodicity, string> = {
      Monthly: t`Months`,
      Quarterly: t`Quarters`,
      'Half Yearly': t`Half Years`,
      Yearly: t`Years`,
    };

    const filters = [
      {
        fieldtype: 'Select',
        options: [
          { label: t`Fiscal Year`, value: 'Fiscal Year' },
          { label: t`Until Date`, value: 'Until Date' },
          { label: t`Date Range`, value: 'Date Range' },
        ],
        label: t`Based On`,
        fieldname: 'basedOn',
      },
      {
        fieldtype: 'Select',
        options: [
          { label: t`Monthly`, value: 'Monthly' },
          { label: t`Quarterly`, value: 'Quarterly' },
          { label: t`Half Yearly`, value: 'Half Yearly' },
          { label: t`Yearly`, value: 'Yearly' },
        ],
        label: t`Periodicity`,
        fieldname: 'periodicity',
      },
      ,
    ] as Field[];

    let dateFilters = [
      {
        fieldtype: 'Int',
        fieldname: 'fromYear',
        placeholder: t`From Year`,
        label: t`From Year`,
        minvalue: 2000,
        required: true,
      },
      {
        fieldtype: 'Int',
        fieldname: 'toYear',
        placeholder: t`To Year`,
        label: t`To Year`,
        minvalue: 2000,
        required: true,
      },
    ] as Field[];

    if (this.basedOn === 'Until Date') {
      dateFilters = [
        {
          fieldtype: 'Date',
          fieldname: 'toDate',
          placeholder: t`To Date`,
          label: t`To Date`,
          required: true,
        },
        {
          fieldtype: 'Int',
          fieldname: 'count',
          minvalue: 1,
          placeholder: t`Number of ${periodNameMap[this.periodicity]}`,
          label: t`Number of ${periodNameMap[this.periodicity]}`,
          required: true,
        },
      ] as Field[];
    }

    if (this.basedOn === 'Date Range') {
      dateFilters = [
        {
          fieldtype: 'Date',
          fieldname: 'fromDate',
          placeholder: t`From Date`,
          label: t`From Date`,
          required: true,
        },
        {
          fieldtype: 'Date',
          fieldname: 'toDate',
          placeholder: t`To Date`,
          label: t`To Date`,
          required: true,
        },
      ] as Field[];
    }

    return [
      filters,
      dateFilters,
      {
        fieldtype: 'Check',
        label: t`Consolidate Columns`,
        fieldname: 'consolidateColumns',
      } as Field,
      {
        fieldtype: 'Check',
        label: t`Hide Group Amounts`,
        fieldname: 'hideGroupAmounts',
      } as Field,
    ].flat();
  }

  getColumns(): ColumnField[] {
    const columns = [
      {
        label: t`Account`,
        fieldtype: 'Link',
        fieldname: 'account',
        align: 'left',
        width: ACC_NAME_WIDTH,
      },
    ] as ColumnField[];

    const dateColumns = this._dateRanges!.sort(
      (a, b) => b.toDate.toMillis() - a.toDate.toMillis()
    ).map((d) => {
      const toDate = d.toDate.minus({ days: 1 });
      const label = this.fyo.format(toDate.toJSDate(), 'Date');

      return {
        label,
        fieldtype: 'Data',
        fieldname: 'toDate',
        align: 'right',
        width: ACC_BAL_WIDTH,
      } as ColumnField;
    });

    return [columns, dateColumns].flat();
  }

  metaFilters: string[] = ['basedOn'];
}

export async function getFiscalEndpoints(
  toYear: number,
  fromYear: number,
  fyo: Fyo
) {
  // Pacioli (WP1.3): the stored value is a calendar date; in the process
  // that ran setupInstance the cached doc still holds the input string.
  const monthDay = (value: unknown) =>
    toCalendarDate(value as Date | string)?.slice(5) ?? '01-01';

  const fys = await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'fiscalYearStart'
  );
  const fye = await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'fiscalYearEnd'
  );

  /**
   * Get the month and the day, and
   * prepend with the passed year.
   */
  const fromDate = `${fromYear}-${monthDay(fys)}`;
  const toDate = `${toYear}-${monthDay(fye)}`;

  return { fromDate, toDate };
}

/**
 * Pacioli (Spike 08): periods of `months` from `fromDate` forward, the last
 * one cut at `toDate` (exclusive). Each period starts `months` after the
 * range's start (Jan 31 + 1 month is Feb 28, + 2 months is Mar 31).
 */
export function getForwardDateRanges(
  fromDate: DateTime,
  toDate: DateTime,
  months: number
): DateRange[] {
  const ranges: DateRange[] = [];
  for (let i = 0; ; i++) {
    const start = fromDate.plus({ months: months * i });
    if (start.toMillis() >= toDate.toMillis()) {
      break;
    }

    const next = fromDate.plus({ months: months * (i + 1) });
    ranges.push({
      fromDate: start,
      toDate: next.toMillis() > toDate.toMillis() ? toDate : next,
    });
  }

  return ranges;
}

export const monthsMap: Record<Periodicity, number> = {
  Monthly: 1,
  Quarterly: 3,
  'Half Yearly': 6,
  Yearly: 12,
};

function setPruneFlagOnAccountTreeNodes(accountTree: AccountTree) {
  for (const account of Object.values(accountTree)) {
    account.prune = true;
  }
}

function setValueMapOnAccountTreeNodes(
  accountTree: AccountTree,
  rangeGroupedMap: AccountNameValueMapMap
) {
  for (const name of rangeGroupedMap.keys()) {
    if (!accountTree[name]) {
      continue;
    }

    const valueMap = rangeGroupedMap.get(name)!;
    /**
     * Pacioli (Spike 08): add the account's own rows to what its children
     * may already have rolled up into it. Upstream assigned them, so rows
     * posted on a group account replaced its children's totals whenever the
     * group came after a child in the ledger.
     */
    accountTree[name].valueMap = addValueMaps(
      accountTree[name].valueMap,
      valueMap
    );
    accountTree[name].prune = false;

    /**
     * Set the update the parent account values recursively
     * also prevent pruning of the parent accounts.
     */
    let parentAccountName: string | null = accountTree[name].parentAccount;

    while (parentAccountName !== null) {
      parentAccountName = updateParentAccountWithChildValues(
        accountTree,
        parentAccountName,
        valueMap
      );
    }
  }
}

function addValueMaps(target: ValueMap | undefined, values: ValueMap) {
  const out: ValueMap = new Map();
  for (const [key, value] of target ?? []) {
    out.set(key, { ...value });
  }

  for (const [key, value] of values) {
    const sum: Record<string, Money> = { ...(out.get(key) ?? {}) };
    for (const [field, amount] of Object.entries(value)) {
      sum[field] = sum[field] ? sum[field].add(amount) : amount.copy();
    }
    out.set(key, sum);
  }

  return out;
}

function updateParentAccountWithChildValues(
  accountTree: AccountTree,
  parentAccountName: string,
  valueMap: ValueMap
): string {
  const parentAccount = accountTree[parentAccountName];
  parentAccount.prune = false;
  parentAccount.valueMap ??= new Map();

  for (const key of valueMap.keys()) {
    const value = parentAccount.valueMap.get(key);
    const childValue = valueMap.get(key);
    const map: Record<string, Money> = {};

    for (const key of Object.keys(childValue!)) {
      const parentAmount = value?.[key];
      const childAmount = childValue?.[key];
      map[key] = parentAmount
        ? parentAmount.add(childAmount ?? 0)
        : childAmount!.copy();
    }
    parentAccount.valueMap.set(key, map);
  }

  return parentAccount.parentAccount!;
}

/**
 * Lead core2-task r119: the root types in the order a reader expects a
 * trial balance and the chart order (cash flow, changes in equity) in:
 * assets, liabilities, equity (net assets), income, expenses, whatever
 * order a chart file lists its roots in. Upstream's trial balance put
 * equity last, after expenses.
 */
export const READER_ROOT_ORDER: AccountRootType[] = [
  'Asset',
  'Liability',
  'Equity',
  'Income',
  'Expense',
];

/**
 * #89 v2: accounts in the statements' order. A statement lists each
 * group's children in the order they come here. Accounts with a number
 * come in number order (digit runs compared as numbers: "4800" after
 * "4340", "1021" after "1020"), before those without one; accounts
 * without a number keep the order given (the chart's, by insertion).
 */
export function accountOrder<T extends { accountNumber?: string | null }>(
  accounts: T[]
): T[] {
  const at = new Map(accounts.map((a, i) => [a, i]));
  return [...accounts].sort((a, b) => {
    if (a.accountNumber && b.accountNumber) {
      const c = a.accountNumber.localeCompare(b.accountNumber, 'en', {
        numeric: true,
      });
      if (c) return c;
    } else if (a.accountNumber || b.accountNumber) {
      return a.accountNumber ? -1 : 1;
    }
    return at.get(a)! - at.get(b)!;
  });
}

function setChildrenOnAccountTreeNodes(accountTree: AccountTree) {
  const parentNodes: Set<string> = new Set();

  for (const name of Object.keys(accountTree)) {
    const ac = accountTree[name];
    if (!ac.parentAccount) {
      continue;
    }

    accountTree[ac.parentAccount].children ??= [];
    accountTree[ac.parentAccount].children!.push(ac);

    parentNodes.add(ac.parentAccount);
  }
}

function deleteNonRootAccountTreeNodes(accountTree: AccountTree) {
  for (const name of Object.keys(accountTree)) {
    const ac = accountTree[name];
    if (!ac.parentAccount) {
      continue;
    }

    delete accountTree[name];
  }
}

function pruneAccountTree(accountTree: AccountTree) {
  for (const root of Object.keys(accountTree)) {
    if (accountTree[root].prune) {
      delete accountTree[root];
    }
  }

  for (const root of Object.keys(accountTree)) {
    accountTree[root].children = getPrunedChildren(
      accountTree[root].children ?? []
    );
  }
}

function getPrunedChildren(children: AccountTreeNode[]): AccountTreeNode[] {
  return children.filter((child) => {
    if (child.children?.length) {
      child.children = getPrunedChildren(child.children);
    }

    return !child.prune;
  });
}

export function convertAccountRootNodesToAccountList(
  rootNodes: AccountTreeNode[]
): AccountList {
  if (!rootNodes || rootNodes.length == 0) {
    return [];
  }

  const accountList: AccountList = [];
  for (const rootNode of rootNodes) {
    pushToAccountList(rootNode, accountList, 0);
  }
  return accountList;
}

function pushToAccountList(
  accountTreeNode: AccountTreeNode,
  accountList: AccountList,
  level: number
) {
  accountList.push({
    name: accountTreeNode.name,
    rootType: accountTreeNode.rootType,
    isGroup: accountTreeNode.isGroup,
    parentAccount: accountTreeNode.parentAccount,
    accountType: accountTreeNode.accountType ?? null,
    accountNumber: accountTreeNode.accountNumber ?? null,
    valueMap: accountTreeNode.valueMap,
    level,
  });

  const children = accountTreeNode.children ?? [];
  const childLevel = level + 1;

  for (const childNode of children) {
    pushToAccountList(childNode, accountList, childLevel);
  }
}
