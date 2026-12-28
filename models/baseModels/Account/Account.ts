import { Fyo, t } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { Doc } from 'fyo/model/doc';
import {
  DefaultMap,
  FiltersMap,
  ListViewSettings,
  RequiredMap,
  TreeViewSettings,
  ReadOnlyMap,
  FormulaMap,
} from 'fyo/model/types';
import { ModelNameEnum } from 'models/types';
import {
  accountLabelProblem,
  accountNameProblem,
  normaliseLabel,
} from './accountLabel';
import { QueryFilter } from 'utils/db/types';
import { mayGetNumber } from './numberChange';
import { AccountRootType, AccountRootTypeEnum, AccountType } from './types';
import { assertDefaultCostCenter } from '../CostCenter/dimensions';
import { accountFunds, listFunds, OPERATING } from 'models/fund/funds';

export class Account extends Doc {
  rootType?: AccountRootType;
  accountType?: AccountType;
  parentAccount?: string;

  get isDebit() {
    if (this.rootType === AccountRootTypeEnum.Asset) {
      return true;
    }

    if (this.rootType === AccountRootTypeEnum.Expense) {
      return true;
    }

    return false;
  }

  get isCredit() {
    return !this.isDebit;
  }

  required: RequiredMap = {
    /**
     * Added here cause rootAccounts don't have parents
     * they are created during initialization. if this is
     * added to the schema it will cause NOT NULL errors
     */

    parentAccount: () => !!this.fyo.singles?.AccountingSettings?.setupComplete,
  };

  static defaults: DefaultMap = {
    /**
     * NestedSet indices are actually not used
     * this needs updation as they may be required
     * later on.
     */
    lft: () => 0,
    rgt: () => 0,
  };

  async validate() {
    await super.validate();
    // #42 (lead core2-task r86b): a default centre set or changed is an
    // enabled leaf.
    await assertDefaultCostCenter(this);
    await this.validateAccountNumber();
    await this.validateNumberChange();
    await this.validateCurrencyChange();
    await this.validateFundChange();
    // Pacioli (#48): a label never names another account, ignoring case,
    // and (verifier-2 r45) a new account's name is never another's label.
    const problem =
      (await accountLabelProblem(
        this.fyo,
        this.name as string,
        normaliseLabel(this.label)
      )) ??
      (this.notInserted && this.name
        ? await accountNameProblem(this.fyo, null, this.name)
        : null);
    if (problem) {
      throw new ValidationError(problem);
    }
  }

  /** Pacioli (verifier-2 r45): a rename to another account's label is refused. */
  async beforeRename(params?: unknown) {
    const newName = (params as { newName?: string } | undefined)?.newName;
    if (!newName) {
      return;
    }

    const problem = await accountNameProblem(
      this.fyo,
      this.name as string,
      newName
    );
    if (problem) {
      throw new ValidationError(problem);
    }
  }

