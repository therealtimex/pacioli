/**
 * Pacioli (Spike 04 r2, lead item 7): a database error's own text (SQL,
 * table and column names) is not returned to API callers. It is logged on
 * the server; the caller gets a fixed message.
 */
export const DATABASE_ERROR_MESSAGE =
  'Internal database error. The details are in the server log.';

const SQL_TEXT =
  /\b(select|insert into|update|delete from)\b[\s\S]*\b(from|set|values|where)\b|\bno such (column|table)\b|\bSQLITE_[A-Z_]+\b|\bsyntax error\b/i;

/** True when the error (or its message) is raw database/SQL text. */
export function isRawDatabaseError(error: unknown): boolean {
  const name = (error as { name?: string })?.name ?? '';
  if (/^Sqlite/i.test(name)) {
    return true;
  }

  const message = error instanceof Error ? error.message : String(error ?? '');
  return SQL_TEXT.test(message);
}
