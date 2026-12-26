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
export interface LedgerEnd {
  /** Null: the file has no link. */
  last: LinkAt | null;
  /** The settings have an act of the owner, and the record has none. */
  isGone: boolean;
  /** The links that were asked for: null where there is no such number. */
  there: Map<number, string | null>;
  /** The end that the owner accepted with the last act, as the note had it. */
  accepted: { link: number; hash: string } | null;
}

const linkAt = (l: LedgerLink): LinkAt => ({
  link: l.name,
  hash: linkHash(l),
  at: String(l.at),
});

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

export function readLedgerEnd(db: Database, asked: number[]): LedgerEnd {
  const there: LedgerEnd['there'] = new Map(asked.map((n) => [n, null]));
  const isOn = !!actInSettings(db);
  if (!hasLinks(db, 'main'))
    return { last: null, isGone: isOn, there, accepted: null };
  const last = db
    .prepare(`${linksIn('main')} order by name desc limit 1`)
    .get() as LedgerLink | undefined;
  const one = db.prepare(`${linksIn('main')} where name = ?`);
  for (const n of asked) {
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
    accepted: acceptedIn(db),
  };
}

/**
 * Before Pacioli opens the file, which may write links at once. Null: it isn't
 * a company file, or not one yet.
 */
export function readEndOfFile(file: string, asked: number[]): LedgerEnd | null {
  const db = new BetterSQLite3(file, { fileMustExist: true, timeout: 5000 });
  try {
    db.pragma('query_only = ON');
    const isCompany = db
      .prepare(
        "select 1 from sqlite_master where type = 'table' and name = 'SingleValue'"
      )
      .get();
    return isCompany ? readLedgerEnd(db, asked) : null;
  } catch (error) {
    // Opening it says so.
    if ((error as { code?: string }).code === 'SQLITE_NOTADB') return null;
    throw error;
  } finally {
    db.close();
  }
}
