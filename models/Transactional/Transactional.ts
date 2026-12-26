import { assertTillSessionAttachable } from 'models/inventory/Point of Sale/tillSessionCore';
import { Doc } from 'fyo/model/doc';
import { assertNotClearedByBankLine } from 'models/bank/errors';
import {
  assertNoLiveLedgerRows,
  deleteLedgerRowsOfDeleted,
} from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import { withDbTransaction } from 'models/dbTransaction';
import { inPostingAct } from 'models/posting/gate';
import { assertNoGroupAccounts } from './groupAccounts';
import { LedgerPosting } from './LedgerPosting';
import { balanceFunds } from 'models/fund/funds';
import { assertSourceFilesKept } from 'models/sourceFiles';

/**
 * # Transactional
 *
 * Any model that creates ledger entries on submit should extend the
 * `Transactional` model.
 *
 * Example of transactional models:
 * - Invoice
 * - Payment
 * - JournalEntry
 *
 * Basically it does the following:
 * - `afterSubmit`: create the ledger entries.
 * - `afterCancel`: create reverse ledger entries.
 * - `afterDelete`: delete the normal and reversed ledger entries.
 */

export abstract class Transactional extends Doc {
  date?: Date;

  get isTransactional() {
    return true;
  }

  /** The document's own posting rows, as each model builds them. */
  abstract buildPosting(): Promise<LedgerPosting | null>;

  /**
   * What the document posts: its model's rows, then (#104 P1, core-dev-2's
   * M1) the rows that make a homeowners' association's posting balance
   * within each fund. Every reader (validate, the post, the reverse, the
   * approval preview, the posting gate, return repair) calls this, so all
   * see the same rows; elsewhere the model's rows, unchanged.
   */
  async getPosting(): Promise<LedgerPosting | null> {
    const posting = await this.buildPosting();
    if (posting) await balanceFunds(posting);
    return posting;
  }

  async validate() {
    await super.validate();
    // Pacioli (#36): a posted document keeps the source files it was
    // approved with (models/sourceFiles.ts).
    await assertSourceFilesKept(this);
    // Pacioli (#21): a document joins a till session only while it is
    // open; after the closing count it belongs to the next session.
    await assertTillSessionAttachable(this);
    if (!this.isTransactional) {
      return;
    }

    const posting = await this.getPosting();
    if (posting === null) {
      return;
    }

    posting.validate();
  }

  /**
   * Pacioli (lead core2-task r9 item 1): nothing posts into a group account.
   * Checked before submit writes anything (the document stays a draft), and
   * again by LedgerPosting.post().
   */
  async assertPostsToNoGroup(): Promise<void> {
    if (!this.isTransactional) {
      return;
    }
    const posting = await this.getPosting();
    if (posting === null) {
      return;
    }
    await assertNoGroupAccounts(
      this.fyo,
      this,
      posting.entries.map((e) => e.account!)
    );
  }

  async beforeSubmit(): Promise<void> {
    await super.beforeSubmit();
    await this.assertPostsToNoGroup();
  }

  async afterSubmit(): Promise<void> {
    await super.afterSubmit();
    if (!this.isTransactional) {
      return;
    }

    const posting = await this.getPosting();
    if (posting === null) {
      return;
    }

    await posting.post();
  }

  async beforeCancel(): Promise<void> {
    await super.beforeCancel();
    // Pacioli (Spike 03 / WP1.5): a bank line must not stay reconciled to a
    // cancelled document.
    await assertNotClearedByBankLine(this);
  }

  async afterCancel(): Promise<void> {
    await super.afterCancel();
    if (!this.isTransactional) {
      return;
    }

    const posting = await this.getPosting();
    if (posting === null) {
      return;
    }

    await posting.postReverse();
  }

  /**
   * Pacioli (#54 item 1, lead core2-task r30): a submit is all or nothing.
   * Doc.submit stores `submitted` and then posts (afterSubmit); a refusal
   * while posting (a foreign account, a group account, the posting gate,
   * an unbalanced posting) left the document stored as submitted with no
   * ledger rows. Now the whole submit is one transaction: a refusal at any
   * point rolls it back, and this instance is reloaded, so it is the draft
   * that is stored (its `modified` too) and can be fixed and submitted again.
   */
  async submit(): Promise<void> {
    await this.allOrNothing(() => super.submit());
  }

  /** The same for a cancel (afterCancel posts the reversal). */
  async cancel(): Promise<void> {
    await this.allOrNothing(() => super.cancel());
  }

  /** Issue 303: what the gate allowed in it ends with it (inPostingAct). */
  private allOrNothing(step: () => Promise<void>): Promise<void> {
    return inPostingAct(this, async () => {
      try {
        await withDbTransaction(this.fyo, step);
      } catch (error) {
        if (
          this.name &&
          (await this.fyo.db.exists(this.schemaName, this.name))
        ) {
          await this.load();
        }
        throw error;
      }
    });
  }

  /**
   * Pacioli (lead r18): deleting the document and its ledger rows (the
   * audited ledger migration in afterDelete) is one transaction. Before,
   * the document row went first and a failing migration left its reverted
   * ledger rows behind with no document.
   */
  async delete(): Promise<void> {
    await withDbTransaction(this.fyo, () => super.delete());
  }

  async beforeDelete(): Promise<void> {
    await super.beforeDelete();
    if (!this.isTransactional) {
      return;
    }

    // Pacioli (Spike 04 / WP1.6): a document with live ledger rows is not
    // deleted (cancel it first).
    await assertNoLiveLedgerRows(this);
  }

  async afterDelete(): Promise<void> {
    await super.afterDelete();
    if (!this.isTransactional) {
      return;
    }

    // Upstream deleted the rows directly; they now go through an audited
    // ledger migration (models/posting/ledgerGuard.ts).
    await deleteLedgerRowsOfDeleted(this);
  }
}