  /**
   * Pacioli (Spike 04 / WP1.3): an account's currency cannot change once it
   * has ledger rows; their foreign amounts are in the old currency.
   */
  async validateCurrencyChange() {
    if (this.notInserted || !this.name) {
      return;
    }

    // From the database: fyo.getValue would read this (edited) cached doc.
    const [{ currency: stored } = { currency: null }] =
      (await this.fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['currency'],
        filters: { name: this.name },
        limit: 1,
      })) as { currency?: string | null }[];
    if ((stored || null) === ((this.currency as string) || null)) {
      return;
    }

    const [row] = (await this.fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      { fields: ['name'], filters: { account: this.name }, limit: 1 }
    )) as { name: string }[];
    if (row) {
      throw new ValidationError(
        t`The currency of ${this.name} cannot change: it has ledger entries.`
      );
    }
  }

  /**
   * Pacioli (#104 P1, FUND_CHANGE_REFUSED): on a homeowners' association's
   * chart, an account's fund (its own, or its group's when it has none)
   * can't change once it, or an account under it, has posted rows: those
   * rows stay in the fund they balanced in. A move to another group is a
   * change too when the group is another fund's.
   */
  async validateFundChange() {
    if (this.notInserted || !this.name) return;
    const funds = await listFunds(this.fyo);
    const operating = funds.find((f) => f.kind === OPERATING);
    if (!operating) return;
    const before = await accountFunds(this.fyo, operating.name);
    const own = (this.fund as string) || null;
    const parent = (this.parentAccount as string) || null;
    const after =
      own ?? (parent ? before.get(parent) : undefined) ?? operating.name;
    const was = before.get(this.name) ?? operating.name;
    if (after === was) return;
    const row = await this.postedHereOrUnder();
    if (row)
      throw new ValidationError(
        t`${this.name} can't move from the ${was} to the ${after}: ${
          row.account === this.name ? 'it has' : `${row.account}, under it, has`
        } posted rows, which stay in the ${was}. Add a new account in the ${after} instead.`
      );
  }

  /** A posted row of this account or of one under it, reverted ones too. */
  private async postedHereOrUnder(): Promise<{ account: string } | undefined> {
    const tree = (await this.fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'parentAccount'],
    })) as { name: string; parentAccount: string | null }[];
    const under = new Set<string>([this.name as string]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const r of tree)
        if (
          r.parentAccount &&
          under.has(r.parentAccount) &&
          !under.has(r.name)
        ) {
          under.add(r.name);
          grew = true;
        }
    }
    const [row] = (await this.fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['account'],
        filters: { account: ['in', [...under]] },
        limit: 1,
      }
    )) as { account: string }[];
    return row;
  }

  /**
   * Issue 419: the number can't be set, changed or cleared once the account,
   * or one under it, has posted rows. Compared as it is stored: reports look
   * for exactly this number, so a blank more is another one.
   */
  async validateNumberChange() {
    if (this.notInserted || !this.name) return;
    // From the database: fyo.getValue would read this (edited) cached doc.
    const [stored] = (await this.fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['accountNumber'],
      filters: { name: this.name },
      limit: 1,
    })) as { accountNumber?: string | null }[];
    const number = (this.accountNumber as string) || null;
    if (!stored || (stored.accountNumber || null) === number) return;
    if (mayGetNumber(this, number)) return;
    const row = await this.postedHereOrUnder();
    if (row)
      throw new ValidationError(
        t`The number of ${this.name} can't change: ${
          row.account === this.name ? 'it has' : `${row.account}, under it, has`
        } posted rows, and the reports and tax returns of every period go by the number, also those you have filed. In a company in Vietnam, the owner can give an account for VAT its number, 33311 or 1331, on the page of the VAT return.`
      );
  }

  /** Pacioli (Spike 04): an account number (code) is unique when set. */
  async validateAccountNumber() {
    const accountNumber = ((this.accountNumber as string) ?? '').trim();
    if (!accountNumber) {
      return;
    }

    const rows = (await this.fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountNumber },
    })) as { name: string }[];
    const other = rows.find((r) => r.name !== this.name);
    if (other) {
      throw new ValidationError(
        t`Account number ${accountNumber} is already used by ${other.name}.`
      );
    }
  }

  async beforeSync() {
    // Pacioli (#48): stored trimmed and NFC-normalised, empty as none.
    this.label = normaliseLabel(this.label);
    if (this.accountType || !this.parentAccount) {
      return;
    }

    const account = await this.fyo.db.get('Account', this.parentAccount);
    this.accountType = account.accountType as AccountType;
  }

  static getListViewSettings(): ListViewSettings {
    return {
      columns: ['name', 'rootType', 'isGroup', 'parentAccount'],
    };
  }

  static getTreeSettings(fyo: Fyo): void | TreeViewSettings {
    return {
      parentField: 'parentAccount',
      async getRootLabel(): Promise<string> {
        const accountingSettings = await fyo.doc.getDoc('AccountingSettings');
        return accountingSettings.companyName as string;
      },
    };
  }

  formulas: FormulaMap = {
    rootType: {
      formula: async () => {
        if (!this.parentAccount) {
          return;
        }

        return await this.fyo.getValue(
          ModelNameEnum.Account,
          this.parentAccount,
          'rootType'
        );
      },
    },
  };

  static filters: FiltersMap = {
    parentAccount: (doc: Doc) => {
      const filter: QueryFilter = {
        isGroup: true,
      };

      if (doc?.rootType) {
        filter.rootType = doc.rootType as string;
      }

      return filter;
    },
  };

  readOnly: ReadOnlyMap = {
    rootType: () => this.inserted,
    parentAccount: () => this.inserted,
    accountType: () => !!this.accountType && this.inserted,
    isGroup: () => this.inserted,
  };
}
