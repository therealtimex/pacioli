import { companyTodayDate } from 'models/companyTimeZone';
import {
  validateAllocationLines,
  assertAllocationSourcesLive,
  assertNoPostedAllocations,
} from 'models/allocations/allocations';
import { assertRemittancePostable } from 'models/regionalModels/vn/profitRemittance';
import { validateHouseholdOwnerMoney } from 'models/regionalModels/vn/householdOwnerMoney';
import { assertDistributionPostable } from 'models/cooperative/distribution';
import { assertOpeningStockOffsetCurrent } from 'models/openings/openingStock';
import {
  assertCorrectionCurrent,
  assertOneCorrection,
  assertNoReturnStandsOnCorrection,
  removeCorrectionStock,
  writeCorrectionStock,
} from 'models/inventory/receiptDiscountCorrection';
import {
  assertOneYearMove,
  assertYearMoveCancelOrder,
  assertYearMoveCurrent,
  assertYearMoveDeleteOrder,
  removeYearMoveStock,
  writeYearMoveStock,
} from 'models/inventory/yearMoveEntries';
import { validateFixedAssetLines } from 'models/fixedAssets/fixedAssets';
import { Fyo, t } from 'fyo';
import {
  assertYearStartCancelOrder,
  assertClosingPostable,
  validateClosingEntry,
} from 'models/closing/yearEnd';
import { Doc } from 'fyo/model/doc';
import type { DocValueMap } from 'fyo/core/types';
import {
  Action,
  ChangeArg,
  DefaultMap,
  FiltersMap,
  FormulaMap,
  HiddenMap,
  ListViewSettings,
} from 'fyo/model/types';
import {
  getDocStatus,
  getLedgerLinkAction,
  getNumberSeries,
  getStatusText,
  statusColor,
} from 'models/helpers';
import { Transactional } from 'models/Transactional/Transactional';
import { releasePayrollRunsOf } from 'models/payroll/payrollRun';
import { Money } from 'pesa';
import { LedgerPosting } from '../../Transactional/LedgerPosting';
import {
  applyForeignCurrency,
  assertForeignLinesInDateOrder,
  assertRevaluationBasisUnchanged,
  assertRevaluationCurrent,
  assertTransactionAmountsKept,
  validateForeignCurrency,
} from './foreignCurrency';
import { updateJournalParties, validateJournalParties } from './journalParty';
import { applyHeldTaxLines } from './heldTaxLines';
import { assertRefundNotTied } from './journalRefunds';
import { assertJournalLinksKept, validateJournalLinks } from './journalLinks';
import {
  assertGrantCommitmentCancel,
  assertGrantEntryPostable,
} from 'models/foundation/grants';
import {
  updateReferencedInvoices,
  validateJournalReferences,
} from './journalReference';
import { assertLineDimensions } from 'models/baseModels/CostCenter/dimensions';
import {
  assertJournalRestrictions,
  assertRestrictionCancelAllowed,
} from 'models/baseModels/DonorRestriction/restrictions';

export class JournalEntry extends Transactional {
  accounts?: Doc[];
  /** Pacioli (Spike 04 r2 item 10): set on a revaluation draft. */
  revaluationBasis?: string;
  discountCorrectionOf?: string;
  yearMoveOf?: string;
  yearMoveAfter?: string;
  /**
   * Task en1: Pacioli's English copy of the remark it wrote, for a company
   * whose remark language isn't en. userRemark stays the record.
   */
  remarkEn?: string | null;

  /**
   * Task en1 (lead Q2): an edited userRemark clears the English copy, so the
   * copy never says something the record doesn't. A writer that sets both
   * sets userRemark first, then remarkEn.
   */
  async change(ch: ChangeArg) {
    await super.change(ch);
    if (ch.changed === 'userRemark' && this.remarkEn) {
      this.remarkEn = null;
    }
  }

  /** Keep an edited remark's English copy when both arrive in one set. */
  async setMultiple(values: DocValueMap): Promise<boolean> {
    if (!('userRemark' in values) || !('remarkEn' in values)) {
      return super.setMultiple(values);
    }
    const rest = { ...values };
    delete rest.userRemark;
    delete rest.remarkEn;
    return super.setMultiple({
      userRemark: values.userRemark,
      ...rest,
      remarkEn: values.remarkEn,
    });
  }

  /**
   * #103 (agent-dev's r185 ask): a run's accrual or net-pay draft can be
   * deleted; its PayrollRun is released first (models/payroll/payrollRun.ts).
   * Transactional.beforeDelete refuses a posted entry before this runs.
   */
  async beforeDelete(): Promise<void> {
    await super.beforeDelete();
    // Issue 301: a draft that follows it goes first.
    await assertYearMoveDeleteOrder(this);
    if (this.name) await releasePayrollRunsOf(this.fyo, this.name);
  }

