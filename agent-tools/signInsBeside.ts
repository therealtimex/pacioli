/**
 * Issue 414: what Pacioli keeps of the users' sign-ins beside the company file
 * (server/rulesMemory.ts writes it), never in it: a wrong password must not
 * change the books' file or its backups.
 *
 * - **Tries:** how often a wrong password was given for a name, and until when
 *   nobody is asked for it again. Names nobody has are counted too, or the
 *   difference would tell who exists. Of a name only a code is kept, as people
 *   type their password into the wrong field.
 * - **Seen:** when each browser was last used.
 * - **Ended:** the digests of ended browsers and of passwords that don't count
 *   any more. An older company file put back revives none of them. A browser's
 *   is needed only while its key could still be young enough to count.
 * - **Lapsing:** the browsers that the owner ended, for good: what was approved
 *   there and hadn't posted posts nothing, in an older company file too.
 *
 * Whoever can write here can write the company file as well. So nothing here
 * lets anybody in, and nothing keeps somebody out for longer than a minute.
 */
import { currentCompanyId } from './companyContext';
import type { RulesMemory } from './keptRules';

let memory: RulesMemory | null = null;
/** Another place, or none: what was read from the last one is forgotten. */
export function setSignInsMemory(m: RulesMemory | null): void {
  memory = m;
  read.clear();
}

