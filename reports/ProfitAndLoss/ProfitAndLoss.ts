import { t } from 'fyo';
import {
  AccountRootType,
  AccountRootTypeEnum,
} from 'models/baseModels/Account/types';
import {
  AccountReport,
  convertAccountRootNodesToAccountList,
} from 'reports/AccountReport';
import {
  AccountList,
  AccountListNode,
  AccountTreeNode,
  DateRange,
  ReportData,
  ValueMap,
} from 'reports/types';

export interface StatementSection {
  rootType: AccountRootType;
  roots: AccountTreeNode[];
  /** The account tree in order, each with its `level` and `valueMap`. */
  accounts: AccountList;
  total: AccountListNode;
}

export interface ProfitAndLossStatement {
  /** The periods, oldest first. */
  ranges: DateRange[];
  income: StatementSection;
  expense: StatementSection;
  /** Income − expense, per period. */
  profit: AccountListNode;
}

export class ProfitAndLoss extends AccountReport {
  static title = t`Profit And Loss`;
  static reportName = 'profit-and-loss';
  loading = false;

  get rootTypes(): AccountRootType[] {
    return [AccountRootTypeEnum.Income, AccountRootTypeEnum.Expense];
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
   * Pacioli (Spike 08): the statement's figures from the loaded ledger rows
   * (`_setRawData`), shared by the report's rows and get_profit_and_loss.
   * Income is credit − debit and expense debit − credit, summed exactly.
   */
  async getStatement(): Promise<ProfitAndLossStatement> {
    const map = this._getGroupedMap(true, 'account');
    const rangeGroupedMap = await this._getGroupedByDateRanges(map);
    const accountTree = await this._getAccountTree(rangeGroupedMap);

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

    const income = section(
      AccountRootTypeEnum.Income,
      t`Total Income (Credit)`
    );
    const expense = section(
      AccountRootTypeEnum.Expense,
      t`Total Expense (Debit)`
    );

    const profitMap: ValueMap = new Map();
    for (const key of this._dateRanges!) {
      const inc = income.total.valueMap?.get(key)?.balance ?? this.fyo.pesa(0);
      const exp = expense.total.valueMap?.get(key)?.balance ?? this.fyo.pesa(0);
      profitMap.set(key, { balance: inc.sub(exp) });
    }

    return {
      ranges: [...this._dateRanges!].sort(
        (a, b) => a.fromDate.toMillis() - b.fromDate.toMillis()
      ),
      income,
      expense,
      profit: {
        name: t`Total Profit`,
        valueMap: profitMap,
        level: 0,
      } as AccountListNode,
    };
  }

  /**
   * Pacioli (Spike 08): always both sections and the profit. Upstream
   * returned no rows at all for a period with income and no expense (its
   * income-only test read `!expenseRoots && !expenseRoots.length`, never
   * true for the array it gets, and fell through to `return []`), and
   * labelled an expense-only total "Total Income (Credit)".
   */
  getReportDataFromStatement(statement: ProfitAndLossStatement): ReportData {
    const { income, expense, profit } = statement;
    if (!income.roots.length && !expense.roots.length) {
      return [];
    }

    const totalProfitRow = this.getRowFromAccountListNode(profit);
    totalProfitRow.cells.forEach((c) => {
      c.bold = true;
      if (typeof c.rawValue !== 'number') {
        return;
      }

      if (c.rawValue > 0) {
        c.color = 'green';
      } else if (c.rawValue < 0) {
        c.color = 'red';
      }
    });

    const emptyRow = this.getEmptyRow();

    return [
      this.getReportRowsFromAccountList(income.accounts),
      this.getRowFromAccountListNode(income.total),
      emptyRow,
      this.getReportRowsFromAccountList(expense.accounts),
      this.getRowFromAccountListNode(expense.total),
      emptyRow,
      totalProfitRow,
    ].flat() as ReportData;
  }
}
