/**
 * Issue 376: a backup of a company file that is marked as a copy says so in
 * its name: `copy-<first four of its id>-` before the file's own name. Each
 * retention rule counts by that name (backend/database/backupRetention.ts),
 * so a copy's backups never push out the books' own.
 *
 * Both writers ask here: the launcher (backup.js) and the core
 * (backend/database/manager.ts). The mark is agent-tools/companyCopy.ts'.
 */
/* eslint-disable */

/** A mark that can't be read is one too: its backups aren't the books'. */
const prefixOf = (text) => {
  if (text === null || text === undefined || text === '') return '';
  let id = null;
  try {
    id = /^[0-9a-f]{4}/.exec(String(JSON.parse(String(text)).id));
  } catch {
    // Said below.
  }
  return `copy-${id ? id[0] : 'unknown'}-`;
};

/** The prefix for the company file open in `db` (better-sqlite3). */
function copyPrefix(db) {
  const table = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'SingleValue'"
    )
    .get();
  if (!table) return '';
  const row = db
    .prepare(
      "SELECT value FROM SingleValue WHERE parent = 'SystemSettings' AND fieldname = 'companyCopy'"
    )
    .get();
  return prefixOf(row && row.value);
}

/** Whether a backup's name says that it is of a copy, of the file `own`. */
const isCopyOf = (base, own) =>
  /^copy-([0-9a-f]{4}|unknown)-/.test(base) &&
  base.replace(/^copy-([0-9a-f]{4}|unknown)-/, '') === own;

module.exports = { copyPrefix, isCopyOf };
