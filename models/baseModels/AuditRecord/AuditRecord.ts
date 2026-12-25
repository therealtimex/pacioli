/**
 * Pacioli (Spike 04 r2, lead decision 6): audit records are insert-only.
 *
 * Every update, rename and delete of an `AuditRecord` through `fyo.db` (a
 * doc's sync or delete included) is refused with `AUDIT_RECORD_IMMUTABLE`,
 * in process too. Writes below `fyo.db` (raw knex in backend patches) are
 * not seen, as for the ledger guard.
 *
 * Issue 234 round 2: an insert of kind `WhatIfPosted` is refused unless the
 * what-if gate writes it in a copy (models/whatif/trace.ts). Issue 325: one of
 * kind `TillSalePriced` unless the till writes it with its sale
 * (models/inventory/Point of Sale/salePricedRecord.ts).
 */
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { guardSalePricedInsert } from 'models/inventory/Point of Sale/salePricedRecord';
import { guardTraceInsert } from 'models/whatif/trace';

export class AuditRecordImmutableError extends ValidationError {
  code = 'AUDIT_RECORD_IMMUTABLE';
  constructor(message: string) {
    super(message);
    this.name = 'AuditRecordImmutableError';
  }
}

export function guardAuditRecordWrite(
  op: string,
  payload?: unknown,
  _permit?: unknown,
  fyo?: unknown
) {
  if (op === 'insert') {
    guardTraceInsert(payload, fyo);
    guardSalePricedInsert(payload, fyo);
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
