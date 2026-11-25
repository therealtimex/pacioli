/**
 * Pacioli (Spike 03 / WP1.5): bank errors, and the guard that keeps a bank
 * line from pointing at a cancelled document. Kept free of model imports so
 * Transactional can use it.
 */
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

export class BankError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'BankError';
  }
}

/**
 * Refuses to cancel a Payment or JournalEntry that a reconciled bank line
 * clears (`BANK_DOCUMENT_RECONCILED`). Unreconcile the line first
 * (`unreconcileBankLine`); then the document can be cancelled and the line
 * reconciled to its replacement.
 */
export async function assertNotClearedByBankLine(doc: Doc) {
  const field =
    doc.schemaName === ModelNameEnum.Payment
      ? 'payment'
      : doc.schemaName === ModelNameEnum.JournalEntry
      ? 'journalEntry'
      : null;
  if (!field || !doc.name) {
    return;
  }

  const [line] = (await doc.fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
    fields: ['name', 'date'],
    filters: { [field]: doc.name, status: 'Reconciled' },
    limit: 1,
  })) as { name: string }[];
  if (!line) {
    return;
  }

  throw new BankError(
    'BANK_DOCUMENT_RECONCILED',
    `${doc.schemaName} ${doc.name} is cleared by bank line ${line.name} and ` +
      `cannot be cancelled. Unreconcile the line first.`
  );
}
