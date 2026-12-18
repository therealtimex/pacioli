/**
 * Issue 234 (round 1): a what-if copy never opens as the books.
 *
 * One check, read before anything opens or backs up a company file: the
 * launcher's backup (backup.js), unarchive (server/companyArchive.ts) and
 * the server's open (agent-tools/whatif/check.ts, from server/core.ts).
 *
 *   whatif_copy    the file holds the copy marker table (__pacioli_whatif);
 *   whatif_traces  it doesn't, but holds what only a copy's postings write:
 *                  an AuditRecord of kind WhatIfPosted (round 2's gate writes
 *                  it, inside a copy only): a copy whose marker was dropped.
 *
 * Lead (team/task/tz1/234/LEAD-234-r1-S2.md): a file is refused only on
 * evidence nothing in the real books can create, through any tool, form,
 * import or number series. So never a document's name: a WHATIF- number
 * series on the real books is allowed, and they open (verifier 234 S2-1).
 *
 * It only reads. A missing file, or a file that isn't SQLite, is null: the
 * open's own errors stand. Any other error is thrown (a file that can't be
 * read is never taken for books). The connection is read-write with
 * query_only on, so a crash's hot journal is rolled back as the open would,
 * and nothing else is ever written.
 */
/* eslint-disable */
const fs = require('fs');

const WHATIF_MARKER_TABLE = '__pacioli_whatif';
const WHATIF_TRACE_KIND = 'WhatIfPosted';

/**
 * What was found, for the refusal's words (RFC 10 §4 I3, §8 C7): the
 * marker's copy and company, or the first WhatIfPosted record (its copy
 * from `run` "whatif:<copyId>", as round 2's gate writes it), or null.
 */
function whatIfEvidence(Database, file) {
  if (!file || file === ':memory:' || !fs.existsSync(file)) return null;
  const db = new Database(file, { fileMustExist: true, timeout: 5000 });
  try {
    db.pragma('query_only = ON');
    const table = db.prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
    );
    if (table.get(WHATIF_MARKER_TABLE)) {
      let marker = null;
      try {
        marker = db
          .prepare(
            `SELECT copyId, companyId, name, createdAt FROM "${WHATIF_MARKER_TABLE}" LIMIT 1`
          )
          .get();
      } catch (err) {
        // A marker table of another shape is still a marker.
      }
      return {
        reason: 'whatif_copy',
        copyId: (marker && marker.copyId) || null,
        companyId: (marker && marker.companyId) || null,
        copyName: (marker && marker.name) || null,
        createdAt: (marker && marker.createdAt) || null,
      };
    }
    if (table.get('AuditRecord')) {
      const row = db
        .prepare(
          'SELECT name, run, created FROM AuditRecord WHERE kind = ? ORDER BY created LIMIT 1'
        )
        .get(WHATIF_TRACE_KIND);
      if (row)
        return {
          reason: 'whatif_traces',
          record: row.name,
          copyId:
            typeof row.run === 'string' && row.run.startsWith('whatif:')
              ? row.run.slice('whatif:'.length)
              : null,
          createdAt: row.created || null,
        };
    }
    return null;
  } catch (err) {
    if (err && err.code === 'SQLITE_NOTADB') return null;
    throw err;
  } finally {
    db.close();
  }
}

/** Why `file` must never open as books ('whatif_copy', 'whatif_traces'), or null. */
function whatIfReason(Database, file) {
  const found = whatIfEvidence(Database, file);
  return found ? found.reason : null;
}

module.exports = {
  WHATIF_MARKER_TABLE,
  WHATIF_TRACE_KIND,
  whatIfEvidence,
  whatIfReason,
};
