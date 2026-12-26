/**
 * Issue 361: a record of every ledger and stock row that Pacioli wrote, so
 * that one that another program changed in the company file can be named.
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
import { createHash } from 'crypto';
import { RUNNING } from './neededVersion';

export const LEDGER_LINK = 'LedgerLink';
export const LEDGER_TABLES = [
  'AccountingLedgerEntry',
  'StockLedgerEntry',
] as const;
export type LedgerTable = typeof LEDGER_TABLES[number];
export const isLedgerTable = (name: string): name is LedgerTable =>
  (LEDGER_TABLES as readonly string[]).includes(name);

/** `main`: the company file. `temp`: this connection's own, for the tests. */
export type Where = 'main' | 'temp';
/**
 * `updating` is followed by `update`, unless the update was cut off.
 * `accepted` and `off` are the owner's acts, each followed by `start` when the
 * record goes on; what was found before that is told, and not open any more.
 * `checked` keeps what a check found, or that it found nothing.
 */
export type LinkKind =
  | 'start'
  | 'written'
  | 'updating'
  | 'update'
  | 'accepted'
  | 'off'
  | 'checked';
/** What the owner does with the record (LedgerRecord.act). */
export type OwnerAct = 'start' | 'again' | 'off';
const ACTS: readonly LinkKind[] = ['start', 'accepted', 'off'];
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
  after: string | null
];
/** The rows of one document, as a link has them. */
export type LinkGroup = [
  table: LedgerTable,
  schemaName: string | null,
  name: string | null,
  date: string,
  rows: RowChange[]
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
  kind: 'start' | 'accepted' | 'off';
}
export interface LedgerHistory {
  /** By the links alone: `none` also where another program took them out. */
  state: 'on' | 'off' | 'none';
  /** The owner's acts, and what checks found since the last; oldest first. */
  acts: LedgerAct[];
  checks: LedgerTold[];
}

const COLUMNS =
  'name, kind, "rows", "count", at, appVersion, shape, reason, prevHash, hash';
export const linksIn = (where: Where) =>
  `select ${COLUMNS} from ${where}.${LEDGER_LINK}`;
/** The reason of a link that closes an update that was cut off. */
export const INTERRUPTED = 'interrupted';
const PER_LINK = 1000;
/** Written by whoever wrote the row last: it says nothing of the figures. */
const NOT_HASHED = new Set(['modified', 'createdBy', 'modifiedBy']);

export const shaOf = (text: string) =>
  createHash('sha256').update(text).digest('base64');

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
    .filter((c) => !NOT_HASHED.has(c));

/**
 * Of the values as they are stored, each with its column. Null is left out,
 * so a new column that is empty changes no hash.
 */
export function rowHash(columns: string[], values: unknown[]): string {
  const held = columns.flatMap((c, i) =>
    values[i] === null || values[i] === undefined ? [] : [c, values[i]]
  );
  return shaOf(JSON.stringify(held)).slice(0, 22);
}

/**
 * A row by its `name`, in words. Another program can store what Pacioli never
 * does: nothing, or bytes, also beside the text with the same letters.
 */
