/**
 * Pacioli (Spike 04 r2, lead item 7): a database error's own text (SQL,
 * table and column names) is not returned to API callers. It is logged on
 * the server; the caller gets a fixed message.
 */
import { BaseError, DatabaseError } from 'fyo/utils/errors';

export const DATABASE_ERROR_MESSAGE =
  'Internal database error. The details are in the server log.';

const SQL_TEXT =
  /\b(select|insert into|update|delete from)\b[\s\S]*\b(from|set|values|where)\b|\bno such (column|table)\b|\bSQLITE_[A-Z_]+\b|\bsyntax error\b/i;

/**
 * True when the error (or its message) is raw database/SQL text.
 *
 * - A driver error (`SqliteError`, or a `SQLITE_*` code) always is.
 * - fyo's `DatabaseError` wraps driver text (fyo/demux/db.ts), so its
 *   message is tested.
 * - Any other fyo error (`ValidationError`, `NotFoundError`, a core error
 *   with its own `code`) is the app's own message, which can quote user
 *   data such as a party named "Update Set Co": never masked
 *   (core-verify s04r2 R3).
 * - Anything else is tested by its message.
 */
export function isRawDatabaseError(error: unknown): boolean {
  const name = (error as { name?: string })?.name ?? '';
  const code = (error as { code?: unknown })?.code;
  if (
    /^Sqlite/i.test(name) ||
    (typeof code === 'string' && /^SQLITE_/.test(code))
  ) {
    return true;
  }

  if (error instanceof BaseError && !(error instanceof DatabaseError)) {
    return false;
  }

  const message = error instanceof Error ? error.message : String(error ?? '');
  return SQL_TEXT.test(message);
}

/** How a page knows it from other failures. */
export const FILE_BUSY = 'file_busy';

/** Nothing of the step was saved; its words are for whoever asked for it. */
export class NotSavedError extends BaseError {
  constructor(message: string, readonly code?: typeof FILE_BUSY) {
    super(503, message);
    this.name = 'NotSavedError';
  }
}

/**
 * One sentence for every such refusal. Usually nothing was saved, but what the
 * act saved before the refused write isn't known here: look first.
 */
export const FILE_BUSY_MESSAGE =
  'Another program is using the company file as a database, so Pacioli could not finish this. Close that program, look whether the entry is there already, and try again.';

export const isFileBusy = (error: unknown): boolean =>
  /^SQLITE_BUSY/.test(String((error as { code?: unknown })?.code ?? ''));

/** A transaction refused as the file is in use, in words; else as it came. */
export function asNotSaved(error: unknown): unknown {
  if (!isFileBusy(error)) return error;
  // eslint-disable-next-line no-console
  console.error('[pacioli] database error', error);
  return new NotSavedError(FILE_BUSY_MESSAGE, FILE_BUSY);
}
