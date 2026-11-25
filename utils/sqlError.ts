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