export const labelOf = (name: unknown): string =>
  name === null || name === undefined
    ? '(none)'
    : Buffer.isBuffer(name)
    ? `x'${name.toString('hex')}'`
    : // The same letters as text.
      String(name).replace(/^(?=\\|x'|\(none\))/, '\\');
/** The `name` in the file that `labelOf` said so. */
export const nameOf = (label: string): string | Buffer | null =>
  label === '(none)'
    ? null
    : /^x'[0-9a-f]*'$/.test(label)
    ? Buffer.from(label.slice(2, -1), 'hex')
    : label.replace(/^\\/, '');

export interface RowRead {
  row: string;
  hash: string;
  schemaName: string | null;
  name: string | null;
  date: string;
}
export function rowRead(columns: string[], values: unknown[]): RowRead {
  const of = (column: string) => values[columns.indexOf(column)];
  const text = (v: unknown) =>
    v === null || v === undefined ? null : String(v);
  return {
    row: labelOf(of('name')),
    hash: rowHash(columns, values),
    schemaName: text(of('referenceType')),
    name: text(of('referenceName')),
    date: (text(of('date')) ?? '').slice(0, 10),
  };
}

/** The rows of a table, a piece at a time. */
export function* piecesOf(
  db: Database,
  table: LedgerTable
): Generator<RowRead[]> {
  const columns = columnsOf(db, table);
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
    yield rows.map((r) => rowRead(columns, r.slice(1)));
}

/**
 * What the file does to these rows by itself, as Pacioli never makes it:
 * triggers, which run on Pacioli's own connection too; and a hash of how the
 * two tables are made.
 */
export function shapeOf(db: Database) {
  const all = db
    .prepare(
      `select type, name, sql from main.sqlite_master where type = 'trigger' or name in (${LEDGER_TABLES.map(
        (t) => `'${t}'`
      ).join()}) order by type, name`
    )
    .all() as { type: string; name: string; sql: string }[];
  const triggers = all.filter((x) => x.type === 'trigger');
  const tables = all.filter((x) => x.type !== 'trigger');
  return {
    triggers: triggers.map((x) => x.name),
    /** What they do. */
    made: shaOf(JSON.stringify(triggers)),
    shape: shaOf(JSON.stringify(tables)).slice(0, 22),
    noTable: LEDGER_TABLES.filter(
      (t) =>
        !tables.some((x) => x.name === t && x.type === 'table') ||
        !canBeRead(db, t)
    ),
  };
}

/** Not if another program made it again without row numbers, or a column. */
function canBeRead(db: Database, table: LedgerTable): boolean {
  try {
    db.prepare(
      `select rowid, name, date, referenceType, referenceName from main.${table}`
    );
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
        isLedgerTable(g[0]) &&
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

const TRIGGERS = LEDGER_TABLES.flatMap((_, i) => [
  `pacioli_l${i}i`,
  `pacioli_l${i}u`,
  `pacioli_l${i}d`,
]);
const LISTED = TRIGGERS.map((n) => `'${n}'`).join();

export class LedgerRecord {
  #columns = {} as Record<LedgerTable, string[]>;
  #updating = false;
  #seen: { version: number; shape: ReturnType<typeof shapeOf> } | null = null;
  #links: Record<'last' | 'put', Statement> | null = null;
  #reports: Record<'live' | 'read' | 'clear', Statement> | null = null;

  private constructor(readonly db: Database, readonly where: Where) {
    LedgerRecord.reportsInMemory(db);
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
    if (!hasLinks(db, 'main') || shapeOf(db).noTable.length) return null;
    const record = new LedgerRecord(db, 'main');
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
      // Another program changed its columns: nothing can be written in it.
      if (!hasLinks(db, 'main'))
        db.exec(`drop table if exists main.${LEDGER_LINK}`);
      if (act === 'start') return LedgerRecord.start(db, 'main', reason);
      db.exec(tableIn('main'));
      const own = record ?? new LedgerRecord(db, 'main');
      own.#link(act === 'off' ? 'off' : 'accepted', [], reason);
      if (record) record.#detach();
      return act === 'off' ? null : LedgerRecord.start(db, 'main');
    })();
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

  /** Its history, without comparing anything. */
  /** Whether there is any link: read at each look, a record can be taken out. */
  static any(db: Database): boolean {
    return (
      hasLinks(db, 'main') &&
      !!db.prepare(`select 1 from main.${LEDGER_LINK} limit 1`).get()
    );
  }

  static history(db: Database): LedgerHistory {
    const out: LedgerHistory = { state: 'none', acts: [], checks: [] };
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
      // A large ledger's start is many links.
      else if (kind !== 'start' || before !== 'start') {
        out.checks = [];
        out.acts.push({ kind: kind as LedgerAct['kind'], ...told });
        out.state = kind === 'off' ? 'off' : 'on';
      }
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
  static start(db: Database, where: Where, reason: string | null = null) {
    const record = new LedgerRecord(db, where);
    db.transaction(() => {
      db.exec(tableIn(where));
      const last = record.#last()?.kind;
      if (last && last !== 'off' && last !== 'accepted')
        throw new Error('The ledger record is on already.');
      let any = false;
      for (const table of LEDGER_TABLES)
        for (const rows of piecesOf(db, table)) {
          any = true;
          record.#link(
            'start',
            rows.map((r) => [table, r, null, r.hash]),
            reason
          );
        }
      if (!any) record.#link('start', [], reason);
    })();
    record.#attach();
    return record;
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
      this.#seen = { version, shape: shapeOf(this.db) };
    return this.#seen.shape;
  }

  /** The reports. Again after a table was built again: that drops them. */
  #attach() {
    this.#detach();
    const { db } = this;
    for (const t of LEDGER_TABLES) this.#columns[t] = columnsOf(db, t);
    const most = Math.max(...LEDGER_TABLES.map((t) => this.#columns[t].length));
    const slots = [...Array(most).keys()].map((i) => `v${i}`);
    // A plain list: with a unique key, the rule for conflicts of the statement
    // that Pacioli runs would hold here too, and could make a posting fail.
    db.exec(
      `create temp table pacioli_reports (op text, tbl integer, ${slots.join()})`
    );
    LEDGER_TABLES.forEach((table, i) => {
      const columns = this.#columns[table];
      const put = (op: '+' | '-', from: 'new' | 'old') =>
        `insert into pacioli_reports values ('${op}', ${i}, ${slots
          .map((_, j) => (columns[j] ? `${from}."${columns[j]}"` : 'null'))
          .join()});`;
      const on = (end: string, what: string, body: string) =>
        db.exec(
          `create temp trigger pacioli_l${i}${end} after ${what} on main.${table} begin ${body} end`
        );
      on('i', 'insert', put('+', 'new'));
      on('d', 'delete', put('-', 'old'));
      on(
        'u',
        `update of ${columns.map((c) => `"${c}"`).join()}`,
        put('-', 'old') + put('+', 'new')
      );
    });
    this.#reports = {
      live: db
        .prepare(
          `select count(*) from temp.sqlite_master where type = 'trigger' and name in (${LISTED})`
        )
        .pluck(),
      read: db
        .prepare('select * from temp.pacioli_reports order by rowid')
        .raw(),
      clear: db.prepare('delete from temp.pacioli_reports'),
    };
  }

  #detach() {
    for (const name of TRIGGERS)
      this.db.exec(`drop trigger if exists temp.${name}`);
    this.db.exec('drop table if exists temp.pacioli_reports');
  }

  /**
   * Writes a link of what was reported since the last one. In the transaction
   * that wrote it, right before its end.
   */
  settle(reason: string | null = null): number {
    const { live, read, clear } = this.#reports!;
    if (live.get() !== TRIGGERS.length) throw new LedgerReportsGoneError();
    const reports = read.all() as [string, number, ...unknown[]][];
    if (!reports.length) return 0;

    // Each row as it was before the first change and after the last.
    const net = new Map<string, Change>();
    for (const [op, tbl, ...values] of reports) {
      const table = LEDGER_TABLES[tbl];
      const now = rowRead(this.#columns[table], values);
      const key = `${tbl} ${now.row}`;
      const was = net.get(key);
      if (op === '+') net.set(key, [table, now, was?.[2] ?? null, now.hash]);
      else if (was) net.set(key, [table, was[1], was[2], null]);
      else net.set(key, [table, now, now.hash, null]);
    }
    const changes = [...net.values()].filter((c) => c[2] !== c[3]);
    if (changes.length)
      this.#link(this.#updating ? 'updating' : 'written', changes, reason);
    clear.run();
    return changes.length;
  }

  #link(kind: LinkKind, changes: Change[], reason: string | null) {
    const groups = new Map<string, LinkGroup>();
    for (const [table, read, before, after] of changes) {
      const { schemaName, name, date } = read;
      const key = JSON.stringify([table, schemaName, name, date]);
      const group = groups.get(key) ?? [table, schemaName, name, date, []];
      group[4].push([read.row, before, after]);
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
    for (const rows of piecesOf(this.db, table))
      for (const r of rows) before.set(r.row, r);
    this.#detach();
    try {
      await alter();
    } finally {
      this.#attach();
    }
    const changes: Change[] = [];
    for (const rows of piecesOf(this.db, table))
      for (const r of rows) {
        const was = before.get(r.row)?.hash ?? null;
        before.delete(r.row);
        if (was !== r.hash) changes.push([table, r, was, r.hash]);
      }
    for (const r of before.values()) changes.push([table, r, r.hash, null]);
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
  after: string | null
];
