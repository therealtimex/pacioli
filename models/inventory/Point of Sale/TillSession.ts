import { Doc } from 'fyo/model/doc';
import { ListViewSettings, ValidationMap } from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';

/**
 * Pacioli (#21, lead core2-task r11): a till session, from opening to the
 * batch that posts it. Written only by the session core
 * (models/inventory/Point of Sale/tillSessionCore.ts); nothing it holds
 * posts.
 *
 * `closingEntry` is a Data field holding the journal entry's name, not a
 * Link (lead r12, agent-dev's finding): the entry links back to the session
 * (`JournalEntry.tillSession`), and fyo loads a document's links before it
 * caches it, so a Link both ways loaded one from the other until the heap
 * ran out. Readers resolve the entry by name; a value that isn't this
 * session's own journal entry is refused.
 */
export class TillSession extends Doc {
  till?: string | null;
  cashier?: string;
  /** #65: the cashier's sign-in that opened it (empty: owner-run). */
  cashierLogin?: string | null;
  status?:
    | 'open'
    | 'closingRequested'
    | 'approved'
    | 'posted'
    | 'closed'
    | 'rejected';
  location?: string | null;
  cashAccount?: string;
  openedAt?: Date;
  openingTotal?: Money;
  ledgerAtOpen?: Money;
  /**
   * #73: the till's last closing count less the cash taken out at that
   * close (session `expectedFrom`). The opening count is measured against
   * it (openingDifference). For a till's first session `expectedFrom` is
   * empty and neither is claimed: both are stored 0, as fyo stores an
   * empty Currency, and read as null (tillSessionCore.openingOf).
   */
  expectedAtOpen?: Money;
  /** #73: the session expectedAtOpen comes from; empty: the first. */
  expectedFrom?: string | null;
  /** The opening count − expectedAtOpen (0, not claimed, when first). */
  openingDifference?: Money;
  closedAt?: Date | null;
  closedBy?: string | null;
  /** #65: the cashier's sign-in that closed it (empty: the approver did). */
  closedByLogin?: string | null;
  closingTotal?: Money;
  closingEntry?: string | null;
  batch?: string | null;

  async assertOwnClosingEntry(value: unknown): Promise<void> {
    if (!value) return;
    const name = String(value);
    const [row] = (await this.fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name', 'tillSession'],
      filters: { name },
    })) as { name: string; tillSession: string | null }[];
    if (!row || row.tillSession !== this.name) {
      throw new ValidationError(
        `Till session ${String(this.name)}: closing entry ${name} ${
          row
            ? `belongs to ${
                row.tillSession
                  ? `till session ${row.tillSession}`
                  : 'no till session'
              }`
            : 'is not a journal entry'
        }; a session's closing entry is its own journal entry.`
      );
    }
  }

  validations: ValidationMap = {
    closingEntry: async (value) => await this.assertOwnClosingEntry(value),
  };

  async beforeSync(): Promise<void> {
    await super.beforeSync();
    await this.assertOwnClosingEntry(this.closingEntry);
  }

  static getListViewSettings(): ListViewSettings {
    return {
      columns: ['name', 'till', 'cashier', 'status', 'openedAt', 'closedAt'],
    };
  }
}
