/**
 * Issue 361: compares the ledger and stock rows with the record of them
 * (`ledgerRecord.ts`). It reads only.
 *
 * In steps, so that other requests run between them: it is a generator, and
 * may be paused at each `yield`. What Pacioli writes meanwhile is read again at
 * the end, in one go, and not while a posting is half done: on the same
 * connection its rows are there before their link is.
 */
import type { Database } from 'better-sqlite3';
import {
  columnsOf,
  groupsOf,
  hasLinks,
  INTERRUPTED,
  LedgerLink,
  LedgerTable,
  LEDGER_LINK,
  LEDGER_TABLES,
  linkHash,
  linksIn,
  nameOf,
  piecesOf,
  reasonOf,
  RowRead,
  rowRead,
  shapeOf,
  Where,
} from './ledgerRecord';

/** A row that isn't as Pacioli wrote it. */
export interface RowFinding {
  what: 'changed' | 'missing' | 'added';
  table: LedgerTable;
  row: string;
  /** The document that the row was of, and its date there. */
  schemaName: string | null;
  name: string | null;
  date: string;
  /** Seen by Pacioli when it wrote this link; it was so before that. */
  before?: number;
}
export type LedgerFinding =
  | RowFinding
  /** The record's own links were changed; it has none, or no table. */
  | { what: 'link'; link: number }
  | { what: 'emptied' }
  /** Something in the file that changes rows by itself, now or at a link. */
  | { what: 'triggers'; triggers: string[]; link?: number }
  /** The tables were made in another way, other than by an update. */
  | { what: 'tables'; link?: number };

export interface LedgerChecked {
  findings: LedgerFinding[];
  /** An update was cut off: what is found may be of it. */
  interrupted: boolean;
  links: number;
}

type Key = string;
const keyOf = (table: LedgerTable, row: string): Key =>
  `${LEDGER_TABLES.indexOf(table)} ${row}`;
const placeOf = (key: Key): [LedgerTable, string] => [
  LEDGER_TABLES[Number(key[0])],
  key.slice(2),
];

export function* checkLedger(
  db: Database,
  where: Where = 'main',
  wait = true
): Generator<void, LedgerChecked> {
  const findings: LedgerFinding[] = [];
  /** Each row that the links leave there: its hash, and the link of it. */
  const kept = new Map<Key, [hash: string, link: number]>();
  let seen = 0;
  let last: LedgerLink | null = null;
  let interrupted = false;
  let had = '';

  if (!hasLinks(db, where))
    return { findings: [{ what: 'emptied' }], interrupted, links: 0 };
  const next = db.prepare(
    `${linksIn(where)} where name > ? order by name limit 1`
  );
  const rowsOf = db
    .prepare(`select "rows" from ${where}.${LEDGER_LINK} where name = ?`)
    .pluck();
  /** The row's document, as the link that wrote it says. */
  const written = (key: Key, link: number) => {
    const [table, row] = placeOf(key);
    const [, schemaName = null, name = null, date = ''] =
      groupsOf(rowsOf.get(link))?.find(
        (g) => g[0] === table && g[4].some((r) => r[0] === row && r[2])
      ) ?? [];
    return { table, row, schemaName, name, date };
  };

  function* read() {
    for (let l; (l = next.get(seen) as LedgerLink | undefined); ) {
      const groups = groupsOf(l.rows);
      if (
        !groups ||
        l.prevHash !== (last?.hash ?? '') ||
        l.hash !== linkHash(l)
      )
        findings.push({ what: 'link', link: l.name });
      const { triggers, reason } = reasonOf(l.reason);
      // Once, not at every posting while it was there.
      if (triggers.length && triggers.join() !== had)
        findings.push({ what: 'triggers', triggers, link: l.name });
      had = triggers.join();
      // The one that begins an update has no rows, and is compared.
      const within = l.kind === 'update' || (l.kind === 'updating' && l.count);
      if (last && last.shape !== l.shape && !within)
        findings.push({ what: 'tables', link: l.name });
      for (const [table, schemaName, name, date, rows] of groups ?? [])
        for (const [row, before, after] of rows) {
          const key = keyOf(table, row);
          const was = kept.get(key);
          const odd = { before: l.name };
          // Another program deleted it, and its number was used again.
          if (was && !before)
            findings.push({
              what: 'missing',
              ...written(key, was[1]),
              ...odd,
            });
          else if (was && before !== was[0])
            findings.push({
              what: 'changed',
              ...written(key, was[1]),
              ...odd,
            });
          else if (!was && before)
            findings.push({
              what: 'added',
              ...{ table, row, schemaName, name, date },
              ...odd,
            });
          if (after) kept.set(key, [after, l.name]);
          else kept.delete(key);
        }
      interrupted ||= reason === INTERRUPTED;
      seen = l.name;
      last = l;
      yield;
    }
  }

  yield* read();
  const done = () => ({ findings, interrupted, links: seen });
  if (!last) {
    findings.push({ what: 'emptied' });
    return done();
  }
  if (shapeOf(db).noTable.length) {
    findings.push({ what: 'tables' });
    return done();
  }

  const odd = new Set<Key>();
  const left = new Set(kept.keys());
  for (const table of LEDGER_TABLES)
    for (const rows of piecesOf(db, table)) {
      for (const r of rows) {
        const key = keyOf(table, r.row);
        if (kept.get(key)?.[0] !== r.hash) odd.add(key);
        left.delete(key);
      }
      yield;
    }

  while (wait && db.inTransaction) yield;
  // From here on in one go: nobody writes between these lines.
  for (const _ of read());
  const one = Object.fromEntries(
    LEDGER_TABLES.map((table) => {
      const columns = columnsOf(db, table);
      const get = db
        .prepare(
          `select ${columns
            .map((c) => `"${c}"`)
            .join()} from main.${table} where name is ?`
        )
        .raw();
      return [
        table,
        (row: string): RowRead | null => {
          const values = get.get(nameOf(row)) as unknown[] | undefined;
          return values ? rowRead(columns, values) : null;
        },
      ];
    })
  );
  for (const key of new Set([...odd, ...left])) {
    const [table, row] = placeOf(key);
    const now = one[table](row);
    const was = kept.get(key);
    if (now && !was) {
      const { schemaName, name, date } = now;
      findings.push({ what: 'added', table, row, schemaName, name, date });
    } else if (was && now?.hash !== was[0])
      findings.push({
        what: now ? 'changed' : 'missing',
        ...written(key, was[1]),
      });
  }
  const { triggers, shape } = shapeOf(db);
  if (triggers.length) findings.push({ what: 'triggers', triggers });
  if (shape !== (last as LedgerLink).shape) findings.push({ what: 'tables' });
  return done();
}

/**
 * The whole check at once. Not inside a transaction that writes such rows:
 * it can't wait for its end, and names them as added.
 */
export function checkLedgerNow(db: Database, where?: Where): LedgerChecked {
  const steps = checkLedger(db, where, false);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
