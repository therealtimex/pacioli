/**
 * Issue 361: the last link of the record (`ledgerRecord.ts`), as a note beside
 * the company file is compared with it (agent-tools/ledgerEnd.ts). It reads
 * only.
 */
import BetterSQLite3, { Database } from 'better-sqlite3';
import {
  actInSettings,
  hasLinks,
  LedgerLink,
  LEDGER_LINK,
  linkHash,
  linksIn,
  reasonOf,
} from './ledgerRecord';

export interface LinkAt {
  link: number;
  /** Of what stands there, not the hash that is written beside it. */
  hash: string;
  at: string;
}
export type Asked = Pick<LinkAt, 'link' | 'hash'>;
export interface LedgerEnd {
  /** Null: the file has no link. */
  last: LinkAt | null;
  /** The settings have an act of the owner, and the record has none. */
  isGone: boolean;
  /** The links that were asked for: null where there is no such number. */
  there: Map<number, string | null>;
  /**
   * The end that the owner accepted with the last act, as the note had it.
   * Looked for only where a link that was asked for isn't there: it goes
   * through the record.
   */
  accepted: { link: number; hash: string } | null;
}

const linkAt = (l: LedgerLink): LinkAt => ({
  link: l.name,
  hash: linkHash(l),
  at: String(l.at),
});

/** The company's own id, made with it. Null: a file without one yet. */
function companyIn(db: Database): string | null {
  const id = db
    .prepare(
      "select value from main.SingleValue where parent = 'SystemSettings' and fieldname = 'instanceId'"
    )
    .pluck()
    .get();
  return typeof id === 'string' && id ? id : null;
}

/** The number of the last link: read after each act, so nothing else is. */
export function lastLinkOf(db: Database): number | null {
  if (!hasLinks(db, 'main')) return null;
  return db
    .prepare(`select max(name) from main.${LEDGER_LINK}`)
    .pluck()
    .get() as number | null;
}

function acceptedIn(db: Database): LedgerEnd['accepted'] {
  const reason = db
    .prepare(
      `select reason from main.${LEDGER_LINK} where kind in ('accepted', 'start') and reason is not null order by name desc limit 1`
    )
    .pluck()
    .get();
  try {
    const told = JSON.parse(reasonOf(String(reason)).reason ?? '') as {
      end?: LedgerEnd['accepted'];
    } | null;
    const end = told?.end;
    return typeof end?.link === 'number' && typeof end.hash === 'string'
      ? { link: end.link, hash: end.hash }
      : null;
  } catch {
    return null;
  }
}

export function readLedgerEnd(db: Database, asked: Asked[]): LedgerEnd {
  const there: LedgerEnd['there'] = new Map(asked.map((a) => [a.link, null]));
  const isOn = !!actInSettings(db);
  if (!hasLinks(db, 'main'))
    return { last: null, isGone: isOn, there, accepted: null };
  const last = db
    .prepare(`${linksIn('main')} order by name desc limit 1`)
    .get() as LedgerLink | undefined;
  const one = db.prepare(`${linksIn('main')} where name = ?`);
  for (const n of there.keys()) {
    const l = one.get(n) as LedgerLink | undefined;
    if (l) there.set(n, linkHash(l));
  }
  const anyAct = db
    .prepare(
      `select 1 from main.${LEDGER_LINK} where kind in ('start', 'accepted', 'off') limit 1`
    )
    .get();
  return {
    last: last ? linkAt(last) : null,
    isGone: isOn && !anyAct,
    there,
    accepted: asked.some((a) => there.get(a.link) !== a.hash)
      ? acceptedIn(db)
      : null,
  };
}

/**
 * Before Pacioli opens the file, which may write links at once. Null: it isn't
 * a company file, or not one yet. `asked`: which links, of this company.
 */
export function readEndOfFile(
  file: string,
  asked: (company: string | null) => Asked[]
): LedgerEnd | null {
  const db = new BetterSQLite3(file, { fileMustExist: true, timeout: 5000 });
  try {
    db.pragma('query_only = ON');
    const isCompany = db
      .prepare(
        "select 1 from sqlite_master where type = 'table' and name = 'SingleValue'"
      )
      .get();
    return isCompany ? readLedgerEnd(db, asked(companyIn(db))) : null;
  } catch (error) {
    // Opening it says so.
    if ((error as { code?: string }).code === 'SQLITE_NOTADB') return null;
    throw error;
  } finally {
    db.close();
  }
}
