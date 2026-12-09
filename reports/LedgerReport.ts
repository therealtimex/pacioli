import { Fyo, t } from 'fyo';
import { Action } from 'fyo/model/types';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import { Report } from 'reports/Report';
import { dimensionTest } from 'models/baseModels/CostCenter/dimensions';
import {
  DimensionFilter,
  GroupedMap,
  LedgerEntry,
  RawLedgerEntry,
} from 'reports/types';
import { QueryFilter } from 'utils/db/types';
import { safeParseInt } from 'utils/index';

type GroupByKey = 'account' | 'party' | 'referenceName';

export abstract class LedgerReport extends Report {
  static title = t`General Ledger`;
  static reportName = 'general-ledger';

  _rawData: LedgerEntry[] = [];
  shouldRefresh = false;
  /**
   * Pacioli (Spike 08 r3, #35; #49): leave out the rows of posted closing
   * entries, for statements of a year's activity over a closed year: #35's
   * "Closing Entry" entries and the closes recognised by their accounts,
   * the one rule the cash flow and equity statements use
   * (models/statements/closingEntries.ts).
   */
  excludeClosingEntries = false;
  /**
   * Pacioli (#42 P3): only the rows of a cost centre (with the centres
   * under it) or a project, or (null) those without one. Rows on accounts
   * other than income and expense never carry one, so they count as
   * unassigned.
   */
  dimensions?: DimensionFilter;

  constructor(fyo: Fyo) {
    super(fyo);
    this._setObservers();
  }

  _setObservers() {
    const listener = () => (this.shouldRefresh = true);

    this.fyo.doc.observer.on(
      `sync:${ModelNameEnum.AccountingLedgerEntry}`,
      listener
    );

    this.fyo.doc.observer.on(
      `delete:${ModelNameEnum.AccountingLedgerEntry}`,
      listener
    );
  }

  _getGroupByKey() {
    let groupBy: GroupByKey = 'referenceName';
    if (this.groupBy && this.groupBy !== 'none') {
      groupBy = this.groupBy as GroupByKey;
    }
    return groupBy;
  }

  _getGroupedMap(sort: boolean, groupBy?: GroupByKey): GroupedMap {
    groupBy ??= this._getGroupByKey();
    /**
     * Sort rows by ascending or descending
     */
    if (sort) {
      this._rawData.sort((a, b) => {
        if (this.ascending) {
          return +a.date! - +b.date!;
        }

        return +b.date! - +a.date!;
      });
    }

    /**
     * Map remembers the order of insertion
     * ∴ presorting maintains grouping order
     */
    const map: GroupedMap = new Map();
    for (const entry of this._rawData) {
      const groupingKey = entry[groupBy];
      if (!map.has(groupingKey)) {
        map.set(groupingKey, []);
      }

      map.get(groupingKey)!.push(entry);
    }

    return map;
  }

  async _setRawData() {
    const fields = [
      'name',
      'account',
      'date',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'party',
      'reverted',
      'reverts',
      'costCenter',
      'project',
      'donorRestriction',
    ];

    const filters = await this._getQueryFilters();
    const entries = (await this.fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields,
        filters,
        orderBy: ['date', 'created'],
        order: this.ascending ? 'asc' : 'desc',
      }
    )) as RawLedgerEntry[];

    const closing = this.excludeClosingEntries
      ? await closingEntryNamesForStatements(this.fyo)
      : null;
    const keep = await dimensionTest(this.fyo, this.dimensions);
    this._rawData = entries
      .filter(
        (e) =>
          !closing ||
          !(
            e.referenceType === ModelNameEnum.JournalEntry &&
            closing.has(e.referenceName)
          )
      )
      .filter((e) =>
        keep({
          costCenter: e.costCenter,
          project: e.project,
          donorRestriction: e.donorRestriction,
        })
      )
      .map((entry) => {
        return {
          name: safeParseInt(entry.name),
          account: entry.account,
          date: new Date(entry.date),
          // Exact and signed: no float conversion and no abs(), so a negative
          // stored amount shows as negative instead of being hidden.
          debit: this.fyo.pesa(entry.debit ?? 0),
          credit: this.fyo.pesa(entry.credit ?? 0),
          balance: this.fyo.pesa(0),
          referenceType: entry.referenceType,
          referenceName: entry.referenceName,
          party: entry.party,
          reverted: Boolean(entry.reverted),
          reverts: entry.reverts,
          costCenter: (entry.costCenter as string | null) ?? null,
          project: (entry.project as string | null) ?? null,
          donorRestriction: (entry.donorRestriction as string | null) ?? null,
        } as LedgerEntry;
      });
  }

  abstract _getQueryFilters(): QueryFilter | Promise<QueryFilter>;

  getActions(): Action[] {
    // The desktop app's export actions (Spike 07).
    return [];
  }
}
