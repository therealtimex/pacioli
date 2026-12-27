/**
 * Issue 361: every company that a spec opens keeps a record of its documents,
 * ledger and stock rows (backend/database/ledgerRecord.ts), and is compared with it when
 * it is closed, or when its spec file is done. So a new way to write such rows
 * that isn't reported fails its own spec, and nobody keeps a list of ways.
 *
 * The record is in the connection's temporary space (`temp`): the file has no
 * table more, and a file opened again starts anew. That the record in the file
 * itself works is the matter of its own specs.
 */
import type DatabaseCore from 'backend/database/core';
import type { LedgerFinding } from 'backend/database/ledgerCheck';
import { ledgerExceptions } from './ledgerExceptions';

type Found = { company: string; findings: LedgerFinding[] };
const open = new Set<DatabaseCore>();
let found: Found[] = [];

const load = () =>
  // Lazy: this file is loaded before the classes that isolate.ts watches.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  ({
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    ...(require('backend/database/ledgerRecord') as typeof import('backend/database/ledgerRecord')),
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    ...(require('backend/database/ledgerCheck') as typeof import('backend/database/ledgerCheck')),
  });

/** What the record of `db` finds now. */
export function compare(db: DatabaseCore): LedgerFinding[] {
  const { checkLedgerNow } = load();
  const { ledgerRecord, connection } = db;
  if (!ledgerRecord || !connection?.open) return [];
  if (!connection.inTransaction) ledgerRecord.settle();
  return checkLedgerNow(connection, ledgerRecord.where).findings;
}

const HOOK = Symbol.for('pacioli.test.ledgerRecord');
(globalThis as Record<symbol, unknown>)[HOOK] = (
  db: DatabaseCore,
  when: 'opened' | 'closing'
) => {
  const { connection } = db;
  if (!connection) return;
  if (when === 'closing') {
    if (!open.delete(db)) return;
    // Stopped in the middle of an act: its rows go with the connection.
    if (connection.inTransaction) return;
    const findings = compare(db);
    if (findings.length) found.push({ company: db.dbPath, findings });
    return;
  }
  const { LedgerRecord, RECORD_TABLES, shapeOf } = load();
  // A spec that turns the record on itself looks after it itself.
  if (db.ledgerRecord || shapeOf(connection).noTable.length) return;
  // A few make only the tables that they need.
  const whole = !shapeOf(connection, RECORD_TABLES).noTable.length;
  db.ledgerRecord = LedgerRecord.start(connection, 'temp', null, whole);
  open.add(db);
};

/** For the spec that breaks a record on purpose: it isn't judged here. */
export function leaveOut(db: DatabaseCore) {
  open.delete(db);
}

const inWords = (f: LedgerFinding) =>
  'row' in f
    ? `${f.what}: ${f.table} ${f.row} of ${String(f.schemaName)} ${String(
        f.name
      )}, ${f.date}${f.before ? `, before link ${f.before}` : ''}`
    : JSON.stringify(f);

/**
 * At the end of a spec file: what was found in the companies it closed and
 * left open, in words, except for what it does on purpose.
 */
export function ledgerFindings(file: string): string[] {
  for (const db of open) {
    const findings = compare(db);
    if (findings.length) found.push({ company: db.dbPath, findings });
  }
  open.clear();
  const all = found;
  found = [];
  const allowed = ledgerExceptions[file]?.what ?? [];
  return all.flatMap(({ company, findings }) => {
    const odd = findings.filter((f) => !allowed.includes(f.what));
    return odd.length
      ? [
          `${company}: ${odd.length} finding(s): ${odd
            .slice(0, 5)
            .map(inWords)
            .join('; ')}`,
        ]
      : [];
  });
}
