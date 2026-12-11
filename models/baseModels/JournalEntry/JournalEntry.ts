import {
  validateAllocationLines,
  assertNoPostedAllocations,
} from 'models/allocations/allocations';
import { validateFixedAssetLines } from 'models/fixedAssets/fixedAssets';
import { Fyo, t } from 'fyo';
import {
  assertYearStartCancelOrder,
  assertCloseCurrent,
  assertPartnershipClosePostable,
  assertVnCloseCurrent,
  assertYearStartPostable,
  validateClosingEntry,
} from 'models/closing/yearEnd';
import { Doc } from 'fyo/model/doc';
import {
  Action,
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

  /**
   * #103 (agent-dev's r185 ask): a run's accrual or net-pay draft can be
   * deleted; its PayrollRun is released first (models/payroll/payrollRun.ts).
   * Transactional.beforeDelete refuses a posted entry before this runs.
   */
  async beforeDelete(): Promise<void> {
    await super.beforeDelete();
    if (this.name) await releasePayrollRunsOf(this.fyo, this.name);
  }

  async getPosting() {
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
        if (await this.isStoredAsSubmitted()) {
          return;
        }

        return await applyForeignCurrency(this);
      },
    },
  };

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
    if (!(await this.isStoredAsSubmitted())) {
      // Pacioli (#37): a line naming a fixed asset is on its accounts.
      await validateFixedAssetLines(this);
      // Pacioli (#38): a line naming an allocation schedule is on its accounts.
      await validateAllocationLines(this);
      await assertTransactionAmountsKept(this);
      await assertForeignLinesInDateOrder(this);
      // Spike 06 WP10: lines against an invoice, checked against its live
      // outstanding at save and again in submit's sync.
      await validateJournalReferences(this);
      // Item 10: also when a revaluation is written as submitted without
      // submit() (beforeSubmit is the usual place).
      if (this.submitted) {
        await assertRevaluationCurrent(this);
      }
    }
  }

  // Pacioli (Spike 04 r2 item 10): before the posting gate, so a stale
  // revaluation is refused without using its approval, and stays a draft.
  async beforeSubmit() {
    await super.beforeSubmit();
    await assertRevaluationCurrent(this);
    // core2 r166 (#117): each entry of a Vietnamese close posts only while
    // it closes the year as it is (the year start has its own check, next).
    await assertVnCloseCurrent(this);
    // core r100: a VN year start moves 4212's balance as it stands.
    await assertYearStartPostable(this);
    // #100 P2: a partnership's close posts at the split as it is.
    await assertPartnershipClosePostable(this);
    // core r124: a year-end close posts only while it closes the year as
    // it is (an entry posted or cancelled since makes it stale); after the
    // partnership's own checks, whose words are more particular.
    await assertCloseCurrent(this);
  }

  async afterSubmit() {
    await super.afterSubmit();
    // Spike 06 WP10: before the parties, whose outstanding sums the invoices.
    await updateReferencedInvoices(this, -1);
    await updateJournalParties(this);
  }

  // Pacioli (#38): not while a schedule spreading it has posted allocations.
  async beforeCancel() {
    await super.beforeCancel();
    await assertNoPostedAllocations(this);
    // #90: not when a restriction it gave to has since been used.
    await assertRestrictionCancelAllowed(this);
    // core r100: not while a later VN year start is posted.
    await assertYearStartCancelOrder(this);
  }

  async afterCancel() {
    await super.afterCancel();
    await updateReferencedInvoices(this, 1);
    await updateJournalParties(this);
  }

  hidden: HiddenMap = {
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
    date: () => new Date(),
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