  async buildPosting() {
    const posting: LedgerPosting = new LedgerPosting(this, this.fyo);

    for (const row of this.accounts ?? []) {
      const debit = row.debit as Money;
      const credit = row.credit as Money;
      const account = row.account as string;
      // Pacioli (Spike 04 / WP1.3): a foreign-currency line also posts its
      // foreign amount.
      const currency = (row.currency as string) || null;
      const foreign = currency
        ? {
            currency,
            amount: Number(
              (!debit.isZero() ? row.foreignDebit : row.foreignCredit) ?? 0
            ),
          }
        : undefined;

      // Pacioli (Spike 04 r2, lead decision 1): a line's party posts to its
      // ledger row (journalParty.ts).
      const party = (row.party as string) || undefined;
      // #42 P2: the line's cost centre and project (on an income or expense
      // account; validate refuses them on any other).
      const dims = {
        costCenter: row.costCenter as string | null | undefined,
        project: row.project as string | null | undefined,
        // #90: the line's donor restriction (an income or net-assets line).
        donorRestriction: row.donorRestriction as string | null | undefined,
      };
      if (!debit.isZero()) {
        await posting.debit(account, debit, foreign, party, dims);
      } else if (!credit.isZero()) {
        await posting.credit(account, credit, foreign, party, dims);
      }
    }

    return posting;
  }

  /**
   * Pacioli (Spike 04 / WP1.3): lines on foreign-currency accounts post at
   * the transaction or book rate, and the exchange difference gets its own
   * generated line (models/baseModels/JournalEntry/foreignCurrency.ts). Not
   * re-applied to an entry already stored as submitted.
   */
  formulas: FormulaMap = {
    exchangeDifference: {
      formula: async () => {
        const run = ++this._linesRun;
        this._linesRefusal = undefined;
        if (await this.isStoredAsSubmitted()) {
          return;
        }

        try {
          const difference = await applyForeignCurrency(this);
          // Issue 229: and the lines moving a settled invoice's held tax.
          await applyHeldTaxLines(this);
          return difference;
        } catch (error) {
          // Issue 342: a formula's error is dropped, so validate throws it. An
          // older run that ends late says nothing about the lines as they are.
          if (run === this._linesRun) {
            this._linesRefusal = { error };
          }
        }
      },
    },
  };

  /** Issue 342: why the last run of the formula couldn't set the lines. */
  _linesRefusal?: { error: unknown };
  _linesRun = 0;

