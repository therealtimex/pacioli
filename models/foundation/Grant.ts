import { Doc } from 'fyo/model/doc';
import type { DocValue } from 'fyo/core/types';
import type { Field } from 'schemas/types';
import type { Money } from 'pesa';
import {
  organizationTypeOn,
  PRIVATE_FOUNDATION,
} from 'models/organizationType';
import { storedCalendarDate } from 'utils/dates';
import { GrantError } from './errors';
import {
  assertGrantDelete,
  assertGrantEntries,
  GrantEntryKind,
  isVaguePurpose,
  RECIPIENT_STATUSES,
} from './grants';

/**
 * Pacioli (#105 105-2a): a private foundation's grant (models/foundation/
 * grants.ts). Product/UX words-105-2a: the purpose, the conditional grant,
 * the amount, the recipient status, and the entries' refusals.
 */
export class Grant extends Doc {
  grantee?: string;
  recipientStatus?: string;
  purpose?: string;
  approvedOn?: Date | string;
  amount?: Money;
  unconditional?: boolean;
  entries?: Doc[];

  // Before fyo's own Select check (on set and on save), so the refusal is
  // Product/UX's words-105-2a G1.
  async _validateField(field: Field, value: DocValue) {
    if (field.fieldname === 'recipientStatus') {
      const status = String(value ?? '');
      if (!(RECIPIENT_STATUSES as readonly string[]).includes(status))
        throw new GrantError(
          'GRANT_STATUS_UNKNOWN',
          `'${status}' isn't one of Form 990-PF's recipient statuses (${RECIPIENT_STATUSES.join(
            ', '
          )}). Nothing was saved.`,
          'recipientStatus'
        );
    }
    await super._validateField(field, value);
  }

  async validate() {
    await super.validate();
    const day =
      this.approvedOn instanceof Date
        ? storedCalendarDate(this.approvedOn) ?? ''
        : String(this.approvedOn ?? '').slice(0, 10);
    if ((await organizationTypeOn(this.fyo, day)) !== PRIVATE_FOUNDATION) {
      const company = String(
        this.fyo.singles.AccountingSettings?.companyName ?? 'This company'
      );
      throw new GrantError(
        'NOT_A_FOUNDATION',
        `Grants are for a private foundation's books: ${company} isn't one on ${day}, the board's approval date (Settings, Type of organization). Nothing was saved.`,
        'approvedOn'
      );
    }
    const purpose = String(this.purpose ?? '');
    if (isVaguePurpose(purpose))
      throw new GrantError(
        'GRANT_PURPOSE_VAGUE',
        `Say what the grant is for, for example 'after-school reading program, 2026–27': Form 990-PF lists each grant's purpose, so '${purpose.trim()}' alone isn't enough. Nothing was saved.`,
        'purpose'
      );
    if (!this.unconditional)
      throw new GrantError(
        'GRANT_CONDITIONAL',
        "This grant has conditions that aren't met yet, so it isn't booked as payable. Record it when the conditions are met. Nothing was saved.",
        'unconditional'
      );
    const amount = this.amount ?? this.fyo.pesa(0);
    if (!amount.gt(0))
      throw new GrantError(
        'GRANT_AMOUNT',
        "A grant's amount must be more than 0. Nothing was saved.",
        'amount'
      );
    await assertGrantEntries(this.fyo, {
      name: this.name,
      grantee: String(this.grantee ?? ''),
      amount,
      approvedOn: day,
      entries: (this.entries ?? []).map((e) => ({
        kind: e.kind as GrantEntryKind,
        journalEntry: e.journalEntry ? String(e.journalEntry) : null,
        amount: (e.amount as Money | undefined) ?? null,
        date:
          e.date instanceof Date
            ? storedCalendarDate(e.date) ?? null
            : e.date
            ? String(e.date).slice(0, 10)
            : null,
      })),
    });
  }

  // core-verify r115 S3-1: not under posted entries.
  async beforeDelete() {
    await super.beforeDelete();
    await assertGrantDelete(this.fyo, this.name as string);
  }
}
