/**
 * Issue 361: the end of the ledger record, noted beside the company file.
 *
 * The record in the file holds each entry to the one before it. What it can't
 * show by itself: that its last entries were taken out together with their
 * links, that all of it was written anew, or that an older company file was
 * put in this one's place. So Pacioli notes the last link's number, hash and
 * time beside the file (`EndMemory`; server/ledgerEndMemory.ts). No name of
 * anybody, no amount. A company whose record was never turned on has no note.
 *
 * - After each act that wrote a link, once it is saved. A note behind the file
 *   is right: a stop can come between the two.
 * - **Judged before it is written.** The noted link has to be there with its
 *   hash. Pacioli's next posting takes a lost number again: written first, the
 *   note would hide what was taken out. For the same reason a file is judged
 *   before it is opened, since opening it may write links.
 * - What is found is kept in the note as it was first seen, until the owner
 *   accepts it. Judged anew, one kind would turn into another.
 * - One folder can have several company files. So a note says which one it is
 *   of: the company's own id, or else the file's name, since another company's
 *   file put in this one's place has another id. The others' go along.
 */
import { Asked, LedgerEnd, readEndOfFile } from 'backend/database/ledgerEnd';
import type { Fyo } from 'fyo';
import { atTheEnd } from 'models/dbTransaction';
import path from 'path';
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
/** Which company file a note is of. */
interface Whose {
  company: string | null;
  /** The file's name, without its folder. */
  file: string;
}
type NoteOf = EndNote & Whose;

/** Texts, by company file. */
export interface EndMemory {
  /** Those that are there; empty for one that can't be read. */
  read(file: string): string[];
  /** `safely`: on the disk before it returns, too. */
  write(file: string, text: string, safely: boolean): void;
}
let memory: EndMemory | null = null;
export function setEndMemory(m: EndMemory | null): void {
  memory = m;
}

/** So many are kept: of the findings the first, and the latest. */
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
function isNote(v: unknown): v is NoteOf {
  const n = (v ?? {}) as Partial<Record<keyof NoteOf, unknown>>;
  const last = n.last as Noted | null;
  return (
    Number.isSafeInteger(n.n) &&
    isText(n.since) &&
    isText(n.file) &&
    (n.company === null || isText(n.company)) &&
    (last === null || (isLink(last) && isText(last.at))) &&
    Array.isArray(n.found) &&
    n.found.every(isFinding)
  );
}
/** The one it was written for, then the others'. None: it can't be read. */
function notesIn(text: string): NoteOf[] {
  try {
    const { others, ...note } = JSON.parse(text) as { others?: unknown };
    if (!isNote(note)) return [];
    return [note, ...(Array.isArray(others) ? others.filter(isNote) : [])];
  } catch {
    return [];
  }
}
const textOf = ([note, ...others]: NoteOf[]) =>
  JSON.stringify(others.length ? { ...note, others } : note);

type Judged = EndNote | 'unreadable' | null;
/**
 * This file's latest note, and the latest of each other one. `unreadable`: no
 * text says anything.
 */
export function noteOf(
  texts: string[],
  { company, file }: Whose
): { note: Judged; others: NoteOf[] } {
  const latestOf = new Map<string, NoteOf>();
  for (const note of texts.flatMap(notesIn)) {
    const key = JSON.stringify([note.company, note.file]);
    const other = latestOf.get(key);
    if (!other || note.n > other.n) latestOf.set(key, note);
  }
  const all = [...latestOf.values()];
  if (!all.length)
    return { note: texts.length ? 'unreadable' : null, others: [] };
  const byId = all.filter((n) => company && n.company === company);
  const mine = byId.length ? byId : all.filter((n) => n.file === file);
  const [first, ...rest] = mine;
  return {
    note: first ? rest.reduce((a, b) => (b.n > a.n ? b : a), first) : null,
    others: all.filter((n) => !mine.includes(n)).slice(0, MOST),
  };
}

/** Without those of a file that isn't there any more; null: no other. */
export function othersIn(text: string, file: string): string | null {
  const { others } = noteOf([text], { company: null, file });
  return others.length ? textOf(others) : null;
}

/** The links that judging a note asks the file for. */
const linksOf = (note: Judged): Asked[] =>
  note && note !== 'unreadable'
    ? [note.last, ...note.found].flatMap((x) =>
        x?.link && x.hash ? [{ link: x.link, hash: x.hash }] : []
      )
    : [];

