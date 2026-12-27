/**
 * Issue 361: compares the rows of the books with the record of them
 * (`ledgerRecord.ts`). It reads only.
 *
 * In steps, so that other requests run between them: it is a generator, and
 * may be paused at each `yield`, which says whether it only waits. What
 * Pacioli writes meanwhile is read again at the end, in one go, and not while
 * a posting is half done: on the same connection its rows are there before
 * their link is.
 *
 * A draft isn't in the books yet: what is changed in it is no finding, nor in
 * its lines, unless another program made it one or posted it. Nor are the tax
 * rows of a quote, which has the same table for them.
 */
import type { Database, Statement } from 'better-sqlite3';
import {
  actOf,
  columnsOf,
  dayIn,
  DOCUMENT_TABLES,
  groupsOf,
  hasLinks,
  INTERRUPTED,
  isOfRecord,
  LedgerLink,
  LedgerTable,
  LINES_OF,
  LinkGroup,
  LEDGER_LINK,
  labelOf,
  linkHash,
  linksIn,
  nameOf,
  piecesOf,
  reasonOf,
  RECORD_TABLES,
  RowRead,
  rowRead,
  shaOf,
  shapeOf,
  tablesOf,
  Where,
} from './ledgerRecord';
import {
  BookTable,
  hasPrivateName,
  Held,
  heldOf,
  isBookTable,
  isWithValue,
} from './recordTables';
import { RowKeys } from './rowKeys';