interface Tries {
  count: number;
  last: number;
  until: number;
  isKnown: boolean;
}
interface Beside {
  tries: Map<string, Tries>;
  /** On the disk once an hour at most; here to the second. */
  seen: Map<string, { at: number; written: number }>;
  /** Until when it is kept; 0: for good. */
  ended: Map<string, number>;
  lapsing: Set<string>;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** So many wrong ones without a wait: people mistype. */
export const FREE_TRIES = 5;
export const LONGEST_WAIT = MINUTE;
/** A name that nobody tried for a day starts again. */
const FORGOTTEN_AFTER = 24 * HOUR;
/** Names nobody has: the oldest go, so that made-up ones can't fill the disk. */
const UNKNOWN_NAMES = 200;
/** A browser ends this long after its last request. */
export const BROWSER_LIVES = 24 * HOUR;

const read = new Map<string, Beside>();

const numberOr = (v: unknown, or: number) =>
  typeof v === 'number' && Number.isFinite(v) ? v : or;

const entriesOf = (v: unknown): [string, unknown][] =>
  v && typeof v === 'object' ? Object.entries(v) : [];

/** What the file says; what isn't of its form counts as not there. */
function parsed(text: string | null | undefined): Beside {
  const out: Beside = {
    tries: new Map(),
    seen: new Map(),
    ended: new Map(),
    lapsing: new Set(),
  };
  let file: Record<string, unknown> = {};
  try {
    const json = JSON.parse(text ?? '{}') as unknown;
    if (json && typeof json === 'object') file = json as typeof file;
  } catch {
    return out;
  }
  for (const [key, v] of entriesOf(file.tries)) {
    const { count, last, until, isKnown } = (v ?? {}) as Partial<Tries>;
    out.tries.set(key, {
      count: numberOr(count, 0),
      last: numberOr(last, 0),
      until: numberOr(until, 0),
      isKnown: isKnown === true,
    });
  }
  for (const [id, at] of entriesOf(file.seen))
    out.seen.set(id, { at: numberOr(at, 0), written: numberOr(at, 0) });
  for (const [digest, until] of entriesOf(file.ended))
    out.ended.set(digest, numberOr(until, 0));
  if (Array.isArray(file.lapsing))
    for (const id of file.lapsing) out.lapsing.add(String(id));
  return out;
}

function beside(): Beside {
  const id = currentCompanyId();
  let kept = read.get(id);
  if (!kept) {
    let text: string | null | undefined = null;
    try {
      text = memory?.read(id);
    } catch {
      // It can't be read: nobody gets in by that, and it is written anew.
    }
    kept = parsed(text);
    read.set(id, kept);
  }
  return kept;
}

function write(kept: Beside): void {
  for (const seen of kept.seen.values()) seen.written = seen.at;
  memory?.write(
    currentCompanyId(),
    JSON.stringify({
      tries: Object.fromEntries(kept.tries),
      seen: Object.fromEntries([...kept.seen].map(([id, s]) => [id, s.at])),
      ended: Object.fromEntries(kept.ended),
      lapsing: [...kept.lapsing],
    })
  );
}

/** How long nobody is asked for this name's password; 0: now. */
export function waitFor(name: string, now = Date.now()): number {
  const left = (beside().tries.get(name)?.until ?? 0) - now;
  // Further ahead than Pacioli ever sets it: written by somebody else, or the
  // clock was put back. It mustn't keep anybody out.
  return left > 0 && left <= LONGEST_WAIT ? left : 0;
}

/**
 * Issue 414 U3.2a: how long strangers at the phone address wait for this
 * name, by their tries and the computer's together (`keys`): five wrong at the
 * computer slow strangers too. Nothing at the phone adds to the computer's.
 */
export function waitForTogether(keys: string[], now = Date.now()): number {
  const all = keys
    .map((key) => beside().tries.get(key))
    .filter((t): t is Tries => t !== undefined);
  if (!all.length) return 0;
  const count = all.reduce((sum, t) => sum + t.count, 0);
  const last = Math.max(...all.map((t) => t.last));
  const left = untilAfter(count, last) - now;
  return left > 0 && left <= LONGEST_WAIT ? left : 0;
}

function untilAfter(count: number, now: number): number {
  const over = count - FREE_TRIES;
  return over < 0
    ? 0
    : now + Math.min(LONGEST_WAIT, 2000 * 2 ** Math.min(over, 9));
}

/**
 * One try more, written down before the password is checked: whoever cuts the
 * check short has tried all the same. Throws when it can't be written.
 */
export function countTry(name: string, isKnown: boolean, now = Date.now()) {
  const kept = beside();
  const { tries } = kept;
  for (const [key, t] of tries)
    if (now - t.last > FORGOTTEN_AFTER) tries.delete(key);
  const count = (tries.get(name)?.count ?? 0) + 1;
  tries.set(name, {
    ...{ count, last: now, isKnown },
    until: untilAfter(count, now),
  });
  const unknown = [...tries].filter(([, t]) => !t.isKnown);
  unknown.sort(([, a], [, b]) => a.last - b.last);
  for (const [key] of unknown.slice(0, -UNKNOWN_NAMES)) tries.delete(key);
  write(kept);
}

/**
 * It couldn't be checked, or (issue 414 U3.2a, 339177b3's S3) it was right in
 * another company at the phone address: then it isn't a wrong one either. One
 * off the count; its time stays (core-dev's S2: putting it back loses the time
 * of a guess that came in meanwhile).
 */
export function takeTryBack(name: string): void {
  const kept = beside();
  const its = kept.tries.get(name);
  if (!its) return;
  its.count -= 1;
  // The wait of those that are left: never none, or whoever keeps the checks
  // busy could guess on without one.
  its.until = Math.min(its.until, untilAfter(its.count, its.last));
  if (its.count < 1) kept.tries.delete(name);
  write(kept);
}

/** It was the right one. */
export function clearTries(name: string): void {
  const kept = beside();
  if (kept.tries.delete(name)) write(kept);
}

/** Issue 414 U3.2a: the phone address's count of strangers for a name. */
export const strangersAtPhone = (code: string): string => `s:${code}`;

/** For the owner: wrong tries for this name, and names nobody has. */
export const triesFor = (name: string): number =>
  beside().tries.get(name)?.count ?? 0;
/**
 * The same for Users (the Lead, 339177b3's S4): after a day without a try it
 * is forgotten, as the next try would forget it.
 */
export function triesShown(name: string, now = Date.now()): number {
  const its = beside().tries.get(name);
  return its && now - its.last <= FORGOTTEN_AFTER ? its.count : 0;
}
export const unknownNamesTried = (): number =>
  [...beside().tries.values()].filter((t) => !t.isKnown).length;

/** When this browser was last used; `madeAt` if nothing says so. */
export function lastSeen(browser: string, madeAt: number, now = Date.now()) {
  const at = beside().seen.get(browser)?.at;
  // A time that is still to come would keep it alive for good.
  return at !== undefined && at <= now + MINUTE ? Math.max(at, madeAt) : madeAt;
}

/** Used now. A disk that is full doesn't stop who works: at worst it ends. */
export function noteSeen(browser: string, now = Date.now()): void {
  const kept = beside();
  const seen = kept.seen.get(browser);
  if (seen && seen.at <= now && now - seen.written < HOUR) {
    seen.at = now;
    return;
  }
  for (const [id, s] of kept.seen)
    if (now - s.at > BROWSER_LIVES) kept.seen.delete(id);
  kept.seen.set(browser, { at: now, written: seen?.written ?? 0 });
  try {
    write(kept);
  } catch {
    // Asked again with the next request.
  }
}

/** This password doesn't count any more, whatever a company file says later. */
export const keepEndedPassword = (digest: string): void =>
  keepEnded([digest], 0);
/** Nor does this long key: the person signs in with a password. */
export const keepEndedKey = (digest: string): void => keepEnded([digest], 0);
/** Nor do these browsers' keys. */
export const keepEndedBrowsers = (digests: string[], now = Date.now()): void =>
  keepEnded(digests, now + 2 * BROWSER_LIVES, now);

function keepEnded(digests: string[], until: number, now = Date.now()): void {
  const kept = beside();
  const added = digests.filter((d) => d && !kept.ended.has(d));
  if (!added.length) return;
  for (const [digest, end] of kept.ended)
    if (end && end < now) kept.ended.delete(digest);
  for (const digest of added) kept.ended.set(digest, until);
  write(kept);
}
export const isKeptAsEnded = (digest: string): boolean =>
  beside().ended.has(digest);

/** The owner ended these browsers (SIB-…): what they approved lapses. */
export function keepLapsing(browsers: string[]): void {
  const kept = beside();
  const added = browsers.filter((id) => !kept.lapsing.has(id));
  if (!added.length) return;
  for (const id of added) kept.lapsing.add(id);
  write(kept);
}
export const isKeptAsLapsing = (browser: string): boolean =>
  beside().lapsing.has(browser);
