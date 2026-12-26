/**
 * Issue 361: compares the ledger and stock rows with the record of them
 * (`ledgerRecord.ts`). It reads only.
 *
 * In steps, so that other requests run between them: it is a generator, and
 * may be paused at each `yield`, which says whether it only waits. What
 * Pacioli writes meanwhile is read again at the end, in one go, and not while
 * a posting is half done: on the same connection its rows are there before
 * their link is.
 */
import type { Database } from 'better-sqlite3';
import {
  actOf,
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
  shaOf,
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
  /** Another date that the row has now: it moved to it. */
  now?: string;
  /** Seen by Pacioli when it wrote this link; it was so before that. */
  before?: number;
}
export type LedgerFinding =
  | RowFinding
  /** The record's own links were changed; it has none, or no table. */
  | { what: 'link'; link: number }
  | { what: 'emptied' }
  /** The owner's last act isn't the one that the settings keep. */
  | { what: 'act' }
  /** Something in the file that changes rows by itself, now or at a link. */
  | { what: 'triggers'; triggers: string[]; link?: number }
  /** The tables were made in another way, other than by an update. */
  | { what: 'tables'; link?: number };

export interface LedgerChecked {
  findings: LedgerFinding[];
  /** A hash of them all and of what each one is now: another change, another. */
  now: string;
  /** An update was cut off: what is found may be of it. */
  interrupted: boolean;
  links: number;
  /** `none`: this company never had one. While it is off no row is compared. */
  state: 'on' | 'off' | 'none';
}
export interface CheckOptions {
  /** Waits for the end of a posting that is half done. */
  wait?: boolean;
  /**
   * The owner's last act as the settings keep it (`actOf`), read at the end;
   * null where they keep none. Left out: it isn't compared.
   */
  act?: () => string | null;
}

type Key = string;
const keyOf = (table: LedgerTable, row: string): Key =>
  `${LEDGER_TABLES.indexOf(table)} ${row}`;
const placeOf = (key: Key): [LedgerTable, string] => [
  LEDGER_TABLES[Number(key[0])],
  key.slice(2),
];

type Written = Pick<
  Extract<LedgerFinding, { row: string }>,
  'schemaName' | 'name' | 'date'
>;
/** So many links' rows are kept at a time. */
const PARSED = 32;
const hashOf = (f: LedgerFinding, is: string) => shaOf(JSON.stringify([f, is]));

/** Its document and date as Pacioli wrote them, and the date it has now. */
const movedTo = <T extends { date: string }>(now: string, was: T) => ({
  ...was,
  ...(now === was.date ? {} : { now }),
});

