/**
 * Issue 361: the end of the ledger record, noted beside the company file.
 *
 * The record in the file holds each entry to the one before it. What it can't
 * show by itself: that its last entries were taken out together with their
 * links, that all of it was written anew, or that an older company file was
 * put in this one's place. So Pacioli notes the last link's number, hash and
 * time beside the file (`EndMemory`; server/ledgerEndMemory.ts). No name, no
 * amount. A company whose record was never turned on has no note.
 *
 * - After each act that wrote a link, once it is saved. A note behind the file
 *   is right: a stop can come between the two.
 * - **Judged before it is written.** The noted link has to be there with its
 *   hash. Pacioli's next posting takes a lost number again: written first, the
 *   note would hide what was taken out. For the same reason a file is judged
 *   before it is opened, since opening it may write links.
 * - What is found is kept in the note as it was first seen, until the owner
 *   accepts it. Judged anew, one kind would turn into another.
 */
import { LedgerEnd, readEndOfFile } from 'backend/database/ledgerEnd';
import type { Fyo } from 'fyo';
import type { EndFinding } from './viewTypes';

interface Noted {
  link: number;
  hash: string;
  at: string;
}
interface Kept extends EndFinding {
  /** The link that was noted, and isn't there. */
  link?: number;
  hash?: string;
}
export interface EndNote {
  /** Counts the notes: of two, the later one holds. */
  n: number;
  /** Since when the end of the record is known. */
  since: string;
  /** Null: the file had no link when the owner accepted it. */
  last: Noted | null;
  found: Kept[];
}

/** Texts, by company file. */
export interface EndMemory {
  /** Those that are there. Undefined: nowhere to keep them. */
  read(file: string): string[] | undefined;
  /** `safely`: on the disk before it returns, too. */
  write(file: string, text: string, safely: boolean): void;
}
let memory: EndMemory | null = null;
export function setEndMemory(m: EndMemory | null): void {
  memory = m;
}

/** So many are kept: the first, and the latest. */
const MOST = 20;

const isText = (v: unknown): v is string => typeof v === 'string';
const isLink = (v: { link?: unknown; hash?: unknown }) =>
  Number.isSafeInteger(v.link) && isText(v.hash);
const KINDS = ['lastMissing', 'otherWay', 'beforeRecord', 'noteUnreadable'];
function isFinding(v: unknown): v is Kept {
  const f = (v ?? {}) as Partial<Record<keyof Kept, unknown>>;
  return (
    KINDS.includes(f.kind as string) &&
    [f.from, f.until].every((x) => x === null || isText(x)) &&
    isText(f.seen) &&
    (f.back === undefined || isText(f.back)) &&
    (f.kind === 'noteUnreadable' || isLink(f))
  );
}
function noteIn(text: string): EndNote | null {
  try {
    const n = JSON.parse(text) as Partial<Record<keyof EndNote, unknown>>;
    const last = n.last as Noted | null;
    return Number.isSafeInteger(n.n) &&
      isText(n.since) &&
      (last === null || (isLink(last) && isText(last.at))) &&
      Array.isArray(n.found) &&
      n.found.every(isFinding)
      ? (n as EndNote)
      : null;
  } catch {
    return null;
  }
}

/** The latest that can be read; `unreadable` when there are only others. */
export function noteOf(texts: string[]): EndNote | 'unreadable' | null {
  const notes = texts.map(noteIn).filter((n): n is EndNote => !!n);
  if (!notes.length) return texts.length ? 'unreadable' : null;
  return notes.reduce((a, b) => (b.n > a.n ? b : a));
}

/** The links that judging a note asks the file for. */
export const linksOf = (note: EndNote | 'unreadable' | null): number[] =>
  note && note !== 'unreadable'
    ? [note.last, ...note.found].flatMap((x) => (x?.link ? [x.link] : []))
    : [];

/** The note as it has to be now; null: none. */
export function judge(
  note: EndNote | 'unreadable' | null,
  end: LedgerEnd,
  now: string
): EndNote | null {
  if (!note)
    return end.last ? { n: 1, since: now, last: end.last, found: [] } : null;
  if (note === 'unreadable')
    return {
      ...{ n: 1, since: now, last: end.last },
      found: [{ kind: 'noteUnreadable', from: null, until: null, seen: now }],
    };
  const isThere = (l: { link?: number; hash?: string }) =>
    !!l.link && end.there.get(l.link) === l.hash;
  // The newer file was put back: what it lacks now is what was entered in the
  // older one meanwhile.
  const found = note.found.map((f) =>
    !f.back && f.link && isThere(f) ? { ...f, back: now } : f
  );
  const cameBack = found.some((f, i) => f !== note.found[i]);
  const { last } = note;
  const next = { ...note, last: end.last, found };
  if (!last || isThere(last) || cameBack) return next;
  // The record says so itself, and the owner has to start it again.
  if (end.isGone) return note;
  if (end.accepted?.link === last.link && end.accepted.hash === last.hash)
    return { ...next, since: now, found: [] };
  const finding: Kept = {
    kind: !end.last
      ? 'beforeRecord'
      : end.there.get(last.link)
      ? 'otherWay'
      : 'lastMissing',
    from: end.last?.at ?? null,
    until: last.at,
    seen: now,
    link: last.link,
    hash: last.hash,
  };
  const before = found.slice(0, 1).concat(found.slice(1).slice(2 - MOST));
  return { ...next, found: [...before, finding] };
}

