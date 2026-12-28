/**
 * Issue 361: a record of every ledger and stock row that Pacioli wrote, so
 * that one that another program changed in the company file can be named. From
 * v0.4.70 on also of the documents themselves (`DOCUMENT_TABLES`), where the
 * owner turned it on since or said so (`documents`), and with them of what the
 * figures are read by (`recordTables.ts`).
 *
 * **No list of ways to post.** SQLite reports each row that this connection
 * adds, changes or deletes, by temporary triggers: they belong to the
 * connection, aren't stored in the file, and no other program runs them. What
 * is reported goes into a link of `LedgerLink`, in the transaction of the rows
 * themselves. A row that differs from the links was changed outside
 * (`ledgerCheck.ts`).
 *
 * **Off, unless the owner turned it on** (agent-tools/ledgerRecord.ts). The
 * tests keep one for every company they make (tests/harness/ledgerRecords.ts).
 */
import type { Database, Statement } from 'better-sqlite3';
import { RUNNING } from './neededVersion';
import {
  BookTable,
  BOOK_SETTINGS,
  BOOK_TABLES,
  hasPrivateName,
  Held,
  heldOf,
  isBookSetting,
  isBookTable,
  WORKED_OUT,
} from './recordTables';
import { labelOf, nameOf, ROW_KEY, RowKeys, shaOf, Where } from './rowKeys';

export { labelOf, nameOf, shaOf };
export type { Where };

export const LEDGER_LINK = 'LedgerLink';
export const LEDGER_TABLES = [
  'AccountingLedgerEntry',
  'StockLedgerEntry',
] as const;
/** What returns, statements of what is owed and prints read. */
export const DOCUMENT_TABLES = [
  'SalesInvoice',
  'SalesInvoiceItem',
  'PurchaseInvoice',
  'PurchaseInvoiceItem',
  'TaxSummary',
  'Payment',
  'PaymentFor',
  'JournalEntry',
  'JournalEntryAccount',
  'Shipment',
  'ShipmentItem',
  'PurchaseReceipt',
  'PurchaseReceiptItem',
  'StockMovement',
  'StockMovementItem',
  'JournalEntryLink',
] as const;
/**
 * The documents that have such lines. Pacioli reads a line by its `parent`
 * alone, so whatever its `parentSchemaName` says it is of each of these.
 */
export const LINES_OF: { [table in LedgerTable]?: readonly LedgerTable[] } = {
  SalesInvoiceItem: ['SalesInvoice'],
  PurchaseInvoiceItem: ['PurchaseInvoice'],
  // Quotes and orders have such rows too, and aren't in the books.
  TaxSummary: ['SalesInvoice', 'PurchaseInvoice', 'Payment'],
  PaymentFor: ['Payment'],
  JournalEntryAccount: ['JournalEntry'],
  JournalEntryLink: ['JournalEntry'],
  ShipmentItem: ['Shipment'],
  PurchaseReceiptItem: ['PurchaseReceipt'],
  StockMovementItem: ['StockMovement'],
};
/** Their order is that of the triggers and reports: new ones go last. */
export const RECORD_TABLES = [
  ...LEDGER_TABLES,
  ...DOCUMENT_TABLES,
  ...BOOK_TABLES,
] as const;
export type LedgerTable = typeof RECORD_TABLES[number];
export const isRecordTable = (name: string): name is LedgerTable =>
  (RECORD_TABLES as readonly string[]).includes(name);
export const isLedgerTable = (name: LedgerTable) =>
  (LEDGER_TABLES as readonly string[]).includes(name);

/**
 * `updating` is followed by `update`, unless the update was cut off.
 * `accepted` and `off` are the owner's acts, each followed by `start` when the
 * record goes on; what was found before that is told, and not open any more.
 * `documents`: from here on the documents and what the figures are read by
 * too, with their rows as they are.
 * After a `start`, or the owner's act on a record that goes on.
 * `checked` keeps what a check found, or that it found nothing.
 */
export type LinkKind =
  | 'start'
  | 'documents'
  | 'written'
  | 'updating'
  | 'update'
  | 'accepted'
  | 'off'
  | 'checked';
/** What the owner does with the record (LedgerRecord.act). */
export type OwnerAct = 'start' | 'again' | 'documents' | 'off';
const ACTS: readonly LinkKind[] = ['start', 'documents', 'accepted', 'off'];
const LIST_OF_ACTS = ACTS.map((k) => `'${k}'`).join();
/**
 * The last of them, by its number and hash. The settings of the company file
 * keep it too (SystemSettings.ledgerRecord): a record that somebody took out,
 * or acts that the owner didn't do, don't fit it.
 */