export function* checkLedger(
  db: Database,
  where: Where = 'main',
  { wait = true, act }: CheckOptions = {}
): Generator<boolean, LedgerChecked> {
  const findings: LedgerFinding[] = [];
  const asNow: string[] = [];
  /** `is`: what stands in the file there now, as a hash. */
  const found = (f: LedgerFinding, is = '', hash = hashOf(f, is)) => {
    findings.push(f);
    asNow.push(hash);
  };
  /** Each row that the links leave there: its hash, and the link of it. */
  const kept = new Map<Key, [hash: string, link: number]>();
  /** Written since the rows themselves began to be read. */
  const touched = new Set<Key>();
  let startedAgain = false;
  let seen = 0;
  let last: LedgerLink | null = null;
  let interrupted = false;
  let had = '';
  let lastAct: string | null = null;
  const done = (state: LedgerChecked['state']): LedgerChecked => ({
    findings,
    now: shaOf([...asNow].sort().join()),
    interrupted,
    links: seen,
    state,
  });
  /** Not in the middle of a posting: it may still be undone. */
  function* pause() {
    do yield wait && db.inTransaction;
    while (wait && db.inTransaction);
  }

  while (wait && db.inTransaction) yield true;
  if (!hasLinks(db, where)) {
    if (act?.() === null) return done('none');
    found({ what: 'emptied' });
    return done('on');
  }
  const next = db.prepare(
    `${linksIn(where)} where name > ? order by name limit 1`
  );
  /** The rows of the last ones that were asked for: a start's has a thousand. */
  const parsed = new Map<number, Map<Key, Written>>();
  const rowsOf = db
    .prepare(`select "rows" from ${where}.${LEDGER_LINK} where name = ?`)
    .pluck();
  /** The row's document, as the link that wrote it says. */
  const written = (key: Key, link: number) => {
    let rows = parsed.get(link);
    if (!rows) {
      rows = new Map();
      for (const [table, schemaName, name, date, of] of groupsOf(
        rowsOf.get(link)
      ) ?? [])
        for (const [row, , after] of of)
          if (after) rows.set(keyOf(table, row), { schemaName, name, date });
      if (parsed.size >= PARSED) parsed.delete([...parsed.keys()][0]);
      parsed.set(link, rows);
    }
    const [table, row] = placeOf(key);
    const none = { schemaName: null, name: null, date: '' };
    return { table, row, ...(rows.get(key) ?? none) };
  };

  function* read() {
    for (let l; (l = next.get(seen) as LedgerLink | undefined); ) {
      const { triggers, reason } = reasonOf(l.reason);
      // The rows are taken as they were at this link. What was found before
      // it, the owner accepted, or the record was off in between.
      if (l.kind === 'start' && last && last.kind !== 'start') {
        findings.length = 0;
        asNow.length = 0;
        kept.clear();
        startedAgain = true;
        interrupted = false;
        had = '';
      }
      const groups = groupsOf(l.rows);
      if (
        !groups ||
        l.prevHash !== (last?.hash ?? '') ||
        l.hash !== linkHash(l)
      )
        found({ what: 'link', link: l.name }, linkHash(l));
      // Once, not at every posting while it was there.
      if (triggers.length && triggers.join() !== had)
        found({ what: 'triggers', triggers, link: l.name });
      had = triggers.join();
      // The one that begins an update has no rows, and is compared.
      const within = l.kind === 'update' || (l.kind === 'updating' && l.count);
      if (last && last.shape !== l.shape && !within && l.kind !== 'start')
        found({ what: 'tables', link: l.name });
      for (const [table, schemaName, name, date, rows] of groups ?? [])
        for (const [row, before, after] of rows) {
          const key = keyOf(table, row);
          touched.add(key);
          const was = kept.get(key);
          const odd = { before: l.name };
          // Another program deleted it, and its number was used again.
          if (was && !before)
            found({
              what: 'missing',
              ...written(key, was[1]),
              ...odd,
            });
          else if (was && before !== was[0])
            found({
              what: 'changed',
              ...movedTo(date, written(key, was[1])),
              ...odd,
            });
          else if (!was && before)
            found({
              what: 'added',
              ...{ table, row, schemaName, name, date },
              ...odd,
            });
          if (after) kept.set(key, [after, l.name]);
          else kept.delete(key);
        }
      interrupted ||= reason === INTERRUPTED;
      lastAct = actOf(l) ?? lastAct;
      seen = l.name;
      last = l;
      yield* pause();
    }
  }

  yield* read();
  // Links without the start: every row from before it would be one too many.
  if (!last || !lastAct) {
    if (!last && act?.() === null) return done('none');
    found({ what: 'emptied' });
    return done('on');
  }
  const fits = () => {
    if (!act) return;
    const is = act();
    if (is !== lastAct) found({ what: 'act' }, is ?? '');
  };
  if ((last as LedgerLink).kind === 'off') {
    fits();
    return done('off');
  }
  const before = shapeOf(db);
  if (before.noTable.length) {
    found({ what: 'tables' }, before.shape);
    return done('on');
  }

  touched.clear();
  startedAgain = false;
  const odd = new Set<Key>();
  const left = new Set(kept.keys());
  for (const table of LEDGER_TABLES)
    for (const rows of piecesOf(db, table)) {
      for (const r of rows) {
        const key = keyOf(table, r.row);
        if (kept.get(key)?.[0] !== r.hash) odd.add(key);
        left.delete(key);
      }
      yield* pause();
    }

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
  /** The row as it is now beside what the links say of it. */
  const judge = (key: Key): [LedgerFinding, string, string] | null => {
    const [table, row] = placeOf(key);
    const now = one[table](row);
    const was = kept.get(key);
    let f: LedgerFinding;
    if (now && !was) {
      const { schemaName, name, date } = now;
      f = { what: 'added', table, row, schemaName, name, date };
    } else if (was && now?.hash !== was[0])
      f = now
        ? { what: 'changed', ...movedTo(now.date, written(key, was[1])) }
        : { what: 'missing', ...written(key, was[1]) };
    else return null;
    return [f, now?.hash ?? '', hashOf(f, now?.hash ?? '')];
  };
  // Another program can have changed every row. Those of one link follow each
  // other, so that it is read once.
  const linkOf = (key: Key) => kept.get(key)?.[1] ?? 0;
  const judged = new Map<Key, ReturnType<typeof judge>>();
  for (const key of [...new Set([...odd, ...left])].sort(
    (a, b) => linkOf(a) - linkOf(b)
  )) {
    judged.set(key, judge(key));
    yield* pause();
  }
  yield* read();

  // From here on in one go: nobody writes between these lines.
  for (const _ of read());
  fits();
  // Turned off meanwhile.
  if ((last as LedgerLink).kind === 'off') return done('off');
  for (const key of startedAgain ? [...judged.keys()] : touched)
    if (judged.has(key)) judged.set(key, judge(key));
  for (const f of judged.values()) if (f) found(...f);
  const { triggers, made, shape } = shapeOf(db);
  if (triggers.length) found({ what: 'triggers', triggers }, made);
  if (shape !== (last as LedgerLink).shape) found({ what: 'tables' }, shape);
  return done('on');
}

/**
 * The whole check at once. Not inside a transaction that writes such rows:
 * it can't wait for its end, and names them as added.
 */
export function checkLedgerNow(
  db: Database,
  where?: Where,
  act?: CheckOptions['act']
): LedgerChecked {
  const steps = checkLedger(db, where, { wait: false, act });
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
