/**
 * Pacioli (Spike 04 r2, lead decision 6): audit records are insert-only.
 *
 * Every update, rename and delete of an `AuditRecord` through `fyo.db` (a
 * doc's sync or delete included) is refused with `AUDIT_RECORD_IMMUTABLE`,
 * in process too. Writes below `fyo.db` (raw knex in backend patches) are
 * not seen, as for the ledger guard.
 */
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';

export class AuditRecordImmutableError extends ValidationError {
  code = 'AUDIT_RECORD_IMMUTABLE';
  constructor(message: string) {
    super(message);
    this.name = 'AuditRecordImmutableError';
  }
}

export function guardAuditRecordWrite(op: string) {
  if (op === 'insert') {
    return;
  }

  throw new AuditRecordImmutableError(
    `Refused to ${op} an AuditRecord: audit records are insert-only. ` +
      `Nothing was written.`
  );
}

export class AuditRecord extends Doc {
  static guardWrite = guardAuditRecordWrite;
}