/* ---- of an open company ---- */

interface State {
  file: string;
  note: EndNote | null;
  /** The last link's number when it was judged last. */
  at: number | null;
}
const states = new WeakMap<Fyo, State>();
/** Whose notes couldn't be written or read: said once. */
const said = new WeakSet<State>();
function sayOnce(state: State, what: string, error: unknown): void {
  if (said.has(state)) return;
  said.add(state);
  // eslint-disable-next-line no-console
  console.error(
    `[pacioli] the end of the ledger record could not be ${what} beside ${state.file}, so entries that another program takes out from now on may go unnoticed:`,
    error
  );
}

function write(state: State, note: EndNote, safely: boolean): void {
  state.note = note;
  try {
    memory!.write(state.file, JSON.stringify(note), safely);
    said.delete(state);
  } catch (error) {
    // The act is saved all the same, and this company keeps the note in
    // memory: it is written with the next one.
    sayOnce(state, 'noted', error);
  }
}

/** The one on the disk, or the one in memory if that is later. */
function latest(state: State): EndNote | 'unreadable' | null {
  let texts: string[] = [];
  try {
    texts = memory!.read(state.file) ?? [];
  } catch (error) {
    if (!state.note) throw error;
  }
  const kept = noteOf(texts);
  if (!state.note) return kept;
  return kept && kept !== 'unreadable' && kept.n > state.note.n
    ? kept
    : state.note;
}

function settle(
  state: State,
  before: EndNote | 'unreadable' | null,
  end: LedgerEnd,
  safely: boolean
): void {
  state.at = end.last?.link ?? null;
  const note = judge(before, end, new Date().toISOString());
  if (!note) return;
  const was = before && before !== 'unreadable' ? before : null;
  const isNew = JSON.stringify(note) !== JSON.stringify(was);
  const isFound =
    JSON.stringify(note.found) !== JSON.stringify(was?.found ?? []);
  state.note = note;
  if (isNew || safely)
    write(state, { ...note, n: note.n + 1 }, safely || isFound);
}

/**
 * Before the file is opened, which may write links. Never stops the opening:
 * what can't be read says so when the file is opened.
 */
export function judgeBeforeOpening(fyo: Fyo, file: string): void {
  if (!memory || file === ':memory:') return;
  const state: State = { file, note: null, at: null };
  try {
    const note = latest(state);
    const end = readEndOfFile(file, linksOf(note));
    if (!end) return;
    states.set(fyo, state);
    settle(state, note, end, false);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] the end of the ledger record of ${file} was not compared:`,
      error
    );
  }
}

/** One that was just made: a note found there was moved aside before. */
export function beginEnd(fyo: Fyo): void {
  const file = fyo.db.dbPath;
  if (memory && file && file !== ':memory:' && !states.has(fyo))
    states.set(fyo, { file, note: null, at: null });
}

/**
 * In the company's write queue, after its act: notes the last link, once the
 * one before was found there. `now`: also when no link was written since.
 * `safely`: it is on the disk when this returns.
 */
export async function noteEnd(
  fyo: Fyo,
  how: { now?: boolean; safely?: boolean } = {}
): Promise<void> {
  const state = states.get(fyo);
  if (!memory || !state || !fyo.db.isConnected) return;
  if (!how.now && !how.safely && (await fyo.db.lastLedgerLink()) === state.at)
    return;
  let note: ReturnType<typeof latest>;
  try {
    note = latest(state);
  } catch (error) {
    return sayOnce(state, 'read', error);
  }
  const end = await fyo.db.ledgerEnd(linksOf(note));
  if (end) settle(state, note, end, !!how.safely);
}

/** What is open of it, and since when it is known; null: nowhere noted. */
export function endOf(
  fyo: Fyo
): { since: string; findings: EndFinding[]; last: Noted | null } | null {
  const note = states.get(fyo)?.note;
  if (!note) return null;
  return {
    since: note.since,
    last: note.last,
    findings: note.found.map(({ link: _, hash: _h, ...f }) => f),
  };
}

/** The owner accepted this file as it is: nothing is open, noted anew. */
export async function acceptEnd(fyo: Fyo): Promise<void> {
  const state = states.get(fyo);
  if (!memory || !state) return;
  const end = await fyo.db.ledgerEnd([]);
  if (!end || (!end.last && !state.note)) return;
  let n = state.note?.n ?? 0;
  try {
    const kept = latest(state);
    if (kept && kept !== 'unreadable') n = kept.n;
  } catch {
    // What can't be read is written over, or the log says that it can't be.
  }
  state.at = end.last?.link ?? null;
  const since = new Date().toISOString();
  write(state, { n: n + 1, since, last: end.last, found: [] }, true);
}