/** A row that isn't as Pacioli wrote it. */
export interface RowFinding {
  what: 'changed' | 'missing' | 'added';
  table: LedgerTable;
  row: string;
  /**
   * The document that the row was of, and its date there. Of a customer and
   * the like the name is an id (`hasPrivateName`): what a check found is kept
   * for good, and their name isn't. `namesOf` has it, until they are deleted in Pacioli.
   */
  schemaName: string | null;
  name: string | null;
  date: string;
  /** Another date that the row has now: it moved to it. */
  now?: string;
  /** Seen by Pacioli when it wrote this link; it was so before that. */
  before?: number;
  /**
   * Of the tables in `recordTables.ts`: the columns that hold something else
   * now; empty where it is none of those that the record keeps. **Never what
   * they hold:** a finding is told to the agent too, and is in logs. That is
   * `valuesOf`, for the owner alone.
   */
  columns?: string[];
  /** The link with what the row held, for `valuesOf`. */
  by?: number;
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
  `${RECORD_TABLES.indexOf(table)} ${row}`;
const placeOf = (key: Key): [LedgerTable, string] => {
  const at = key.indexOf(' ');
  return [RECORD_TABLES[Number(key.slice(0, at))], key.slice(at + 1)];
};
const areDocuments = new Set<string | null>(DOCUMENT_TABLES);
/** Of a document, and without a date of its own. */
const isLine = (table: LedgerTable) => !!LINES_OF[table];

type Written = Pick<
  Extract<LedgerFinding, { row: string }>,
  'schemaName' | 'name' | 'date'
>;
/** So many links' rows are kept at a time. */
const PARSED = 32;
/** So many rows of the record are looked through between two pauses. */
const AT_ONCE = 5000;
const hashOf = (f: LedgerFinding, is: string) => shaOf(JSON.stringify([f, is]));

/** Its document and date as Pacioli wrote them, and the date it has now. */
const movedTo = <T extends { date: string }>(now: string, was: T) => ({
  ...was,
  ...(now === was.date ? {} : { now }),
});

export type RowOfValues = Pick<RowFinding, 'table' | 'row' | 'by'>;
/** The columns that differ, by the alphabet. */
const otherIn = (was: Held, is: Held) =>
  [...new Set([...Object.keys(was), ...Object.keys(is)])]
    .filter((c) => was[c] !== is[c])
    .sort();

const readRow = (
  db: Database,
  table: BookTable,
  row: string,
  keys: RowKeys
): { columns: string[]; values: unknown[] } | null => {
  const columns = columnsOf(db, table);
  const label = hasPrivateName(table) ? keys.labelOf(table, row) : row;
  if (!columns.length || label === null) return null;
  const values = db
    .prepare(
      `select ${columns
        .map((c) => `"${c}"`)
        .join()} from main.${table} where name is ?`
    )
    .raw()
    .get(nameOf(label)) as unknown[] | undefined;
  return values ? { columns, values } : null;
};

/**
 * What a row is called, by its id. Also of one that another program took out,
 * until the owner accepts that; null once it was deleted in Pacioli.
 */
export function namesOf(
  db: Database,
  where: Where,
  of: { table: string; id: string }[]
): (string | null)[] {
  const keys = new RowKeys(db, where);
  return of.map(({ table, id }) =>
    isBookTable(table) ? keys.labelOf(table, id) : null
  );
}

/**
 * What such a row held and holds, for the owner's own page and nothing else:
 * tax numbers and bank accounts are in it. Of a changed row only what differs;
 * null where there is no row, or its link was changed too. `notKept`: what
 * held something else before, which the record doesn't say. `gone`: Pacioli
 * itself renamed or deleted it since. Only that takes its key out; one that
 * another program took out keeps it.
 */
export interface ValuesOfRow {
  was: Held | null;
  is: Held | null;
  notKept: string[];
  gone?: true;
}
export function valuesOf(
  db: Database,
  where: Where,
  f: RowOfValues
): ValuesOfRow {
  const { table, row } = f;
  if (!isBookTable(table)) return { was: null, is: null, notKept: [] };
  const link =
    f.by &&
    (db.prepare(`${linksIn(where)} where name = ?`).get(f.by) as
      | LedgerLink
      | undefined);
  const group =
    link && link.hash === linkHash(link)
      ? groupsOf(link.rows)?.find(
          ([of, , , , rows]) =>
            of === table && rows.some(([name]) => name === row)
        )
      : undefined;
  const held = group?.[4].find(([name]) => name === row)?.[3] ?? null;
  const setting = table === 'SingleValue' ? group?.[2] : undefined;
  const isKept = (c: string) => isWithValue(table, c, setting);
  const keys = new RowKeys(db, where);
  const now = readRow(db, table, row, keys);
  const is = now && heldOf(table, now.columns, now.values, null);
  const hashed = now && rowRead(table, now.columns, now.values, keys).held;
  const label = hasPrivateName(table) ? keys.labelOf(table, row) : row;
  const hasKey = keys.has(table, label ?? '');
  const differs = held && hashed ? otherIn(held, hashed) : null;
  const only = (of: Held, which: (c: string) => boolean) =>
    Object.fromEntries(Object.entries(of).filter(([c]) => which(c)));
  return {
    was: held && only(held, (c) => isKept(c) && (differs?.includes(c) ?? true)),
    is: is && only(is, (c) => differs?.includes(c) ?? true),
    // Without the key nobody can tell which of these differ.
    notKept: Object.keys(held ?? {}).filter(
      (c) => !isKept(c) && (differs ? hasKey && differs.includes(c) : true)
    ),
    ...(!now && hasKey === false ? { gone: true } : {}),
  };
}

/** The documents themselves last: their lines are judged by what was before. */
const inOrder = (groups: LinkGroup[]) =>
  groups.some(([table, of]) => table === of)
    ? [
        ...groups.filter(([table, of]) => table !== of),
        ...groups.filter(([table, of]) => table === of),
      ]
    : groups;

export function* checkLedger(
  db: Database,
  where: Where = 'main',
  { wait = true, act }: CheckOptions = {}
): Generator<boolean, LedgerChecked> {
  const keys = new RowKeys(db, where);
  const findings: LedgerFinding[] = [];
  const asNow: string[] = [];
  /** `is`: what stands in the file there now, as a hash. */
  const found = (f: LedgerFinding, is = '', hash = hashOf(f, is)) => {
    findings.push(f);
    asNow.push(hash);
  };
  /**
   * Each row that the links leave there: its hash, the link of it, and whether
   * the file still has it. By table: one large map takes long to grow.
   */
  type Kept = [hash: string, link: number, there?: true];
  const all = RECORD_TABLES.map(() => new Map<string, Kept>());
  const rowsIn = (table: LedgerTable) => all[RECORD_TABLES.indexOf(table)];
  const keptOf = (key: Key) => {
    const [table, row] = placeOf(key);
    return rowsIn(table).get(row);
  };
  /** The documents that the links leave as drafts. */
  const drafts = new Set<Key>();
  let documents = false;
  /** Written since the rows themselves began to be read. */
  const touched = new Set<Key>();
  let isScanned = false;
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
  const parsed = new Map<number, Map<Key, { of: Written; held?: Held }>>();
  const rowsOf = db
    .prepare(`select "rows" from ${where}.${LEDGER_LINK} where name = ?`)
    .pluck();
  const rowAt = (key: Key, link: number) => {
    let rows = parsed.get(link);
    if (!rows) {
      rows = new Map();
      for (const [table, schemaName, name, date, of] of groupsOf(
        rowsOf.get(link)
      ) ?? [])
        for (const [row, , after, held] of of)
          if (after)
            rows.set(keyOf(table, row), {
              of: { schemaName, name, date },
              held,
            });
      if (parsed.size >= PARSED) parsed.delete([...parsed.keys()][0]);
      parsed.set(link, rows);
    }
    return rows.get(key);
  };
  /** The row's document, as the link that wrote it says. */
  const written = (key: Key, link: number): Place & Written => {
    const [table, row] = placeOf(key);
    const none = { schemaName: null, name: null, date: '' };
    const of = rowAt(key, link)?.of ?? none;
    const date = isLine(table) ? dayOf(of) : of.date;
    return { table, row, ...of, date };
  };

  type Of = Pick<Written, 'schemaName' | 'name'>;
  type Place = { table: LedgerTable; row: string };
  /** The document itself, where the record has such ones. */
  const itself = ({ schemaName, name }: Of): Key | null =>
    documents && areDocuments.has(schemaName) && name !== null
      ? keyOf(schemaName as LedgerTable, labelOf(name))
      : null;
  const inFile = new Map<LedgerTable, Statement>();
  const fileHas = (key: Key) => {
    const [table, row] = placeOf(key);
    let get = inFile.get(table);
    if (!get) {
      get = db.prepare(
        `select date, submitted from main.${table} where name is ?`
      );
      inFile.set(table, get);
    }
    return get.get(nameOf(row)) as
      | { date: unknown; submitted: unknown }
      | undefined;
  };
  /** Of a line, which has none: its document's, as Pacioli wrote it. */
  function dayOf(of: Of): string {
    const key = itself(of);
    const was = key && keptOf(key);
    if (was) return written(key, was[1]).date;
    return dayNow(of);
  }
  function dayNow(of: Of): string {
    const key = itself(of);
    const date = key && fileHas(key)?.date;
    return typeof date === 'string' ? dayIn(date) : '';
  }
  /**
   * The line's document as Pacioli reads it, by `parent` alone: a posted one
   * of that name before what the row itself says. `now`: as the file has it,
   * not only the links.
   */
  const readAs = (
    table: LedgerTable,
    { schemaName: says, name }: Of,
    now: boolean,
    posted: Set<Key> | null = null
  ): { of: Of; is: 'posted' | 'draft' | 'none' } => {
    let is: 'draft' | 'none' = 'none';
    if (name !== null)
      for (const schemaName of LINES_OF[table] ?? []) {
        const key = keyOf(schemaName, labelOf(name));
        const has = now && fileHas(key);
        const had = !!keptOf(key);
        if (
          posted?.has(key) ||
          (had && !drafts.has(key)) ||
          (has && has.submitted)
        )
          return { of: { schemaName, name }, is: 'posted' };
        if (had || has) is = 'draft';
      }
    return { of: { schemaName: says, name }, is };
  };
  /** A line of a draft or a quote, that another document has now, as `to`. */
  const isNewOf = (to: ReturnType<typeof readAs>, key: Key, link: number) => {
    const of = written(key, link);
    return (
      to.is === 'posted' &&
      (of.name !== to.of.name || of.schemaName !== to.of.schemaName) &&
      isLine(of.table) &&
      isOfDraft(of.table, [of], false)
    );
  };
  /**
   * Whether a line is of drafts only, or of what isn't in the books: `of` are
   * the document that Pacioli wrote it for, and the one that it has now.
   */
  const isOfDraft = (
    table: LedgerTable,
    of: Of[],
    now: boolean,
    posted: Set<Key> | null = null
  ): boolean => {
    let any = false;
    for (const one of of) {
      const { is } = readAs(table, one, now, posted);
      if (is === 'posted' || one.schemaName === null) return false;
      any ||= is === 'draft' || !areDocuments.has(one.schemaName);
    }
    return any;
  };

  function* read() {
    for (let l; (l = next.get(seen) as LedgerLink | undefined); ) {
      const { triggers, reason } = reasonOf(l.reason);
      // The rows are taken as they were at this link. What was found before
      // it, the owner accepted, or the record was off in between.
      if (l.kind === 'start' && last && last.kind !== 'start') {
        findings.length = 0;
        asNow.length = 0;
        for (const rows of all) rows.clear();
        drafts.clear();
        documents = false;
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
      // It is of more tables from here on.
      const wider = l.kind === 'documents' && last?.kind !== 'documents';
      documents ||= l.kind === 'documents';
      if (
        last &&
        last.shape !== l.shape &&
        !within &&
        !wider &&
        l.kind !== 'start'
      )
        found({ what: 'tables', link: l.name });
      // A draft that another program changed, and that is posted here: from
      // now on it is in the books, with that change.
      const posted = new Set<Key>();
      for (const [table, schemaName, , , rows, draft = 0] of groups ?? [])
        if (table === schemaName && !(draft % 2))
          for (const [row, , after] of rows)
            if (after) posted.add(keyOf(table, row));
      for (const [table, schemaName, name, date, rows, draft = 0] of inOrder(
        groups ?? []
      )) {
        const now = { schemaName, name };
        for (const [row, before, after] of rows) {
          const key = keyOf(table, row);
          if (isScanned) touched.add(key);
          const kept = rowsIn(table);
          const was = kept.get(row);
          const isDraft = () =>
            areDocuments.has(table) &&
            (!isLine(table)
              ? !posted.has(key) &&
                (!was || drafts.has(key)) &&
                (!before || draft >= 2)
              : isOfDraft(
                  table,
                  [
                    ...(was ? [written(key, was[1])] : []),
                    ...(before ? [now] : []),
                  ],
                  false,
                  posted
                ));
          if (before !== (was?.[0] ?? null) && !isDraft()) {
            const at = readAs(table, now, false, posted);
            const day = isLine(table) ? dayOf(at.of) : date;
            if (!was || isNewOf(at, key, was[1]))
              found({
                what: 'added',
                ...{ table, row, ...at.of, date: day, before: l.name },
              });
            // Another program deleted it, and its number was used again.
            else if (!before)
              found({
                what: 'missing',
                ...written(key, was[1]),
                before: l.name,
                ...(isBookTable(table) ? { by: was[1] } : {}),
              });
            else
              found({
                what: 'changed',
                ...movedTo(day, written(key, was[1])),
                before: l.name,
                ...(isBookTable(table) ? { by: was[1] } : {}),
              });
          }
          if (after) kept.set(row, [after, l.name]);
          else kept.delete(row);
          if (after && draft % 2) drafts.add(key);
          else drafts.delete(key);
        }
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
  const before = shapeOf(db, tablesOf(documents));
  if (before.noTable.length) {
    found({ what: 'tables' }, before.shape);
    return done('on');
  }

  isScanned = true;
  startedAgain = false;
  const odd = new Set<Key>();
  const tables = tablesOf(documents);
  for (const table of tables) {
    const kept = rowsIn(table);
    for (const rows of piecesOf(db, table, keys)) {
      for (const r of rows) {
        const was = kept.get(r.row);
        if (was) was[2] = true;
        if (was?.[0] !== r.hash) odd.add(keyOf(table, r.row));
      }
      yield* pause();
    }
    let n = 0;
    for (const [row, was] of kept) {
      if (!was[2]) odd.add(keyOf(table, row));
      if (++n % AT_ONCE === 0) yield* pause();
    }
  }

  const one = Object.fromEntries(
    tables.map((table) => {
      const columns = columnsOf(db, table);
      // Of one country, or taken out of the file.
      if (!columns.length) return [table, () => null];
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
          const label =
            isBookTable(table) && hasPrivateName(table)
              ? keys.labelOf(table, row)
              : row;
          const values =
            label === null
              ? undefined
              : (get.get(nameOf(label)) as unknown[] | undefined);
          const now = values ? rowRead(table, columns, values, keys) : null;
          return now && isOfRecord(now, table) ? now : null;
        },
      ];
    })
  );
  /** The row as it is now beside what the links say of it. */
  const judge = (key: Key): [LedgerFinding, string, string] | null => {
    const [table, row] = placeOf(key);
    const now = one[table](row);
    const was = keptOf(key);
    if (now?.hash === was?.[0]) return null;
    const had = was && written(key, was[1]);
    if (
      areDocuments.has(table) &&
      (!isLine(table)
        ? (!was || drafts.has(key)) && (!now || !!now.draft)
        : isOfDraft(
            table,
            [had, now].flatMap((of) => of ?? []),
            true
          ))
    )
      return null;
    const at = now && readAs(table, now, true);
    const day = at && (isLine(table) ? dayNow(at.of) : now.date);
    let f: RowFinding;
    if (at && (!had || isNewOf(at, key, was[1])))
      f = { what: 'added', table, row, ...at.of, date: day! };
    else if (at) f = { what: 'changed', ...movedTo(day!, had!) };
    else f = { what: 'missing', ...had! };
    if (was && f.what !== 'added' && isBookTable(table)) {
      f.by = was[1];
      if (now)
        f.columns = otherIn(rowAt(key, was[1])?.held ?? {}, now.held ?? {});
    }
    return [f, now?.hash ?? '', hashOf(f, now?.hash ?? '')];
  };
  // Another program can have changed every row. Those of one link follow each
  // other, so that it is read once.
  const linkOf = (key: Key) => keptOf(key)?.[1] ?? 0;
  const judged = new Map<Key, ReturnType<typeof judge>>();
  for (const key of [...odd].sort((a, b) => linkOf(a) - linkOf(b))) {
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
  const { triggers, made, shape } = shapeOf(db, tablesOf(documents));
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