export const actOf = (l: Pick<LedgerLink, 'kind' | 'name' | 'hash'>) =>
  ACTS.includes(l.kind) ? `${l.name}:${l.hash}` : null;

/** A row before and after: null where there is none. Hashes. */
export type RowChange = [
  row: string,
  before: string | null,
  after: string | null,
  /** Of the tables in `recordTables.ts`: what it holds after. */
  held?: Held
];
/** The rows of one document, as a link has them. */
export type LinkGroup = [
  table: LedgerTable,
  schemaName: string | null,
  name: string | null,
  date: string,
  rows: RowChange[],
  /** Of a document that was a draft: 1 as this link left it, 2 as it was. */
  draft?: number
];

export interface LedgerLink {
  name: number;
  kind: LinkKind;
  rows: string;
  count: number;
  at: string;
  appVersion: string;
  shape: string;
  reason: string | null;
  prevHash: string;
  hash: string;
}

export interface LedgerTold {
  link: number;
  at: string;
  /** As it was written there: the owner's words, or what a check found. */
  reason: string | null;
  /** Of a check, or when it was turned off: not as its own hash has it. */
  changed?: true;
}
export interface LedgerAct extends LedgerTold {
  kind: 'start' | 'documents' | 'accepted' | 'off';
}
export interface LedgerHistory {
  /** By the links alone: `none` also where another program took them out. */
  state: 'on' | 'off' | 'none';
  /** The documents too, not only the ledger and stock. */
  documents: boolean;
  /** The owner's acts, and what checks found since the last; oldest first. */
  acts: LedgerAct[];
  checks: LedgerTold[];
}

const COLUMNS =
  'name, kind, "rows", "count", at, appVersion, shape, reason, prevHash, hash';
export const linksIn = (where: Where) =>
  `select ${COLUMNS} from ${where}.${LEDGER_LINK}`;
export const TABLES_CHANGED =
  'Another program changed the tables of the ledger. Nothing was done.';
/** The reason of a link that closes an update that was cut off. */
export const INTERRUPTED = 'interrupted';
const PER_LINK = 1000;
/**
 * Written by whoever wrote the row last: it says nothing of the figures. And
 * a file that hangs on a document itself: each save would read all of it.
 */
const NOT_HASHED = new Set([
  'modified',
  'createdBy',
  'modifiedBy',
  'attachment',
]);

/** What the chain holds of a link: all of it, and the link before. */
export const linkHash = (l: Omit<LedgerLink, 'hash'>) =>
  shaOf(
    JSON.stringify([
      l.prevHash,
      l.name,
      l.kind,
      l.rows,
      l.count,
      l.at,
      l.appVersion,
      l.shape,
      l.reason,
    ])
  );

/** The owner's last act as the settings of this file keep it (`actOf`). */
export function actInSettings(db: Database): string | null {
  const kept = db
    .prepare(
      `select value from main.SingleValue where parent = 'SystemSettings' and fieldname = 'ledgerRecord'`
    )
    .pluck()
    .get();
  return kept ? String(kept) : null;
}

const tableIn = (where: Where) =>
  `create table if not exists ${where}.${LEDGER_LINK} (name integer primary key, kind text not null, "rows" text not null, "count" integer not null, at text not null, appVersion text not null, shape text not null, reason text, prevHash text not null, hash text not null, keyId text, signature text)`;

/** The columns that the table has in the file, whatever this version knows. */
export const columnsOf = (db: Database, table: LedgerTable): string[] =>
  (db.pragma(`main.table_info(${table})`) as { name: string }[])
    .map((c) => c.name)
    .filter(
      (c) =>
        !NOT_HASHED.has(c) &&
        !(isBookTable(table) && WORKED_OUT[table]?.includes(c))
    );

/**
 * Of the values as they are stored, each with its column. Null is left out,
 * so a new column that is empty changes no hash. `key`: the row's own.
 */
export function rowHash(
  columns: string[],
  values: unknown[],
  key?: string
): string {
  const held = columns.flatMap((c, i) =>
    values[i] === null || values[i] === undefined ? [] : [c, values[i]]
  );
  return shaOf(JSON.stringify(key ? [key, ...held] : held)).slice(0, 22);
}

