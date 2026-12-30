/**
 * Issue 414: what Pacioli keeps of the users' sign-ins beside the company file
 * (server/rulesMemory.ts writes it), never in it: a wrong password must not
 * change the books' file or its backups.
 *
 * - **Tries:** how often a wrong password was given, and until when nobody is
 *   asked again. Every name, whether somebody has it or not, is counted in one
 *   of 65,536 slots by the first bits of its code, and waits by its slot; a
 *   slot is forgotten only a day after its last try, never to make room. Of a
 *   name only a code is kept, as people type their password into the wrong
 *   field. A name somebody has keeps its own count too, for the owner's view
 *   and for clearing it, never for a wait; so does a known browser's count at
 *   the phone address, which only the right password ever reaches.
 * - **Tries at names nobody has:** a count by hour for a day, for the owner.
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
/** The slots, in a file of their own: written whole once a second at most. */
let slotsMemory: RulesMemory | null = null;
/** Another place, or none: what was read from the last one is forgotten. */
export function setSignInsMemory(
  m: RulesMemory | null,
  slots: RulesMemory | null = null
): void {
  memory = m;
  slotsMemory = slots;
  read.clear();
  for (const timer of flushes.values()) clearTimeout(timer);
  flushes.clear();
}

interface Tries {
  count: number;
  last: number;
  until: number;
  isKnown: boolean;
}
/** A slot's wait is always `untilAfter(count, last)`: never kept. */
interface Slot {
  count: number;
  last: number;
}
/** A change to a slot since its file was written: slot, when, how many. */
type Line = [string, number, number];
interface Beside {
  id: string;
  /** Names somebody has, and known browsers' counts: by their key. */
  tries: Map<string, Tries>;
  /** Every name's tries at the computer and of strangers, by slot. */
  slots: Map<string, Slot>;
  /** When the slots' file was last written, and what changed since. */
  slotsAt: number;
  /** Which whole write of the slots the journal goes on from. */
  slotsGen: number;
  journal: Line[];
  /** Wrong tries at names nobody has, by the hour they came in. */
  unknown: Map<number, number>;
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
/** A name, or a slot, that nobody tried for a day starts again. */
const FORGOTTEN_AFTER = 24 * HOUR;
/** 16 bits of the code: 65,536 slots at the computer, as many for strangers. */
const SLOT_HEX = 4;
/** The slots' file is written whole at most this often; the journal between. */
const SLOTS_EVERY = 1000;
/** A browser ends this long after its last request. */
export const BROWSER_LIVES = 24 * HOUR;

const read = new Map<string, Beside>();
const flushes = new Map<string, ReturnType<typeof setTimeout>>();

const numberOr = (v: unknown, or: number) =>
  typeof v === 'number' && Number.isFinite(v) ? v : or;

const entriesOf = (v: unknown): [string, unknown][] =>
  v && typeof v === 'object' ? Object.entries(v) : [];

const jsonOf = (text: string | null | undefined): Record<string, unknown> => {
  try {
    const json = JSON.parse(text ?? '{}') as unknown;
    return json && typeof json === 'object' && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

/** A change to a slot: more tries (the latest time stays), or fewer. */
function apply(slots: Map<string, Slot>, [slot, at, n]: Line): void {
  const its = slots.get(slot) ?? { count: 0, last: 0 };
  // Forgotten by age as countTry forgets, also when the journal is replayed
  // (less a second: the slots' file rounds a time up to one).
  if (n > 0 && at - its.last > FORGOTTEN_AFTER - 1000) its.count = 0;
  its.count += n;
  // A time more than a second ahead (a second: the file rounds up): the clock
  // was put back. It mustn't keep the waits off until the clock catches up.
  if (n > 0) its.last = its.last - at > 1000 ? at : Math.max(its.last, at);
  if (its.count < 1) slots.delete(slot);
  else slots.set(slot, its);
}

/** What the files say; what isn't of their form counts as not there. */
function parsed(
  id: string,
  text: string | null | undefined,
  slotsText: string | null | undefined = null
): Beside {
  const out: Beside = {
    id,
    tries: new Map(),
    slots: new Map(),
    slotsAt: 0,
    slotsGen: 0,
    journal: [],
    unknown: new Map(),
    seen: new Map(),
    ended: new Map(),
    lapsing: new Set(),
  };
  const file = jsonOf(text);
  const folded = new Map<string, Slot>();
  for (const [key, v] of entriesOf(file.tries)) {
    const { count, last, until, isKnown } = (v ?? {}) as Partial<Tries>;
    const its = {
      count: numberOr(count, 0),
      last: numberOr(last, 0),
      until: numberOr(until, 0),
      isKnown: isKnown === true,
    };
    const slot = slotOf(key);
    if (its.isKnown || !slot) out.tries.set(key, its);
    // Written by v0.4.90 or earlier, every name by itself: each goes into
    // its slot now, so the update forgets nobody's tries.
    // Added as they were, the later time winning: not by apply, whose clock
    // and age rules are for tries as they come, not for names side by side.
    if (file.slotsApart !== true && slot && its.count > 0) {
      const f = folded.get(slot) ?? { count: 0, last: 0 };
      folded.set(slot, {
        count: f.count + its.count,
        last: Math.max(f.last, its.last),
      });
    }
  }
  // Nowhere else to keep them (outside a server): beside the rest.
  const kept =
    slotsText == null && file.slotsKept && typeof file.slotsKept === 'object'
      ? (file.slotsKept as Record<string, unknown>)
      : jsonOf(slotsText);
  if (kept.format === 1) {
    out.slotsAt = numberOr(kept.writtenAt, 0);
    out.slotsGen = numberOr(kept.gen, 0);
    const base = numberOr(kept.base, 0);
    for (const [slot, v] of entriesOf(kept.slots))
      if (Array.isArray(v) && v.length === 2)
        apply(out.slots, [
          slot,
          (base + numberOr(v[1], 0)) * 1000,
          numberOr(v[0], 0),
        ]);
  }
  // What changed after the slots' file was written: a restart loses no try.
  // By the write it goes on from, not by the clock: a take-back in the same
  // millisecond as the whole write, or after the clock was put back, counts.
  // A slots' file newer than the journal has it in already. One that is
  // missing or can't be read counts as number 0: every journal is replayed
  // onto nothing, and up to a day of slot counts is lost. Whoever can do that
  // can write the company file as well.
  if (
    Array.isArray(file.slotJournal) &&
    numberOr(file.slotJournalOn, 0) >= out.slotsGen
  )
    for (const line of file.slotJournal)
      if (Array.isArray(line) && typeof line[0] === 'string') {
        const at: Line = [line[0], numberOr(line[1], 0), numberOr(line[2], 0)];
        apply(out.slots, at);
        out.journal.push(at);
      }
  // Folded last, and the larger count where the slots' file has one too: after
  // v0.4.90 wrote again over ours, its names are in both, and twice is wrong.
  for (const [slot, f] of folded) {
    const its = out.slots.get(slot);
    out.slots.set(
      slot,
      its
        ? {
            count: Math.max(its.count, f.count),
            last: Math.max(its.last, f.last),
          }
        : f
    );
  }
  for (const [hour, n] of entriesOf(file.unknownTries))
    out.unknown.set(Number(hour), numberOr(n, 0));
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
    const readOf = (m: RulesMemory | null) => {
      try {
        return m?.read(id);
      } catch {
        // It can't be read: nobody gets in by that, and it is written anew.
        return null;
      }
    };
    kept = parsed(id, readOf(memory), readOf(slotsMemory));
    read.set(id, kept);
  }
  return kept;
}

function write(kept: Beside): void {
  for (const seen of kept.seen.values()) seen.written = seen.at;
  memory?.write(
    kept.id,
    JSON.stringify({
      // In the form v0.4.90 reads, waits included: real names only.
      tries: Object.fromEntries(kept.tries),
      slotsApart: true,
      slotJournal: kept.journal,
      slotJournalOn: kept.slotsGen,
      ...(slotsMemory ? {} : { slotsKept: slotsForm(kept, kept.slotsAt) }),
      unknownTries: Object.fromEntries(kept.unknown),
      seen: Object.fromEntries([...kept.seen].map(([id, s]) => [id, s.at])),
      ended: Object.fromEntries(kept.ended),
      lapsing: [...kept.lapsing],
    })
  );
}

/** The latest time in the journal, or `now`. */
const latest = (kept: Beside, now: number) =>
  kept.journal.reduce((at, [, t]) => Math.max(at, t), now);

/** The slots in whole seconds, rounded up: a wait read back is never shorter. */
function slotsForm(kept: Beside, at: number) {
  // A loop, not a spread: 131,072 arguments are more than a call takes.
  let base = Infinity;
  for (const s of kept.slots.values())
    base = Math.min(base, Math.ceil(s.last / 1000));
  if (base === Infinity) base = 0;
  const slots: Record<string, [number, number]> = {};
  for (const [slot, s] of kept.slots)
    slots[slot] = [s.count, Math.ceil(s.last / 1000) - base];
  return { format: 1, gen: kept.slotsGen, writtenAt: at, base, slots };
}

/** The slots whole, then the journal emptied. */
function writeSlots(kept: Beside, now: number): void {
  const at = latest(kept, now);
  kept.slotsGen++;
  slotsMemory?.write(kept.id, JSON.stringify(slotsForm(kept, at)));
  kept.slotsAt = at;
  kept.journal = [];
}

/**
 * Written before anything is checked: the slots' changes as journal lines,
 * and the slots whole once a second (and a second after the last change).
 */
function keep(kept: Beside, now: number): void {
  if (!slotsMemory) {
    // One file: the slots are in it, whole, every time.
    kept.slotsAt = latest(kept, now);
    kept.journal = [];
    return write(kept);
  }
  const due = now - kept.slotsAt >= SLOTS_EVERY || now < kept.slotsAt;
  if (kept.journal.length && due) writeSlots(kept, now);
  write(kept);
  if (!kept.journal.length || flushes.has(kept.id)) return;
  const timer = setTimeout(() => {
    flushes.delete(kept.id);
    if (read.get(kept.id) !== kept || !kept.journal.length) return;
    try {
      writeSlots(kept, Date.now());
      write(kept);
    } catch {
      // The journal stays, and is replayed: nothing is lost.
    }
  }, SLOTS_EVERY);
  timer.unref?.();
  flushes.set(kept.id, timer);
}

/** A change to a slot, in memory and in the journal. */
function change(kept: Beside, slot: string, at: number, n: number): void {
  if (!kept.slots.has(slot) && n < 0) return;
  const line: Line = [slot, at, n];
  apply(kept.slots, line);
  kept.journal.push(line);
}

/**
 * The slot that a name's tries are counted in: the computer's (its code) or
 * the strangers' at the phone (`s:` and its code). A known browser's count
 * (`m:`) has none: it is kept by its key.
 */
function slotOf(key: string): string | null {
  if (key.startsWith('m:')) return null;
  const at = key.startsWith('s:') ? 2 : 0;
  return key.slice(0, at + SLOT_HEX);
}

/** What a wait is worked out from: the name's slot, or a known browser's. */
const waitsBy = (key: string): (Slot & { until: number }) | undefined => {
  const slot = slotOf(key);
  if (!slot) return beside().tries.get(key);
  const its = beside().slots.get(slot);
  return its && { ...its, until: untilAfter(its.count, its.last) };
};

/** How long nobody is asked for this name's password; 0: now. */
export function waitFor(name: string, now = Date.now()): number {
  return leftOf((waitsBy(name)?.until ?? 0) - now);
}

/**
 * Further ahead than Pacioli ever sets it: written by somebody else, or the
 * clock was put back. It mustn't keep anybody out. A slot's time is kept in
 * whole seconds, rounded up: that second more is still a minute.
 */
const leftOf = (left: number): number =>
  left > 0 && left <= LONGEST_WAIT + 1000 ? Math.min(left, LONGEST_WAIT) : 0;

/**
 * Issue 414 U3.2a: how long strangers at the phone address wait for this
 * name, by their tries and the computer's together (`keys`): five wrong at the
 * computer slow strangers too. Nothing at the phone adds to the computer's.
 */
export function waitForTogether(keys: string[], now = Date.now()): number {
  const all = keys
    .map(waitsBy)
    .filter((t): t is Slot & { until: number } => t !== undefined);
  if (!all.length) return 0;
  const count = all.reduce((sum, t) => sum + t.count, 0);
  const last = Math.max(...all.map((t) => t.last));
  return leftOf(untilAfter(count, last) - now);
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
  const { tries, slots, unknown } = kept;
  // Only by age, the same for every name: nothing goes to make room.
  for (const [key, t] of tries)
    if (now - t.last > FORGOTTEN_AFTER) tries.delete(key);
  for (const [key, t] of slots)
    if (now - t.last > FORGOTTEN_AFTER) slots.delete(key);
  const hour = Math.floor(now / HOUR);
  for (const h of unknown.keys())
    if (h <= hour - 24 || h > hour) unknown.delete(h);
  const slot = slotOf(name);
  if (slot) change(kept, slot, now, 1);
  if (isKnown || !slot) {
    const count = (tries.get(name)?.count ?? 0) + 1;
    tries.set(name, {
      ...{ count, last: now, isKnown: true },
      until: untilAfter(count, now),
    });
  } else unknown.set(hour, (unknown.get(hour) ?? 0) + 1);
  keep(kept, now);
}

/** One off a name's own count; the wait of those left, never longer. */
function oneOff(kept: Beside, key: string, n = 1) {
  const its = kept.tries.get(key);
  if (!its) return;
  its.count -= n;
  // The wait of those that are left: never none, or whoever keeps the checks
  // busy could guess on without one.
  its.until = Math.min(its.until, untilAfter(its.count, its.last));
  if (its.count < 1) kept.tries.delete(key);
}

/**
 * It couldn't be checked, or (issue 414 U3.2a, 339177b3's S3) it was right in
 * another company at the phone address: then it isn't a wrong one either. One
 * off the count; its time stays (core-dev's S2: putting it back loses the time
 * of a guess that came in meanwhile).
 */
export function takeTryBack(name: string, now = Date.now()): void {
  const kept = beside();
  const slot = slotOf(name);
  if (slot) change(kept, slot, now, -1);
  if (kept.tries.has(name)) oneOff(kept, name);
  else if (slot) {
    // A name nobody has: off the newest hour that counted one.
    const hour = Math.max(...kept.unknown.keys());
    const n = kept.unknown.get(hour) ?? 0;
    if (n > 1) kept.unknown.set(hour, n - 1);
    else kept.unknown.delete(hour);
  }
  keep(kept, now);
}

/**
 * It was the right one: this name's own tries leave its slot, whoever else's
 * share it stay. Where nobody has the name (the computer tries every company
 * at once), only the try just counted goes, as it wasn't a wrong one. Rarely
 * a slot holds fewer than the name's own count (after v0.4.90 there and back,
 * or forgotten a second before the name's own entry): then others' tries in
 * that slot go too, at most that slot's.
 */
export function clearTries(name: string, now = Date.now()): void {
  const kept = beside();
  const its = kept.tries.get(name);
  if (!its) return takeTryBack(name, now);
  const slot = slotOf(name);
  if (slot) change(kept, slot, now, -its.count);
  kept.tries.delete(name);
  keep(kept, now);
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
/** For the owner: wrong tries at names nobody has, in the last day. */
export function unknownTries(now = Date.now()): number {
  const hour = Math.floor(now / HOUR);
  let sum = 0;
  for (const [h, n] of beside().unknown)
    if (h > hour - 24 && h <= hour) sum += n;
  return sum;
}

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
