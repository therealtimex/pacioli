import { Fyo, t } from 'fyo';
import { NotFoundError, ValidationError } from 'fyo/utils/errors';
import { AccountingLedgerEntry } from 'models/baseModels/AccountingLedgerEntry/AccountingLedgerEntry';
import {
  closePermit,
  LedgerPermit,
  postingPermit,
} from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import {
  assertNoForeignAccounts,
  currencyDecimals,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { calendarDateToLedgerDate, toCalendarDate } from 'utils/dates';
import { assertNoGroupAccounts } from './groupAccounts';
import { Transactional } from './Transactional';
import { TransactionType } from './types';

/**
 * # LedgerPosting
 *
 * Class that maintains a set of AccountingLedgerEntries pertaining to
 * a single Transactional doc, example a Payment entry.
 *
 * For each account touched in a transactional doc a separate ledger entry is
 * created.
 *
 * This is done using the `debit(...)` and `credit(...)` methods.
 *
 * Unless `post()` or `postReverese()` is called the entries aren't made.
 */

export interface ForeignAmount {
  currency: string;
  amount: number;
}

/**
 * Pacioli (#42 P2): a line's cost centre and project. They reach a ledger
 * row only on an income or expense account (rootType Income or Expense);
 * on any other account they are dropped, so a balance-sheet row is never
 * split by them. Rows are kept apart per account, party and dimensions;
 * with none, one row per account (and party) as before.
 */
export interface Dimensions {
  costCenter?: string | null;
  project?: string | null;
  /**
   * #90: a line's donor restriction. Unlike the cost centre and project it
   * stays on an Equity row too (net assets with donor restrictions), as
   * well as on an Income row (models/baseModels/DonorRestriction/
   * restrictions.ts refuses it anywhere else); dropped elsewhere.
   */
  donorRestriction?: string | null;
}

export class LedgerPosting {
  fyo: Fyo;
  refDoc: Transactional;
  entries: AccountingLedgerEntry[];
  creditMap: Record<string, AccountingLedgerEntry>;
  debitMap: Record<string, AccountingLedgerEntry>;
  reverted: boolean;

  constructor(refDoc: Transactional, fyo: Fyo) {
    this.fyo = fyo;
    this.refDoc = refDoc;
    this.entries = [];
    this.creditMap = {};
    this.debitMap = {};
    this.reverted = false;
  }

  /**
   * Pacioli (Spike 04 / WP1.3): `foreign` is the line's amount in the
   * account's currency (journal entries on foreign-currency accounts). It is
   * added up on the ledger row like the company-currency amount.
   */
  async debit(
    account: string,
    amount: Money,
    foreign?: ForeignAmount,
    party?: string,
    dimensions?: Dimensions
  ) {
    const ledgerEntry = this._getLedgerEntry(
      account,
      'debit',
      party,
      await this._dimensionsOn(account, dimensions)
    );
    await ledgerEntry.set('debit', ledgerEntry.debit!.add(amount));
    this._addForeign(ledgerEntry, 'foreignDebit', foreign);
  }

  async credit(
    account: string,
    amount: Money,
    foreign?: ForeignAmount,
    party?: string,
    dimensions?: Dimensions
  ) {
    const ledgerEntry = this._getLedgerEntry(
      account,
      'credit',
      party,
      await this._dimensionsOn(account, dimensions)
    );
    await ledgerEntry.set('credit', ledgerEntry.credit!.add(amount));
    this._addForeign(ledgerEntry, 'foreignCredit', foreign);
  }

  /**
   * Issue 263: takes `amount` off the row `account` already has on `side`,
   * instead of a second row on the other side. A row left at 0 is dropped.
   * Only for a plain row: one with no party, dimension or foreign amount of
   * its own, as a payment's cash row is.
   */
  async takeOff(side: TransactionType, account: string, amount: Money) {
    const map = side === 'debit' ? this.debitMap : this.creditMap;
    const entry = map[account];
    const left = entry?.[side]?.sub(amount);
    if (!left || left.isNegative()) {
      throw new ValidationError(
        t`Can't take ${this.fyo.format(
          amount,
          'Currency'
        )} off ${account}: its row holds less.`
      );
    }

    await entry.set(side, left);
    if (left.isZero()) {
      this.entries = this.entries.filter((e) => e !== entry);
      delete map[account];
    }
  }

  _addForeign(
    entry: AccountingLedgerEntry,
    field: 'foreignDebit' | 'foreignCredit',
    foreign?: ForeignAmount
  ) {
    if (!foreign?.currency) {
      return;
    }

    const sum = this.fyo
      .pesa(String(entry[field] ?? 0))
      .add(String(foreign.amount ?? 0));
    entry.currency = foreign.currency;
    entry[field] = Number(
      roundHalfAwayFromZero(sum, currencyDecimals(foreign.currency)).store
    );
  }

  /**
   * Pacioli (Spike 04 / WP1.6): the gate check issues the ledger permit the
   * entries are written with (models/posting/ledgerGuard.ts); it closes once
   * they are written.
   */
  async post() {
    await assertNoForeignAccounts(
      this.fyo,
      this.refDoc.schemaName,
      String(this.refDoc.name ?? ''),
      this.entries.map((e) => e.account!)
    );
    // Pacioli (r9 item 1): never into a group account. A reversal is not
    // refused, so an entry already on a group can be undone.
    await assertNoGroupAccounts(
      this.fyo,
      this.refDoc,
      this.entries.map((e) => e.account!)
    );
    const permit = postingPermit(this.refDoc, 'submit');
    try {
      this._validateIsEqual();
      await this._sync(permit);
    } finally {
      closePermit(permit);
    }
  }

  async postReverse() {
    const permit = postingPermit(this.refDoc, 'cancel');
    try {
      this._validateIsEqual();
      await this._syncReverse(permit);
    } finally {
      closePermit(permit);
    }
  }

  validate() {
    this._validateIsEqual();
  }

  /**
   * Pacioli (Spike 03 / WP1.1): move every negative debit or credit to the
   * other side of its row as a positive amount, so no entry holds a negative
   * amount. Used for returns, where a line that adds to the return (e.g. a
   * negative tax rate) would otherwise post a negative magnitude.
   */
  async moveNegativesToOtherSide() {
    for (const entry of this.entries) {
      const debit = entry.debit!;
      const credit = entry.credit!;
      if (!debit.isNegative() && !credit.isNegative()) {
        continue;
      }

      const net = debit.sub(credit);
      const zero = this.fyo.pesa(0);
      await entry.set('debit', net.isPositive() ? net : zero);
      await entry.set('credit', net.isNegative() ? net.neg() : zero);
    }
  }

  /**
   * Ledger date of the document: UTC midnight of its calendar date
   * (`YYYY-MM-DDT00:00:00.000Z`), the same stored form as before.
   *
   * Pacioli (WP1.3): the calendar date comes from `toCalendarDate`, so a
   * `YYYY-MM-DD` string is taken as is. Before, `new Date(setDate)` read such a
   * string as UTC midnight, i.e. the previous day west of UTC.
   */
  timezoneDateTimeAdjuster(setDate: string | Date) {
    const calendarDate = toCalendarDate(setDate);
    if (!calendarDate) {
      throw new ValidationError(t`Invalid posting date: ${String(setDate)}`);
    }

    return new Date(calendarDateToLedgerDate(calendarDate));
  }

  async makeRoundOffEntry() {
    const { debit, credit } = this._getTotalDebitAndCredit();
    const difference = debit.sub(credit);
    const absoluteValue = difference.abs();
    if (absoluteValue.eq(0)) {
      return;
    }

    const roundOffAccount = await this._getRoundOffAccount();
    if (difference.gt(0)) {
      await this.credit(roundOffAccount, absoluteValue);
    } else {
      await this.debit(roundOffAccount, absoluteValue);
    }
  }

  /**
   * Pacioli (Spike 04 r2): `party` (a journal-entry line's party) overrides
   * the document's party; rows are then kept apart per account and party.
   * Without it, one row per account, as upstream.
   */
  _getLedgerEntry(
    account: string,
    type: TransactionType,
    party?: string,
    dimensions?: Required<Dimensions>
  ): AccountingLedgerEntry {
    let map = this.creditMap;
    if (type === 'debit') {
      map = this.debitMap;
    }

    // #42 P2: with dimensions, a row per account, party and dimensions;
    // without, the key (and so the rows) as before.
    const base = party ? `${account}\u0000${party}` : account;
    const key = dimensions
      ? `${base}\u0001${dimensions.costCenter ?? ''}\u0001${
          dimensions.project ?? ''
        }\u0001${dimensions.donorRestriction ?? ''}`
      : base;
    if (map[key]) {
      return map[key];
    }

    // end ugly timezone fix code

    const ledgerEntry = this.fyo.doc.getNewDoc(
      ModelNameEnum.AccountingLedgerEntry,
      {
        account: account,
        party: party ?? (this.refDoc.party as string) ?? '',
        date: this.timezoneDateTimeAdjuster(this.refDoc.date as string | Date),
        referenceType: this.refDoc.schemaName,
        referenceName: this.refDoc.name!,
        reverted: this.reverted,
        debit: this.fyo.pesa(0),
        credit: this.fyo.pesa(0),
        ...(dimensions
          ? {
              costCenter: dimensions.costCenter,
              project: dimensions.project,
              ...(dimensions.donorRestriction
                ? { donorRestriction: dimensions.donorRestriction }
                : {}),
            }
          : {}),
      },
      false
    ) as AccountingLedgerEntry;

    this.entries.push(ledgerEntry);
    map[key] = ledgerEntry;

    return map[key];
  }

  /**
   * #104 P1 (models/fund/funds.ts balanceFunds): a row that balances a
   * posting within each fund. Its own row, never merged with a line on the
   * same account; no party (core-dev-2's M2: else it would count in the
   * document's party's balance) and no dimension.
   */
  addFundRow(account: string, type: TransactionType, amount: Money) {
    const row = this.fyo.doc.getNewDoc(
      ModelNameEnum.AccountingLedgerEntry,
      {
        account,
        party: '',
        date: this.timezoneDateTimeAdjuster(this.refDoc.date as string | Date),
        referenceType: this.refDoc.schemaName,
        referenceName: this.refDoc.name!,
        reverted: this.reverted,
        debit: type === 'debit' ? amount : this.fyo.pesa(0),
        credit: type === 'credit' ? amount : this.fyo.pesa(0),
      },
      false
    ) as AccountingLedgerEntry;
    this.entries.push(row);
  }

  _rootTypes = new Map<string, string>();

  /**
   * The dimensions a row on `account` carries: none unless one is given and
   * the account is an income or expense account.
   */
  async _dimensionsOn(
    account: string,
    dimensions?: Dimensions
  ): Promise<Required<Dimensions> | undefined> {
    let costCenter = dimensions?.costCenter || null;
    let project = dimensions?.project || null;
    let donorRestriction = dimensions?.donorRestriction || null;
    if (!costCenter && !project && !donorRestriction) {
      return undefined;
    }
    if (!this._rootTypes.has(account)) {
      this._rootTypes.set(
        account,
        String(
          (await this.fyo.getValue(
            ModelNameEnum.Account,
            account,
            'rootType'
          )) ?? ''
        )
      );
    }
    const rootType = this._rootTypes.get(account);
    if (rootType !== 'Income' && rootType !== 'Expense') {
      costCenter = null;
      project = null;
    }
    if (rootType !== 'Income' && rootType !== 'Equity') {
      donorRestriction = null;
    }
    if (!costCenter && !project && !donorRestriction) {
      return undefined;
    }
    return { costCenter, project, donorRestriction };
  }

  _validateIsEqual() {
    const { debit, credit } = this._getTotalDebitAndCredit();
    if (debit.eq(credit)) {
      return;
    }

    throw new ValidationError(
      t`Total Debit: ${this.fyo.format(
        debit,
        'Currency'
      )} must be equal to Total Credit: ${this.fyo.format(credit, 'Currency')}`
    );
  }

  _getTotalDebitAndCredit() {
    let debit = this.fyo.pesa(0);
    let credit = this.fyo.pesa(0);

    for (const entry of this.entries) {
      debit = debit.add(entry.debit!);
      credit = credit.add(entry.credit!);
    }

    return { debit, credit };
  }

  async _sync(permit: LedgerPermit) {
    await this._syncLedgerEntries(permit);
  }

  async _syncLedgerEntries(permit: LedgerPermit) {
    for (const entry of this.entries) {
      entry.ledgerPermit = permit;
      await entry.sync();
    }
  }

  async _syncReverse(permit: LedgerPermit) {
    await this._syncReverseLedgerEntries(permit);
  }

  async _syncReverseLedgerEntries(permit: LedgerPermit) {
    const data = (await this.fyo.db.getAll('AccountingLedgerEntry', {
      fields: ['name'],
      filters: {
        referenceType: this.refDoc.schemaName,
        referenceName: this.refDoc.name!,
        reverted: false,
      },
    })) as { name: string }[];

    for (const { name } of data) {
      const doc = (await this.fyo.doc.getDoc(
        'AccountingLedgerEntry',
        name
      )) as AccountingLedgerEntry;
      await doc.revert(permit);
    }
  }

  async _getRoundOffAccount() {
    const roundOffAccount = (await this.fyo.getValue(
      ModelNameEnum.AccountingSettings,
      'roundOffAccount'
    )) as string;

    if (!roundOffAccount) {
      const notFoundError = new NotFoundError(
        t`Please set Round Off Account in the Settings.`,
        false
      );
      notFoundError.name = t`Round Off Account Not Found`;
      throw notFoundError;
    }

    return roundOffAccount;
  }
}
