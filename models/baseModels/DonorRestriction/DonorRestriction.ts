import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { RestrictionError } from './restrictions';

/**
 * Pacioli (#90): a donor restriction: what a donor asked a gift be used
 * for (`Purpose`) or when it may be used (`Time`, from `availableFrom`).
 * The amount is never stored here: what's left is what its ledger rows say
 * (restrictions.ts). `disabled` retires one; a restriction in use is never
 * deleted (refused in words, before SQLite's FOREIGN KEY error).
 */
export class DonorRestriction extends Doc {
  purpose?: string;
  kind?: 'Purpose' | 'Time';
  availableFrom?: Date | string | null;
  donor?: string | null;
  disabled?: boolean;

  async validate() {
    await super.validate();
    if (this.kind === 'Time' && !calendarDateString(this.availableFrom)) {
      throw new ValidationError(
        `Donor restriction ${this.name ?? ''}: a time restriction needs the date it can be released from (availableFrom).`
      );
    }
  }

  async beforeDelete() {
    const name = this.name ?? '';
    const used = (
      [
        [ModelNameEnum.AccountingLedgerEntry, 'referenceName'],
        ['JournalEntryAccount', 'parent'],
      ] as const
    ).map(
      async ([schema, field]) =>
        (await this.fyo.db.getAllRaw(schema, {
          fields: [field],
          filters: { donorRestriction: name },
          limit: 3,
        })) as Record<string, unknown>[]
    );
    const rows = (await Promise.all(used)).flat();
    if (rows.length) {
      const names = [
        ...new Set(rows.map((r) => String(r.referenceName ?? r.parent))),
      ];
      throw new RestrictionError(
        'RESTRICTION_DISABLED',
        `Donor restriction ${name} is used by ${names.join(
          ', '
        )}: disable it to retire it.`,
        { restriction: name }
      );
    }
    await super.beforeDelete();
  }
}