export interface RowRead {
  /** By its name; of a table whose names are private by its id (rowKeys.ts). */
  row: string;
  hash: string;
  /** The document that it is, or that it is of; its name as `row` has it. */
  schemaName: string | null;
  name: string | null;
  /** Empty for a line: its document has it. */
  date: string;
  draft?: 1;
  held?: Held;
}
/**
 * The day of a stored date, as `storedCalendarDate` (utils/dates.ts) has it
 * and the pages show it: UTC midnight is how a day is stored and names it in
 * every time zone; any other time is a moment, and its day is the one here.
 * Not that function itself: each row of the books comes by here.
 */
export function dayIn(date: string): string {
  const at = /^\d{4}-\d\d-\d\dT(?!00:00:00(\.000)?Z).*Z$/.test(date)
    ? new Date(date)
    : null;
  const written = date.slice(0, 10);
  // JavaScript reads the 31st of February as a day in March.
  if (!at || isNaN(+at) || at.toISOString().slice(0, 10) !== written)
    return written;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${String(at.getFullYear()).padStart(4, '0')}-${two(
    at.getMonth() + 1
  )}-${two(at.getDate())}`;
}
/** Where a table names the document that its rows are of. */
const placeIn = (table: LedgerTable, columns: string[]) =>
  isLedgerTable(table)
    ? ['referenceType', 'referenceName']
    : table === 'SingleValue'
    ? ['parent', 'fieldname']
    : columns.includes('parentSchemaName')
    ? ['parentSchemaName', 'parent']
    : [null, 'name'];
const isSettings = (kind: string | null) =>
  Object.prototype.hasOwnProperty.call(BOOK_SETTINGS, String(kind));
/**
 * What a row of the record can be, or be a line of: a table, or settings,
 * which have lines too (India's `ExportLut`). Any other another program wrote.
 */
export const isKnownKind = (kind: string | null): boolean =>
  (RECORD_TABLES as readonly (string | null)[]).includes(kind) ||
  isSettings(kind);
/** Whether a link may name what a line is of: not where it can be a person. */
const isNamed = (kind: string | null, name: string) =>
  // Of settings there is one, which has their name.
  isSettings(kind)
    ? name === kind
    : isKnownKind(kind) && !hasPrivateName(kind!);
export function rowRead(
  table: LedgerTable,
  columns: string[],
  values: unknown[],
  keys: RowKeys
): RowRead {
  const [type, name] = placeIn(table, columns);
  const of = (column: string) => values[columns.indexOf(column)];
  const text = (v: unknown) =>
    v === null || v === undefined ? null : String(v);
  const schemaName = type ? text(of(type)) : table;
  const read = {
    row: labelOf(of('name')),
    schemaName,
    name: text(of(name!)),
    date: dayIn(text(of('date')) ?? ''),
  };
  if (!isBookTable(table))
    return {
      ...read,
      hash: rowHash(columns, values),
      ...(!type && !of('submitted') ? { draft: 1 as const } : {}),
    };
  // The size of a window is no matter of the record, and gets no key.
  if (!isOfRecord(read, table)) return { ...read, hash: '' };
  const { id, key } = keys.of(table, read.row);
  if (hasPrivateName(table)) read.row = read.name = id;
  else if (
    type &&
    table !== 'SingleValue' &&
    read.name !== null &&
    !isNamed(schemaName, read.name)
  )
    read.name =
      (isBookTable(schemaName ?? '')
        ? keys.idOfParent(schemaName as BookTable, labelOf(of(name!)))
        : null) ?? hashIn(key, name!, read.name);
  return {
    ...read,
    hash: rowHash(columns, values, key),
    held: heldOf(table, columns, values, (c, v) => hashIn(key, c, v)),
  };
}
/** One column's, so that the owner can be told which was changed. */
const hashIn = (key: string, column: string, value: string | number) =>
  `#${shaOf(JSON.stringify([key, column, value])).slice(0, 12)}`;
/** All settings are in one table, also the size of a window. */
export const isOfRecord = (
  r: Pick<RowRead, 'schemaName' | 'name'>,
  table: LedgerTable
) => table !== 'SingleValue' || isBookSetting(r.schemaName, r.name);

/** The rows of a table, a piece at a time; none of one that isn't there. */
export function* piecesOf(
  db: Database,
  table: LedgerTable,
  keys: RowKeys
): Generator<RowRead[]> {
  const columns = columnsOf(db, table);
  if (!columns.length) return;
  // As text: another program can give a row any number, also one below 0 or
  // one that JavaScript can't hold.
  const read = (after: string) =>
    db
      .prepare(
        `select cast(rowid as text), ${columns
          .map((c) => `"${c}"`)
          .join()} from main.${table} ${after} order by rowid limit ${PER_LINK}`
      )
      .raw();
  const next = read('where rowid > ?');
  for (
    let rows = read('').all() as unknown[][];
    rows.length;
    rows = next.all(BigInt(rows[rows.length - 1][0] as string)) as unknown[][]
  )
    yield rows
      .map((r) => rowRead(table, columns, r.slice(1), keys))
      .filter((r) => isOfRecord(r, table));
}

/**
 * What the file does to these rows by itself, as Pacioli never makes it:
 * triggers, which run on Pacioli's own connection too; and a hash of how the
 * tables are made.
 */
export function shapeOf(
  db: Database,
  of: readonly LedgerTable[] = LEDGER_TABLES
) {
  const all = db
    .prepare(
      `select type, name, sql from main.sqlite_master where type = 'trigger' or name in (${of
        .map((t) => `'${t}'`)
        .join()}) order by type, name`
    )
    .all() as { type: string; name: string; sql: string }[];
  const triggers = all.filter((x) => x.type === 'trigger');
  const tables = all.filter((x) => x.type !== 'trigger');
  return {
    triggers: triggers.map((x) => x.name),
    /** What they do. */
    made: shaOf(JSON.stringify(triggers)),
    shape: shaOf(JSON.stringify(tables)).slice(0, 22),
    /** Without which nothing can be compared. One country's may be missing. */
    noTable: of.filter((t) =>
      tables.some((x) => x.name === t)
        ? !tables.some((x) => x.name === t && x.type === 'table') ||
          !canBeRead(db, t)
        : !isBookTable(t)
    ),
  };
}

/** Not if another program made it again without row numbers, or a column. */
function canBeRead(db: Database, table: LedgerTable): boolean {
  try {
    const has = columnsOf(db, table);
    const needs = isLedgerTable(table)
      ? ['date', 'referenceType', 'referenceName']
      : table === 'SingleValue'
      ? ['parent', 'fieldname']
      : has.includes('parentSchemaName')
      ? ['parent']
      : isBookTable(table)
      ? []
      : ['date', 'submitted'];
    db.prepare(`select rowid, ${['name', ...needs].join()} from main.${table}`);
    return true;
  } catch {
    return false;
  }
}

/** Whether `where` has the table of the links, on or off, with its columns. */
export function hasLinks(db: Database, where: Where): boolean {
  const has = (
    db.pragma(`${where}.table_info(${LEDGER_LINK})`) as { name: string }[]
  ).map((c) => c.name);
  return COLUMNS.split(', ').every((c) => has.includes(c.replace(/"/g, '')));
}

/** The rows of a link, or null if they aren't what Pacioli writes there. */
export function groupsOf(rows: unknown): LinkGroup[] | null {
  try {
    const groups = JSON.parse(String(rows)) as LinkGroup[];
    const sound = groups.every(
      (g) =>
        isRecordTable(g[0]) &&
        g[4].every((r) => Array.isArray(r) && typeof r[0] === 'string')
    );
    return sound ? groups : null;
  } catch {
    return null;
  }
}

export class LedgerReportsGoneError extends Error {
  readonly code = 'LEDGER_REPORTS_GONE';
  constructor() {
    super(
      'Pacioli can’t see which ledger rows this change wrote, so it wrote nothing. Restart Pacioli and try again.'
    );
    this.name = 'LedgerReportsGoneError';
  }
}

/** A link's reason, and the triggers that the file had when it was written. */
export function reasonOf(reason: string | null): {
  triggers: string[];
  reason: string | null;
} {
  try {
    if (reason?.startsWith('{"triggers":'))
      return JSON.parse(reason) as {
        triggers: string[];
        reason: string | null;
      };
  } catch {
    // Changed by another program: its link's hash says so.
  }
  return { triggers: [], reason };
}

const triggersOf = (table: LedgerTable) =>
  ['i', 'u', 'd'].map((on) => `pacioli_l${RECORD_TABLES.indexOf(table)}${on}`);
/**
 * Whether the documents are in it since its last start. By the links alone;
 * a start is followed by its `documents` at once.
 */
export const hasDocuments = (db: Database, where: Where): boolean =>
  db
    .prepare(
      `select kind from ${where}.${LEDGER_LINK} where kind in ('start', 'documents') order by name desc limit 1`
    )
    .pluck()
    .get() === 'documents';
export const tablesOf = (documents: boolean): readonly LedgerTable[] =>
  documents ? RECORD_TABLES : LEDGER_TABLES;

export class LedgerRecord {
  /** Whose rows it holds. */
  #tables: readonly LedgerTable[] = LEDGER_TABLES;
  /** Of those that are in the file. */
  #columns: { [table in LedgerTable]?: string[] } = {};
  /** The columns of the reports: as many as the widest table has. */
  #slots: string[] = [];
  #updating = false;
  readonly #keys: RowKeys;
  #seen: { version: number; shape: ReturnType<typeof shapeOf> } | null = null;
  #links: Record<'last' | 'put', Statement> | null = null;
  #reports: Record<'live' | 'read' | 'clear', Statement> | null = null;

  private constructor(readonly db: Database, readonly where: Where) {
    LedgerRecord.reportsInMemory(db);
    this.#keys = new RowKeys(db, where, true);
  }

  /**
   * SQLite would keep the reports in a file in the temporary folder, and a
   * full disk there would make a posting fail. It refuses the change within a
   * transaction once the connection has used that file: so the owner's act
   * asks for it before its own begins (`DatabaseCore.beforeLedgerAct`).
   */
  static reportsInMemory(db: Database): void {
    if (!db.inTransaction) db.pragma('temp_store = MEMORY');
  }

  /**
   * For a connection just made: null when this file keeps no record. Also when
   * a program damaged its table or those of the rows: the books still open,
   * and the check says what is wrong.
   */
  static of(db: Database): LedgerRecord | null {
    if (!hasLinks(db, 'main')) return null;
    const record = new LedgerRecord(db, 'main');
    record.#tables = tablesOf(hasDocuments(db, 'main'));
    if (shapeOf(db, record.#tables).noTable.length) return null;
    const last = record.#last()?.kind;
    if (last === 'off') return null;
    record.#attach();
    // What the update that was cut off changed can't be known: it is found
    // as a change, and the check says that this may be why.
    try {
      if (last === 'updating') record.#link('update', [], INTERRUPTED);
    } catch (error) {
      // A file that may only be read opens too, and nothing is written in it.
      if (!/^SQLITE_READONLY/.test((error as { code?: string }).code ?? ''))
        throw error;
    }
    return record;
  }

  /**
   * An act of the owner: `start` it, `again` with the rows as they are now
   * (`reason` says what was accepted; nothing is put back), or `off`: the
   * table stays, so its links can be read. `record` is the connection's own:
   * null where there is none, as it was off or its table was damaged.
   * `again` keeps to the tables that it had; `start` takes all; `documents`
   * leaves open what is.
   */
  static act(
    db: Database,
    record: LedgerRecord | null,
    act: OwnerAct,
    reason: string
  ): LedgerRecord | null {
    // Within Pacioli's transaction this is a savepoint that its list of them
    // (transactionEnd.ts) doesn't know: so nothing in here may wait.
    return db.transaction(() => {
      record?.settle();
      if (act === 'documents') {
        if (!record || record.#tables !== LEDGER_TABLES)
          throw new Error('There is no record that lacks the documents.');
        // The link that takes them in may have another shape, by theirs only.
        if (shapeOf(db, LEDGER_TABLES).shape !== record.#last()?.shape)
          throw new Error(TABLES_CHANGED);
        // One of its own, as for the other acts: with a passkey this is tried
        // and undone first, and then the record that was in use goes on.
        const next = new LedgerRecord(db, 'main');
        record.#detach();
        next.#takesDocuments(reason);
        next.#attach();
        return next;
      }
      const documents =
        act === 'start' || !hasLinks(db, 'main') || hasDocuments(db, 'main');
      // Another program changed its columns: nothing can be written in it.
      if (!hasLinks(db, 'main'))
        db.exec(`drop table if exists main.${LEDGER_LINK}`);
      if (act === 'start') return LedgerRecord.start(db, 'main', reason);
      db.exec(tableIn('main'));
      const own = record ?? new LedgerRecord(db, 'main');
      own.#link(act === 'off' ? 'off' : 'accepted', [], reason);
      if (record) record.#detach();
      if (act === 'off') RowKeys.takeOut(db, 'main');
      return act === 'off'
        ? null
        : LedgerRecord.start(db, 'main', null, documents);
    })();
  }

  /**
   * Before a check that may write: rows that another program added get their
   * keys, so that they can be named and are the same ones at the next.
   */
  keysForAll() {
    const { db } = this;
    if (this.#tables === LEDGER_TABLES || db.inTransaction) return;
    const all = db.transaction(() => {
      this.#keys.make();
      for (const table of this.#tables.filter(isBookTable)) {
        if (!columnsOf(db, table).length) continue;
        const names = db
          .prepare(
            `select name from main."${table}" t where not exists (select 1 from ${this.where}.${ROW_KEY} k where k.tbl = '${table}' and k."row" = t.name)`
          )
          .pluck()
          .all();
        for (const name of table === 'SingleValue' ? [] : names)
          this.#keys.of(table, labelOf(name));
      }
    });
    this.#keys.inOneGo(all);
  }

  /** What a check found. Not while anything else is written. */
  checked(result: string) {
    this.db.transaction(() => {
      this.settle();
      this.#link('checked', [], result);
    })();
  }

  /** That the file was made the books, say: a link of no rows. */
  says(what: string) {
    this.settle();
    this.#link('written', [], what);
  }

  /** Whether this record holds the rows of `table`. */
  holds(table: string): table is LedgerTable {
    return (this.#tables as readonly string[]).includes(table);
  }

  /** The owner's last act (`actOf`): null for a file that has none. */
  static lastAct(db: Database): string | null {
    if (!hasLinks(db, 'main')) return null;
    const last = db
      .prepare(
        `${linksIn(
          'main'
        )} where kind in (${LIST_OF_ACTS}) order by name desc limit 1`
      )
      .get() as LedgerLink | undefined;
    return last ? actOf(last) : null;
  }

  /** Whether there is any link: read at each look, a record can be taken out. */
  static any(db: Database): boolean {
    return (
      hasLinks(db, 'main') &&
      !!db.prepare(`select 1 from main.${LEDGER_LINK} limit 1`).get()
    );
  }

  /** Its history, without comparing anything. */
  static history(db: Database): LedgerHistory {
    const out: LedgerHistory = {
      ...{ state: 'none', documents: false },
      ...{ acts: [], checks: [] },
    };
    if (!hasLinks(db, 'main')) return out;
    const all = db
      .prepare(
        `select name as link, kind, at, reason from main.${LEDGER_LINK} where kind in (${LIST_OF_ACTS}, 'checked') order by name`
      )
      .iterate() as Iterable<LedgerTold & { kind: LinkKind }>;
    let before = '';
    for (const { kind, ...l } of all) {
      const told = { ...l, reason: reasonOf(l.reason).reason };
      if (kind === 'checked') out.checks.push(told);
      // A large ledger's start is many links, the documents' last.
      else if (
        !(kind === before || (kind === 'documents' && before === 'start'))
      ) {
        // The documents, added later, leave open what is.
        if (kind !== 'documents') out.checks = [];
        out.acts.push({ kind: kind as LedgerAct['kind'], ...told });
        out.state = kind === 'off' ? 'off' : 'on';
      }
      if (kind !== 'checked') out.documents = kind === 'documents';
      before = kind;
    }
    // Not a start's: it has all rows of the books.
    const whole = db.prepare(`${linksIn('main')} where name = ?`);
    for (const told of out.state === 'off' ? out.acts.slice(-1) : out.checks) {
      const l = whole.get(told.link) as LedgerLink;
      if (linkHash(l) !== l.hash) told.changed = true;
    }
    return out;
  }

  /** Starts one, with the rows as they are now. Also after it was off. */
  static start(
    db: Database,
    where: Where,
    reason: string | null = null,
    documents = true
  ) {
    const record = new LedgerRecord(db, where);
    db.transaction(() => {
      db.exec(tableIn(where));
      const last = record.#last()?.kind;
      if (last && last !== 'off' && last !== 'accepted')
        throw new Error('The ledger record is on already.');
      record.#takes('start', LEDGER_TABLES, reason);
      if (documents) record.#takesDocuments(reason);
    })();
    record.#attach();
    return record;
  }

  #takesDocuments(reason: string | null) {
    this.#tables = RECORD_TABLES;
    this.#seen = null;
    this.#takes('documents', [...DOCUMENT_TABLES, ...BOOK_TABLES], reason);
  }

  /** The rows of these tables as they are now. */
  #takes(
    kind: 'start' | 'documents',
    tables: readonly LedgerTable[],
    reason: string | null
  ) {
    let any = false;
    this.#keys.inOneGo(() => {
      for (const table of tables) {
        for (const rows of piecesOf(this.db, table, this.#keys)) {
          // Of the settings there may be none that counts.
          if (!rows.length) continue;
          any = true;
          this.#link(
            kind,
            rows.map((r) => [table, r, null, r.hash]),
            reason
          );
        }
        if (isBookTable(table)) this.#dropOthers(table);
      }
    });
    if (!any) this.#link(kind, [], reason);
  }

  /** What another program took out is accepted: its keys go too. */
  #dropOthers(table: BookTable) {
    const names = columnsOf(this.db, table).length
      ? this.db.prepare(`select name from main."${table}"`).pluck().all()
      : [];
    this.#keys.dropOthers(table, new Set(names.map(labelOf)));
  }

  #last() {
    return this.#inLinks().last.get() as LedgerLink | undefined;
  }

  #inLinks() {
    const { db, where } = this;
    return (this.#links ??= {
      last: db.prepare(`${linksIn(where)} order by name desc limit 1`),
      put: db.prepare(
        `insert into ${where}.${LEDGER_LINK} (${COLUMNS}) values (${COLUMNS.replace(
          /[^,]+/g,
          '?'
        )})`
      ),
    });
  }

  /** Read again only when something in the file was made or dropped. */
  #shape() {
    const version = this.db.pragma('main.schema_version', {
      simple: true,
    }) as number;
    if (this.#seen?.version !== version)
      this.#seen = { version, shape: shapeOf(this.db, this.#tables) };
    return this.#seen.shape;
  }

  /** The reports of all its tables. */
  #attach() {
    this.#detach();
    const { db } = this;
    this.#columns = {};
    const most = Math.max(...this.#tables.map((t) => columnsOf(db, t).length));
    this.#slots = [...Array(most).keys()].map((i) => `v${i}`);
    // A plain list: with a unique key, the rule for conflicts of the statement
    // that Pacioli runs would hold here too, and could make a posting fail.
    db.exec(
      `create temp table pacioli_reports (op text, tbl integer, ${this.#slots.join()})`
    );
    for (const table of this.#tables) this.#attachOne(table);
    this.#reports = {
      live: db
        .prepare(
          `select count(*) from temp.sqlite_master where type = 'trigger' and name in (${this.#tables
            .flatMap(triggersOf)
            .map((n) => `'${n}'`)
            .join()})`
        )
        .pluck(),
      read: db
        .prepare('select * from temp.pacioli_reports order by rowid')
        .raw(),
      clear: db.prepare('delete from temp.pacioli_reports'),
    };
  }

  /**
   * Those of one table, which was made or built again: dropping and making
   * all of them takes a tenth of a second, and an update does it often.
   */
  #attachOne(table: LedgerTable) {
    const { db } = this;
    const slots = this.#slots;
    for (const name of triggersOf(table))
      db.exec(`drop trigger if exists temp.${name}`);
    delete this.#columns[table];
    const columns = columnsOf(db, table);
    // One country's, that isn't in this file.
    if (!columns.length) return;
    // It has more columns than any had.
    if (columns.length > slots.length) {
      this.settle();
      return this.#attach();
    }
    this.#columns[table] = columns;
    const put = (op: '+' | '-', from: 'new' | 'old') =>
      `insert into pacioli_reports values ('${op}', ${RECORD_TABLES.indexOf(
        table
      )}, ${slots
        .map((_, j) => (columns[j] ? `${from}."${columns[j]}"` : 'null'))
        .join()});`;
    const [i, u, d] = triggersOf(table);
    const on = (name: string, what: string, body: string) =>
      db.exec(
        `create temp trigger ${name} after ${what} on main.${table} begin ${body} end`
      );
    on(i, 'insert', put('+', 'new'));
    on(d, 'delete', put('-', 'old'));
    on(
      u,
      `update of ${columns.map((c) => `"${c}"`).join()}`,
      put('-', 'old') + put('+', 'new')
    );
  }

  #detach() {
    for (const name of RECORD_TABLES.flatMap(triggersOf))
      this.db.exec(`drop trigger if exists temp.${name}`);
    this.db.exec('drop table if exists temp.pacioli_reports');
  }

  /**
   * Writes a link of what was reported since the last one. In the transaction
   * that wrote it, right before its end.
   */
  settle(reason: string | null = null): number {
    const { live, read } = this.#reports!;
    if (live.get() !== 3 * Object.keys(this.#columns).length)
      throw new LedgerReportsGoneError();
    const reports = read.all() as [string, number, ...unknown[]][];
    if (!reports.length) return 0;
    return this.#keys.inOneGo(() => this.#settles(reports, reason));
  }

  #settles(reports: [string, number, ...unknown[]][], reason: string | null) {
    // Each row as it was before the first change and after the last.
    const net = new Map<string, Change>();
    const labels = new Map<string, [BookTable, string]>();
    for (const [op, tbl, ...values] of reports) {
      const table = RECORD_TABLES[tbl];
      const columns = this.#columns[table]!;
      const now = rowRead(table, columns, values, this.#keys);
      if (!isOfRecord(now, table)) continue;
      if (isBookTable(table))
        labels.set(`${tbl} ${now.row}`, [
          table,
          labelOf(values[columns.indexOf('name')]),
        ]);
      const key = `${tbl} ${now.row}`;
      const was = net.get(key);
      if (op === '+')
        net.set(key, [table, now, was?.[2] ?? null, now.hash, was?.[4]]);
      else if (was) net.set(key, [table, was[1], was[2], null, was[4]]);
      else net.set(key, [table, now, now.hash, null, now.draft]);
    }
    const changes = [...net.values()].filter((c) => c[2] !== c[3]);
    if (changes.length)
      this.#link(this.#updating ? 'updating' : 'written', changes, reason);
    for (const [key, of] of labels)
      if (net.get(key)![3] === null) this.#keys.drop(...of);
    this.#reports!.clear.run();
    return changes.length;
  }

  #link(kind: LinkKind, changes: Change[], reason: string | null) {
    const groups = new Map<string, LinkGroup>();
    for (const [table, read, before, after, was] of changes) {
      const { schemaName, name, date } = read;
      const draft = (after && read.draft ? 1 : 0) + (was ? 2 : 0);
      const key = JSON.stringify([table, schemaName, name, date, draft]);
      const place = [table, schemaName, name, date] as const;
      const group: LinkGroup =
        groups.get(key) ?? (draft ? [...place, [], draft] : [...place, []]);
      group[4].push(
        after && read.held
          ? [read.row, before, after, read.held]
          : [read.row, before, after]
      );
      groups.set(key, group);
    }
    const last = this.#last();
    const { triggers, shape } = this.#shape();
    const link: Omit<LedgerLink, 'hash'> = {
      name: (last?.name ?? 0) + 1,
      kind,
      rows: JSON.stringify([...groups.values()]),
      count: changes.length,
      at: new Date().toISOString(),
      appVersion: RUNNING,
      shape,
      reason: triggers.length ? JSON.stringify({ triggers, reason }) : reason,
      prevHash: last?.hash ?? '',
    };
    this.#inLinks().put.run(
      link.name,
      link.kind,
      link.rows,
      link.count,
      link.at,
      link.appVersion,
      link.shape,
      link.reason,
      link.prevHash,
      linkHash(link)
    );
  }

  /**
   * Before an update: what is unsettled, and that one begins. Each link until
   * its end is of this kind too. If it is cut off, the next opening finds one
   * of them last, and the check says so.
   */
  updateBegins(reason: string) {
    if (this.#updating) return;
    this.settle();
    this.#link('updating', [], reason);
    this.#updating = true;
  }

  /** After it, whether or not a row was changed. */
  updateEnds(reason: string) {
    if (!this.#updating) return;
    this.settle(reason);
    this.#link('update', [], reason);
    this.#updating = false;
  }

  /** An update made tables: what is written into them is reported too. */
  tablesMade(names: string[]) {
    const own = this.#tables.filter((t) => names.includes(t));
    if (own.length) this.settle();
    for (const table of own) this.#attachOne(table);
  }

  /**
   * Runs `alter`, which changes how one of the tables is made. SQLite reports
   * nothing of it, so each row is read before and after.
   */
  async whileAltered(
    table: LedgerTable,
    reason: string,
    alter: () => Promise<void>
  ) {
    this.settle(reason);
    const before = new Map<string, RowRead>();
    for (const rows of piecesOf(this.db, table, this.#keys))
      for (const r of rows) before.set(r.row, r);
    for (const name of triggersOf(table))
      this.db.exec(`drop trigger if exists temp.${name}`);
    try {
      await alter();
    } finally {
      this.#attachOne(table);
    }
    const changes: Change[] = [];
    for (const rows of piecesOf(this.db, table, this.#keys))
      for (const r of rows) {
        const was = before.get(r.row);
        before.delete(r.row);
        if (was?.hash !== r.hash)
          changes.push([table, r, was?.hash ?? null, r.hash, was?.draft]);
      }
    for (const r of before.values())
      changes.push([table, r, r.hash, null, r.draft]);
    if (before.size && isBookTable(table))
      this.#keys.inOneGo(() => this.#dropOthers(table));
    for (let i = 0; i < changes.length; i += PER_LINK)
      this.#link(
        this.#updating ? 'updating' : 'update',
        changes.slice(i, i + PER_LINK),
        reason
      );
  }
}

type Change = [
  table: LedgerTable,
  read: RowRead,
  before: string | null,
  after: string | null,
  /** Whether it was a draft before. */
  was?: 1
];
