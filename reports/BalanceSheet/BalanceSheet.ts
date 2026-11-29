import { t } from 'fyo';
import { DateTime } from 'luxon';
import {
  AccountRootType,
  AccountRootTypeEnum,
} from 'models/baseModels/Account/types';
import {
  AccountReport,
  convertAccountRootNodesToAccountList,
} from 'reports/AccountReport';
import { StatementSection } from 'reports/ProfitAndLoss/ProfitAndLoss';
import {
  AccountListNode,
  AccountNameValueMapMap,
  DateRange,
  GroupedMap,
  LedgerEntry,
  ReportData,
  ValueMap,
} from 'reports/types';
import { QueryFilter } from 'utils/db/types';

export interface BalanceSheetStatement {
  /** The columns, oldest first; each is the balance at the end of its range. */
  ranges: DateRange[];
  asset: StatementSection;
  liability: StatementSection;
  /** Equity accounts only; `totalEquity` adds the profit. */
  equity: StatementSection;
  /**
   * Income − expense over every live row up to the column's date. Frappe
   * Books posts no closing entries, so this is all profit not yet moved to
   * an equity account by a journal entry.
   */
  profit: AccountListNode;
  /** Equity accounts + profit. */
  totalEquity: AccountListNode;
  totalLiabilityAndEquity: AccountListNode;
}

/**
 * Pacioli (Spike 08): each column is the balance as at its date. Upstream
 * summed only the rows *inside* each column's range (the last N months for
 * "Until Date"), so a balance sheet left out everything posted before them
 * (opening balances, earlier sales) and did not balance; and it had no row
 * for the profit not yet closed into equity. Rows before the first column
 * now count in it, every column accumulates the ones before it, and the
 * profit is carried into equity.
 */
export class BalanceSheet extends AccountReport {
  static title = t`Balance Sheet`;
  static reportName = 'balance-sheet';
  loading = false;

  get rootTypes(): AccountRootType[] {
    return [
      AccountRootTypeEnum.Asset,
      AccountRootTypeEnum.Liability,
      AccountRootTypeEnum.Equity,
    ];
  }

  async _getQueryFilters(): Promise<QueryFilter> {
    const { toDate } = await this._getFromAndToDates();
    return { date: ['<', toDate], reverted: false };
  }

  _getRangeMapKey(entry: LedgerEntry): DateRange | null {
    const key = super._getRangeMapKey(entry);
    if (key) {
      return key;
    }

    const first = this._sortedRanges()[0];
    const entryDate = DateTime.fromISO(
      entry.date!.toISOString().split('T')[0]
    ).toMillis();
    return first && entryDate < first.fromDate.toMillis() ? first : null;
  }

  async _getGroupedByDateRanges(
    map: GroupedMap
  ): Promise<AccountNameValueMapMap> {
    const grouped = await super._getGroupedByDateRanges(map);
    const ranges = this._sortedRanges();
    for (const valueMap of grouped.values()) {
      let running = this.fyo.pesa(0);
      for (const range of ranges) {
        running = running.add(valueMap.get(range)?.balance ?? 0);
        valueMap.set(range, { balance: running });
      }
    }

    return grouped;
  }

  _sortedRanges(): DateRange[] {
    return [...(this._dateRanges ?? [])].sort(
      (a, b) => a.fromDate.toMillis() - b.fromDate.toMillis()
    );
  }

  async setReportData(filter?: string, force?: boolean) {
    this.loading = true;
    if (force || filter !== 'hideGroupAmounts') {
      await this._setRawData();
    }

    const statement = await this.getStatement();
    this.reportData = this.getReportDataFromStatement(statement);
    this.loading = false;
  }

  /**
   * The statement's figures from the loaded ledger rows (`_setRawData`),
   * shared by the report's rows and get_balance_sheet. Assets are debit −
   * credit; liabilities, equity and profit credit − debit.
   */
  async getStatement(): Promise<BalanceSheetStatement> {
    const map = this._getGroupedMap(true, 'account');
    const rangeGroupedMap = await this._getGroupedByDateRanges(map);
    const accountTree = await this._getAccountTree(rangeGroupedMap);
    const accountMap = await this._setAndReturnAccountMap();

    const section = (
      rootType: AccountRootType,
      totalName: string
    ): StatementSection => {
      const roots = this.getRootNodes(rootType, accountTree) ?? [];
      return {
        rootType,
        roots,
        accounts: convertAccountRootNodesToAccountList(roots),
        total: this.getTotalNode(roots, totalName),
      };
    };

    const asset = section(AccountRootTypeEnum.Asset, t`Total Asset (Debit)`);
    const liability = section(
      AccountRootTypeEnum.Liability,
      t`Total Liability (Credit)`
    );
    const equity = section(
      AccountRootTypeEnum.Equity,
      t`Total Equity (Credit)`
    );

    const zero = () => this.fyo.pesa(0);
    const profitMap: ValueMap = new Map();
    for (const key of this._dateRanges!) {
      let profit = zero();
      for (const [account, valueMap] of rangeGroupedMap) {
        const balance = valueMap.get(key)?.balance ?? zero();
        const rootType = accountMap[account]?.rootType;
        if (rootType === AccountRootTypeEnum.Income) {
          profit = profit.add(balance);
        } else if (rootType === AccountRootTypeEnum.Expense) {
          profit = profit.sub(balance);
        }
      }
      profitMap.set(key, { balance: profit });
    }

    const sumOf = (name: string, nodes: AccountListNode[]) => {
      const valueMap: ValueMap = new Map();
      for (const key of this._dateRanges!) {
        valueMap.set(key, {
          balance: nodes.reduce(
            (acc, n) => acc.add(n.valueMap?.get(key)?.balance ?? 0),
            zero()
          ),
        });
      }
      return { name, valueMap, level: 0 } as AccountListNode;
    };

    const profit = {
      name: t`Profit and Loss (not closed)`,
      valueMap: profitMap,
      level: 0,
    } as AccountListNode;
    const totalEquity = sumOf(t`Total Equity (Credit)`, [equity.total, profit]);

    return {
      ranges: this._sortedRanges(),
      asset,
      liability,
      equity,
      profit,
      totalEquity,
      totalLiabilityAndEquity: sumOf(t`Total Liability and Equity (Credit)`, [
        liability.total,
        totalEquity,
      ]),
    };
  }

  getReportDataFromStatement(statement: BalanceSheetStatement): ReportData {
    const { asset, liability, equity, profit } = statement;
    const emptyRow = this.getEmptyRow();
    const reportData: ReportData = [];
    for (const section of [asset, liability]) {
      if (!section.roots.length) {
        continue;
      }

      reportData.push(...this.getReportRowsFromAccountList(section.accounts));
      reportData.push(this.getRowFromAccountListNode(section.total));
      reportData.push(emptyRow);
    }

    reportData.push(...this.getReportRowsFromAccountList(equity.accounts));
    reportData.push(this.getRowFromAccountListNode(profit));
    reportData.push(this.getRowFromAccountListNode(statement.totalEquity));
    reportData.push(emptyRow);
    reportData.push(
      this.getRowFromAccountListNode(statement.totalLiabilityAndEquity)
    );

    return reportData;
  }
}
