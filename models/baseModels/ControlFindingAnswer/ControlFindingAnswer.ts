/**
 * Pacioli (issue 237 round 3, spec 04 §4.9, §4.11): a person's answer on a
 * control finding, and a period's sign-off, are insert-only.
 *
 * Every update, rename and delete through `fyo.db` (a doc's sync or delete
 * included) is refused with `CONTROL_RECORD_IMMUTABLE`, in process too, as
 * AuditRecord's guard does. A schema's `readOnly` is a form property and
 * is not enough. Writes below `fyo.db` (raw knex) are not seen, as for the
 * ledger and audit guards.
 */
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';

export class ControlRecordImmutableError extends ValidationError {
  code = 'CONTROL_RECORD_IMMUTABLE';
  constructor(message: string) {
    super(message);
    this.name = 'ControlRecordImmutableError';
  }
}

export function guardControlRecordWrite(
  schemaName: string,
  what = 'answers and sign-offs are'
) {
  return (op: string) => {
    if (op === 'insert') return;
    throw new ControlRecordImmutableError(
      `Refused to ${op} a ${schemaName}: ${what} insert-only. ` +
        `Nothing was written.`
    );
  };
}

export class ControlFindingAnswer extends Doc {
  static guardWrite = guardControlRecordWrite('ControlFindingAnswer');
}