  async isStoredAsSubmitted() {
    if (!this.name || !(await this.fyo.db.exists(this.schemaName, this.name))) {
      return false;
    }

    const [row] = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: ['submitted'],
      filters: { name: this.name },
    })) as { submitted?: unknown }[];
    return !!row?.submitted;
  }

  async validate() {
    // Issue 342: before the totals, which don't balance without the lines.
    if (this._linesRefusal) {
      // These two name the cause better.
      await validateForeignCurrency(this);
      await assertForeignLinesInDateOrder(this);
      throw this._linesRefusal.error;
    }

    await super.validate();
    // #42 P2: the lines' cost centres and projects.
    await assertLineDimensions(this);
    // #90: the lines' donor restrictions, and none taken below zero.
    await assertJournalRestrictions(this);
    // Spike 04 r3: the revaluation basis is fixed once written.
    await assertRevaluationBasisUnchanged(this);
    await validateForeignCurrency(this);
    await validateJournalParties(this);
    // Spike 08 r3 (#35): a closing entry is held to its rule.
    await validateClosingEntry(this);
    // Issue 138 (task vn9): a household owner's own money, by its kind.
    await validateHouseholdOwnerMoney(this);
    // Issue 231: a posted entry keeps the linked records it was signed with.
    await assertJournalLinksKept(this);
    if (!(await this.isStoredAsSubmitted())) {
      // Issue 231: the records the entry is linked to.
      await validateJournalLinks(this);
      // Pacioli (#37): a line naming a fixed asset is on its accounts.
      await validateFixedAssetLines(this);
      // Pacioli (#38): a line naming an allocation schedule is on its accounts.
      await validateAllocationLines(this);
      await assertTransactionAmountsKept(this);
      await assertForeignLinesInDateOrder(this);
      // Spike 06 WP10: lines against an invoice, checked against its live
      // outstanding at save and again in submit's sync.
      await validateJournalReferences(this);
      // Issue 221: one correction of an invoice's discount per invoice.
      await assertOneCorrection(this);
      // Issue 301: one set of entries per bill.
      await assertOneYearMove(this);
      // Item 10: also when a revaluation is written as submitted without
      // submit() (beforeSubmit is the usual place).
      if (this.submitted) {
        await assertRevaluationCurrent(this);
        // Issue 282: not a cost or income of a cancelled document's
        // schedule.
        await assertAllocationSourcesLive(this);
      }
    }
  }

  // Pacioli (Spike 04 r2 item 10): before the posting gate, so a stale
  // revaluation is refused without using its approval, and stays a draft.
  async beforeSubmit() {
    await super.beforeSubmit();
    await assertRevaluationCurrent(this);
    // A year-end close's checks (agent r216: one function, which
    // discard_draft asks too).
    await assertClosingPostable(this);
    // #105 105-2a: a grant's entry, checked again with its lines as posted.
    await assertGrantEntryPostable(this);
    // #111 P5 (core2 r185): a Vietnamese profit remittance not yet paid is
    // held until its year allows it (one paid already posts, with a
    // warning on its approval).
    await assertRemittancePostable(this);
    // #113 C4 (task i113): a cooperative's income distribution posts only
    // while its rows are the year's distribution as it is then.
    await assertDistributionPostable(this);
    // Task vn12 (issue 116): the entry that takes opening stock out posts
    // only for what the posted opening holds then.
    await assertOpeningStockOffsetCurrent(this);
    // Issue 221: a correction of an invoice's discount posts only for the
    // split as it is at its day.
    await assertCorrectionCurrent(this);
    // Issue 301: with the rest of its set, for what the bill has to move now.
    await assertYearMoveCurrent(this);
  }

  async afterSubmit() {
    await super.afterSubmit();
    // Spike 06 WP10: before the parties, whose outstanding sums the invoices.
    await updateReferencedInvoices(this, -1);
    await updateJournalParties(this);
    // Issue 221: a correction's value-only stock entries.
    await writeCorrectionStock(this);
    // Issue 301: the same for a bill's part moved to a later year.
    await writeYearMoveStock(this);
  }

  // Pacioli (#38): not while a schedule spreading it has posted allocations.
  async beforeCancel() {
    await super.beforeCancel();
    await this.assertNothingStands();
  }

  /**
   * Refuses while something stands on it; not the bank's line. Reads only.
   * `without` (`<schema>:<name>`): as if those were cancelled already.
   */
  async assertNothingStands(without?: Set<string>) {
    // Issue 317: not a refund that a tie names as a note's.
    await assertRefundNotTied(this);
    await assertNoPostedAllocations(this);
    // #90: not when a restriction it gave to has since been used.
    await assertRestrictionCancelAllowed(this);
    // core r100: not while a later VN year start is posted.
    await assertYearStartCancelOrder(this);
    // #105 105-2a (core-verify r114 S2-2): not a grant's commitment while
    // its payments or reductions stand.
    await assertGrantCommitmentCancel(this);
    // Issue 221 (verdict v29): not a discount correction while a receipt
    // return that went back at the price less its discount stands.
    await assertNoReturnStandsOnCorrection(this, without);
    // Issue 301: a later year's entry goes before the first.
    await assertYearMoveCancelOrder(this, without);
  }

  async afterCancel() {
    await super.afterCancel();
    await updateReferencedInvoices(this, 1);
    await updateJournalParties(this);
    // Issue 221: a correction's stock entries go with it.
    await removeCorrectionStock(this);
    await removeYearMoveStock(this);
  }

  hidden: HiddenMap = {
    householdOwnerMoney: () => !this.householdOwnerMoney,
    discountCorrectionOf: () => !this.discountCorrectionOf,
    yearMoveOf: () => !this.yearMoveOf,
    yearMoveAfter: () => !this.yearMoveAfter,
    referenceNumber: () =>
      !(this.referenceNumber || !(this.isSubmitted || this.isCancelled)),
    referenceDate: () =>
      !(this.referenceDate || !(this.isSubmitted || this.isCancelled)),
    userRemark: () =>
      !(this.userRemark || !(this.isSubmitted || this.isCancelled)),
    attachment: () =>
      !(this.attachment || !(this.isSubmitted || this.isCancelled)),
  };

  static defaults: DefaultMap = {
    numberSeries: (doc) => getNumberSeries(doc.schemaName, doc.fyo),
    date: (doc) => companyTodayDate(doc.fyo),
  };

  static filters: FiltersMap = {
    numberSeries: () => ({ referenceType: 'JournalEntry' }),
  };

  static getActions(fyo: Fyo): Action[] {
    return [getLedgerLinkAction(fyo)];
  }

  static getListViewSettings(): ListViewSettings {
    return {
      columns: [
        'name',
        {
          label: t`Status`,
          fieldname: 'status',
          fieldtype: 'Select',
          render(doc) {
            const status = getDocStatus(doc);
            const color = statusColor[status] ?? 'gray';
            const label = getStatusText(status);

            return {
              template: `<Badge class="text-xs" color="${color}">${label}</Badge>`,
            };
          },
        },
        'date',
        'entryType',
        'referenceNumber',
      ],
    };
  }
}