/** The note as it has to be now; null: none. */
export function judge(
  note: Judged,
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
  // older one meanwhile, and that is said with it. So what was found after it,
  // in the files that were here in between, is no finding of its own any more.
  const at = note.found.findIndex((f) => !f.back && isThere(f));
  const cameBack = at >= 0;
  const found = cameBack
    ? [...note.found.slice(0, at), { ...note.found[at], back: now }]
    : note.found;
  const { last } = note;
  const next = { ...note, last: end.last, found };
  if (!last || isThere(last) || cameBack) return next;
  // The record says so itself, and the owner has to start it again.
  if (end.isGone) return note;
  if (end.accepted?.link === last.link && end.accepted.hash === last.hash)
    return { ...next, since: now, found: [] };
  // With fewer links, but later ones: it was worked in elsewhere.
  const kind = !end.last
    ? 'beforeRecord'
    : end.there.get(last.link) || end.last.at > last.at
    ? 'otherWay'
    : 'lastMissing';
  const finding: Kept = {
    kind,
    // Only there it is the last entry that both have.
    from: kind === 'lastMissing' ? end.last!.at : null,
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
  company: string | null;
  note: EndNote | null;
  /** The last link's number when it was judged last. */
  at: number | null;
  /** The owner accepts it in the transaction that is open. */
  accepting?: boolean;
}
const states = new WeakMap<Fyo, State>();
/** Whose notes couldn't be written: said once. */
const said = new WeakSet<State>();

function write(state: State, note: EndNote, safely: boolean): void {
  state.note = note;
  try {
    const { company } = state;
    const whose = { company, file: path.basename(state.file) };
    const { others } = noteOf(memory!.read(state.file), whose);
    const text = textOf([{ ...note, ...whose }, ...others]);
    memory!.write(state.file, text, safely);
    said.delete(state);
  } catch (error) {
    // The act is saved all the same, and this company keeps the note in
    // memory: it is written with the next one.
    if (said.has(state)) return;
    said.add(state);
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] the end of the ledger record could not be noted beside ${state.file}, so entries that another program takes out from now on may go unnoticed:`,
      error
    );
  }
}

/** The one on the disk, or the one in memory if that is later. */
function latest(state: State): Judged {
  const { company, file } = state;
  const { note: kept } = noteOf(memory!.read(file), {
    company,
    file: path.basename(file),
  });
  if (!state.note) return kept;
  return kept && kept !== 'unreadable' && kept.n > state.note.n
    ? kept
    : state.note;
}

function settle(
  state: State,
  before: Judged,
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
  const state: State = { file, company: null, note: null, at: null };
  try {
    let note: Judged = null;
    const end = readEndOfFile(file, (company) => {
      state.company = company;
      note = latest(state);
      return linksOf(note);
    });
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
    states.set(fyo, { file, company: null, note: null, at: null });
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
  const id = fyo.singles.SystemSettings?.instanceId;
  if (isText(id)) state.company ??= id;
  let note = latest(state);
  // When it was opened there was none, or none is needed.
  if (note === 'unreadable') note = null;
  const end = await fyo.db.ledgerEnd(linksOf(note));
  if (end) settle(state, note, end, !!how.safely);
}

/** What is open of it, and since when it is known; null: nowhere noted. */
export function endOf(
  fyo: Fyo
): { since: string; findings: EndFinding[]; last: Noted | null } | null {
  const { note, accepting } = states.get(fyo) ?? {};
  if (!note) return null;
  return {
    since: note.since,
    last: note.last,
    findings: accepting
      ? []
      : note.found.map(({ link: _, hash: _h, ...f }) => f),
  };
}

/**
 * The owner accepted this file as it is: what is open now is so no more, and
 * the end is noted anew. Only once that is saved: with a passkey the act runs
 * in a transaction, first for trial. What came up in between stays open.
 */
export async function acceptEnd(fyo: Fyo): Promise<void> {
  const state = states.get(fyo);
  if (!memory || !state) return;
  // Nothing is judged before the transaction ends, so this is what was shown.
  state.accepting = true;
  await atTheEnd(fyo, async (saved) => {
    state.accepting = false;
    if (!saved) return;
    const was = state.note && { ...state.note, found: [] };
    const end = await fyo.db.ledgerEnd(linksOf(was));
    if (!end) throw new Error('the accepted company file was not noted');
    if (!end.last && !was) return;
    const now = new Date().toISOString();
    const note = judge(was, end, now)!;
    state.at = end.last?.link ?? null;
    write(state, { ...note, n: note.n + 1, since: now, last: end.last }, true);
  });
}
