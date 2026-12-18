import { calendarDateToLedgerDate } from 'utils/dates';
import { companyTodaySync } from 'models/companyTimeZone';
import { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { ListViewSettings } from 'fyo/model/types';
import {
  guardLedgerWrite,
  LedgerPermit,
  withPermit,
} from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';

export class AccountingLedgerEntry extends Doc {
  date?: string | Date;
  account?: string;
  party?: string;
  debit?: Money;
  credit?: Money;
  referenceType?: string;
  referenceName?: string;
  reverted?: boolean;
  currency?: string | null;
  foreignDebit?: number | null;
  foreignCredit?: number | null;
  costCenter?: string | null;
  project?: string | null;

  /**
   * Pacioli (Spike 04 / WP1.6): writes to this table need a live ledger
   * permit (models/posting/ledgerGuard.ts). LedgerPosting sets it on the
   * entries it writes after the posting gate allowed the document.
   */
  static guardWrite = guardLedgerWrite;
  ledgerPermit?: LedgerPermit;

  getValidDict(filterMeta = false, filterComputed = false): DocValueMap {
    return withPermit(
      super.getValidDict(filterMeta, filterComputed),
      this.ledgerPermit
    );
  }

  async revert(permit?: LedgerPermit) {
    if (this.reverted) {
      return;
    }

    this.ledgerPermit = permit ?? this.ledgerPermit;
    await this.set('reverted', true);
    const revertedEntry = this.fyo.doc.getNewDoc(
      ModelNameEnum.AccountingLedgerEntry,
      {
        account: this.account,
        party: this.party,
        // Issue 224: dated the company's day of the cancel, stored as every
        // ledger row is (UTC midnight of the day); was the server's instant.
        date: new Date(calendarDateToLedgerDate(companyTodaySync(this.fyo))),
        referenceType: this.referenceType,
        referenceName: this.referenceName,
        debit: this.credit,
        credit: this.debit,
        currency: this.currency ?? null,
        foreignDebit: this.foreignCredit ?? null,
        foreignCredit: this.foreignDebit ?? null,
        // #42 P2: a reversal keeps its row's dimensions, so a cancelled
        // document nets to zero per cost centre and project.
        costCenter: this.costCenter ?? null,
        project: this.project ?? null,
        reverted: true,
        reverts: this.name,
      }
    );

    (revertedEntry as AccountingLedgerEntry).ledgerPermit = this.ledgerPermit;
    await this.sync();
    await revertedEntry.sync();
  }

  static getListViewSettings(): ListViewSettings {
    return {
      columns: ['date', 'account', 'party', 'debit', 'credit', 'referenceName'],
    };
  }
}
