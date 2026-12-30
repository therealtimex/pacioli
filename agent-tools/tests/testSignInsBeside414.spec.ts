/**
 * Issue 414: tries, last seen and ended sign-ins beside the company file. A
 * wait never lasts longer than a minute, whatever stands there; a time that is
 * still to come keeps no browser alive; made-up names don't fill the disk; and
 * all of it outlives a restart.
 */
import { randomBytes } from 'crypto';
import test from 'tape';
import { MAIN_COMPANY } from '../companyContext';
import {
  BROWSER_LIVES,
  clearTries,
  countTry,
  FREE_TRIES,
  isKeptAsEnded,
  keepEndedBrowsers,
  isKeptAsLapsing,
  keepEndedPassword,
  keepLapsing,
  lastSeen,
  LONGEST_WAIT,
  noteSeen,
  setSignInsMemory,
  triesFor,
  triesShown,
  takeTryBack,
  unknownTries,
  waitFor,
} from '../signInsBeside';

const NOW = Date.UTC(2027, 2, 1, 9);
const HOUR = 3_600_000;

/** A place to keep it, and `restart`, which forgets all but that. */
function place(text: string | null = null) {
  const at = {
    ...{ text, slots: null as string | null, writes: 0, slotWrites: 0 },
    full: false,
    /** Only the main file can't be written (a crash between the two). */
    mainFull: false,
  };
  const memory = {
    read: (id: string) => (id === MAIN_COMPANY ? at.text : null),
    write: (_: string, to: string) => {
      if (at.full || at.mainFull) throw new Error('No space left');
      at.text = to;
      at.writes++;
    },
  };
  const slots = {
    read: (id: string) => (id === MAIN_COMPANY ? at.slots : null),
    write: (_: string, to: string) => {
      if (at.full) throw new Error('No space left');
      at.slots = to;
      at.slotWrites++;
    },
  };
  const restart = () => setSignInsMemory(memory, slots);
  restart();
  return { at, restart };
}

test('414: wrong tries: five are free, then a wait that grows to a minute', (t) => {
  const { restart } = place();
  const waits: number[] = [];
  let now = NOW;
  for (let i = 0; i < 14; i++) {
    countTry('lan', true, now);
    waits.push(waitFor('lan', now) / 1000);
    now += waitFor('lan', now);
  }
  t.deepEqual(
    waits,
    [0, 0, 0, 0, 2, 4, 8, 16, 32, 60, 60, 60, 60, 60],
    'waits'
  );
  t.equal(FREE_TRIES, 5);
  countTry('lan', true, now);
  restart();
  t.equal(waitFor('lan', now), LONGEST_WAIT, 'a restart takes nothing away');
  t.equal(triesFor('lan'), 15, 'nor the count');
  t.equal(waitFor('minh', now), 0, 'nobody else waits');
  clearTries('lan');
  restart();
  t.equal(triesFor('lan'), 0, 'the right one clears it');
  countTry('lan', true, now);
  countTry('minh', true, now + 25 * HOUR);
  t.equal(triesFor('lan'), 0, 'after a day it starts again');
  t.end();
});

test('414 U3.2a: Users forgets a count after a day; a try taken back leaves the time', (t) => {
  place();
  countTry('lan', true, NOW);
  countTry('lan', true, NOW + HOUR);
  t.equal(triesShown('lan', NOW + 2 * HOUR), 2, 'shown within the day');
  t.equal(triesShown('lan', NOW + HOUR + 24 * HOUR + 1), 0, 'not after it');
  t.equal(triesFor('lan'), 2, 'until the next try, the count itself stays');
  // core-dev's S2: a right try for another company, and a guess here while
  // it is checked. Taken back, it leaves the count and the wait of the
  // guesses alone, never less.
  place();
  for (let i = 0; i < 4; i++) countTry('lan', true, NOW + i);
  countTry('lan', true, NOW + 20 * HOUR); // right in the other company
  countTry('lan', true, NOW + 20 * HOUR + 50); // a guess, meanwhile
  takeTryBack('lan');
  t.equal(triesFor('lan'), 5, 'the guesses alone: five');
  t.equal(
    waitFor('lan', NOW + 20 * HOUR + 60),
    2000 - 10,
    'and their wait, from the last guess'
  );
  t.equal(
    triesShown('lan', NOW + 44 * HOUR + 40),
    5,
    'shown a day from the last guess'
  );
  t.end();
});

test('414 U3.2a: a right try for the other company never shortens the day (339177b3)', (t) => {
  place();
  // As the door does: a try is checked only if the name doesn't wait then,
  // and is counted before it is checked.
  let checked = 0;
  const guess = (now: number) => {
    if (waitFor('lan', now) > 0) return;
    countTry('lan', false, now);
    checked++;
  };
  for (let i = 0; i < 3; i++) guess(NOW);
  const later = NOW + 23 * HOUR + 57 * 60_000;
  countTry('lan', false, later); // right in the other company, in flight
  guess(later);
  takeTryBack('lan');
  for (let i = 0; i < 6; i++) guess(later + 10 * 60_000); // six at once
  t.equal(checked, 5, 'three, one, and then one of the six');
  t.ok(waitFor('lan', later + 10 * 60_000) > 0, 'and the count holds them all');
  t.end();
});

test('414: a wait written from outside keeps nobody out', (t) => {
  // A known browser's count keeps its own wait; a slot's is worked out from
  // its count and last try, so only a try still to come can be forged there.
  for (const until of [NOW + LONGEST_WAIT + 1001, NOW + 1e12, 1e300]) {
    place(
      JSON.stringify({
        tries: { 'm:lan': { count: 9, last: NOW, until, isKnown: true } },
      })
    );
    t.equal(waitFor('m:lan', NOW), 0, String(until));
  }
  for (const last of [NOW + LONGEST_WAIT + 1001, NOW + 1e12, 1e300]) {
    place(
      JSON.stringify({
        tries: { lan: { count: 9, last, until: last, isKnown: true } },
      })
    );
    t.equal(waitFor('lan', NOW), 0, `a try at ${last}`);
  }
  for (const text of [
    'no json',
    '[]',
    'null',
    '{"tries":{"lan":null},"seen":{"SIB-1":"x"},"ended":{}}',
  ]) {
    place(text);
    t.equal(waitFor('lan', NOW), 0, text);
    countTry('lan', true, NOW);
    t.equal(triesFor('lan'), 1, 'and it goes on counting');
  }
  t.end();
});

/** A name's code, as nameCode makes it; `near` shares its first 16 bits. */
const code = () => randomBytes(32).toString('hex');
const near = (of: string) => of.slice(0, 4) + code().slice(4);
/** Another code in none of these codes' slots. */
const apart = (...of: string[]) => {
  for (;;) {
    const c = code();
    if (!of.some((o) => o.slice(0, 4) === c.slice(0, 4))) return c;
  }
};

test('414: slots: case 1', (t) => {
  for (const others of [205, 2000, 20_000]) {
    place();
    const [real, madeUp] = [code(), code()];
    for (let i = 0; i < 5; i++) {
      countTry(real, true, NOW + i);
      countTry(madeUp, false, NOW + i);
    }
    for (let i = 0; i < others; i++)
      countTry(apart(real, madeUp), false, NOW + 10 + i);
    const at = NOW + 10 + others;
    countTry(real, true, at);
    countTry(madeUp, false, at);
    t.deepEqual(
      [waitFor(real, at), waitFor(madeUp, at)],
      [4000, 4000],
      `case 1, ${others}`
    );
  }
  t.end();
});

test('414: a right password clears only its own tries in a slot', (t) => {
  place();
  const real = code();
  const guessed = near(real);
  for (let i = 0; i < 3; i++) countTry(guessed, false, NOW + i);
  for (let i = 0; i < 5; i++) countTry(real, true, NOW + 10 + i);
  t.equal(triesFor(real), 5, 'the owner sees five, not five and three');
  t.equal(triesShown(real, NOW + 20), 5, 'on Users too');
  countTry(guessed, false, NOW + 20);
  countTry(guessed, false, NOW + 21);
  countTry(real, true, NOW + 22); // the right one
  clearTries(real);
  t.equal(triesFor(real), 0, 'cleared');
  t.equal(waitFor(guessed, NOW + 23), 2000 - 1, 'the five guesses still wait');
  t.end();
});

test('414: the owner counts tries at names nobody has, for a day', (t) => {
  place();
  const [a, b, real] = [code(), code(), code()];
  for (let i = 0; i < 3; i++) countTry(a, false, NOW + i);
  for (let i = 0; i < 2; i++) countTry(b, false, NOW + HOUR + i);
  for (let i = 0; i < 4; i++) countTry(real, true, NOW + HOUR + 5 + i);
  t.equal(
    unknownTries(NOW + HOUR + 10),
    5,
    'three and two; the typos of a real name never'
  );
  takeTryBack(b);
  t.equal(unknownTries(NOW + HOUR + 10), 4, 'one taken back');
  t.equal(
    unknownTries(NOW + 24 * HOUR + 10),
    1,
    'a day later, the last hour only'
  );
  t.equal(unknownTries(NOW + 25 * HOUR + 10), 0, 'then none');
  t.end();
});

test('414: right at the computer, a name nobody has in another company never waits there', (t) => {
  place();
  const elsewhere = code();
  // Six right sign-ins in a day, each counted in every company first.
  for (let i = 0; i < 6; i++) {
    countTry(elsewhere, false, NOW + i * HOUR);
    clearTries(elsewhere);
  }
  t.equal(waitFor(elsewhere, NOW + 5 * HOUR + 1), 0, 'no wait');
  t.equal(unknownTries(NOW + 5 * HOUR + 1), 0, 'and no wrong try counted');
  t.end();
});

test('414: down to v0.4.90 and up again: its names aren’t counted twice', (t) => {
  const { at, restart } = place();
  const real = code();
  for (let i = 0; i < 8; i++) countTry(real, true, NOW + i);
  t.ok(at.slots, 'the slots in their own file');
  // What v0.4.90 writes over ours after one try more: its own form only.
  const ours = JSON.parse(at.text ?? '{}');
  at.text = JSON.stringify({
    tries: {
      [real]: { ...ours.tries[real], count: 9, last: NOW + 100 },
    },
    seen: ours.seen,
    ended: ours.ended,
    lapsing: ours.lapsing,
  });
  restart();
  const wait = waitFor(real, NOW + 100);
  // Nine tries: 2 s doubled four times; 17 would be the longest wait.
  t.ok(wait >= 32_000 && wait < 33_000, `nine, not seventeen: ${wait} ms`);
  t.equal(triesFor(real), 9, 'its own count: nine');
  t.end();
});

test('414: a known browser keeps its own count, apart from the slots', (t) => {
  place();
  const real = code();
  const mark = `m:a-known-browser:${real}`;
  for (let i = 0; i < 6; i++) countTry(mark, true, NOW + i);
  t.equal(waitFor(mark, NOW + 6), 4000 - 1, 'its own wait');
  t.equal(triesFor(mark), 6, 'and count');
  t.deepEqual(
    [
      waitFor(`s:${real}`, NOW + 6),
      waitFor(real, NOW + 6),
      unknownTries(NOW + 6),
    ],
    [0, 0, 0],
    "strangers' and the computer's slots untouched, nothing counted as nobody's"
  );
  t.end();
});

test('414: a file of v0.4.90 is read into slots; ours is read back without doubling', (t) => {
  const [real, madeUp] = [code(), code()];
  const old = (isKnown: boolean) => ({
    ...{ count: 5, last: NOW, until: NOW + 2000, isKnown },
  });
  const { at, restart } = place(
    JSON.stringify({ tries: { [real]: old(true), [madeUp]: old(false) } })
  );
  t.deepEqual(
    [waitFor(real, NOW + 1), waitFor(madeUp, NOW + 1)],
    [1999, 1999],
    'no wait is lost by the update'
  );
  t.deepEqual(
    [triesFor(real), triesFor(madeUp)],
    [5, 0],
    'only a real name keeps a count of its own'
  );
  countTry(apart(real, madeUp), false, NOW + 2);
  const file = JSON.parse(at.text ?? '{}');
  t.deepEqual(
    Object.keys(file.tries),
    [real],
    'what v0.4.90 reads: the real name alone'
  );
  t.deepEqual(file.tries[real], old(true), 'with its wait');
  t.equal(
    Object.keys(JSON.parse(at.slots ?? '{}').slots ?? {}).length,
    3,
    'and the slots in their own file'
  );
  restart();
  countTry(real, true, NOW + 3);
  countTry(madeUp, false, NOW + 3);
  t.deepEqual(
    [waitFor(real, NOW + 3), waitFor(madeUp, NOW + 3)],
    [4000, 4000],
    'read again: six each, not more'
  );
  t.end();
});

test('414: slots written whole once a second, a journal between; a restart loses no try', (t) => {
  const { at, restart } = place();
  const names = Array.from({ length: 50 }, code);
  for (const [i, n] of names.entries())
    for (let k = 0; k < 6; k++) countTry(n, false, NOW + 400 + i * 10 + k);
  t.equal(at.slotWrites, 1, 'three hundred tries within a second: once');
  t.equal(at.writes, 300, 'the journal at every try');
  const waits = () => names.map((n) => waitFor(n, NOW + 1000));
  const before = waits();
  t.ok(
    before.every((w) => w > 0),
    'all wait'
  );
  const same = (after: number[]) =>
    after.every((w, i) => w >= before[i] && w - before[i] < 1000);
  restart();
  t.ok(
    same(waits()),
    'after a restart, every wait as before or a second longer at most'
  );
  countTry(code(), false, NOW + 1500);
  t.equal(at.slotWrites, 2, 'a second on, whole again');
  t.deepEqual(
    JSON.parse(at.text ?? '{}').slotJournal,
    [],
    'the journal emptied'
  );
  restart();
  t.ok(same(waits()), 'and read from the slots alone, the same');
  t.end();
});

test('414: a right password in the millisecond the slots were written: a restart keeps it cleared', (t) => {
  for (const clockBack of [false, true]) {
    const { at, restart } = place();
    const real = code();
    const when = clockBack ? ', the clock put back' : '';
    // As the route does: one time for the try and for what it was.
    const right = clockBack ? NOW - 16 * 60_000 : NOW;
    for (let i = 0; i < 4; i++) countTry(real, true, NOW - 3000 + i);
    countTry(real, true, right);
    const whole = at.slotWrites;
    clearTries(real, right);
    t.equal(
      at.slotWrites,
      whole + (clockBack ? 1 : 0),
      clockBack
        ? 'the clock behind the last whole write: whole again'
        : 'the take-back in the journal only'
    );
    restart();
    for (let i = 0; i < 4; i++) countTry(real, true, NOW + 10 + i);
    t.equal(waitFor(real, NOW + 14), 0, `four wrong after it: no wait${when}`);
    t.equal(triesFor(real), 4, `its own count: four${when}`);
  }
  t.end();
});

test('414: the slots written and then a crash: the journal isn’t counted twice', (t) => {
  const { at, restart } = place();
  const real = code();
  for (let i = 0; i < 3; i++) countTry(real, true, NOW + i);
  t.equal(at.slotWrites, 1, 'whole once, then the journal');
  at.mainFull = true;
  t.throws(() => countTry(real, true, NOW + 1500), /No space/, 'cut short');
  t.equal(at.slotWrites, 2, 'the slots were written whole, the rest not');
  at.mainFull = false;
  restart();
  countTry(real, true, NOW + 1600);
  const wait = waitFor(real, NOW + 1600);
  t.ok(
    wait >= 2000 && wait < 4000,
    `five in the slot, not seven: the first wait (${wait} ms)`
  );
  t.end();
});

test('414: the clock was ahead and is put right: the waits hold again at once', (t) => {
  for (const known of [true, false]) {
    place();
    const name = code();
    const AHEAD = NOW + 2 * HOUR;
    for (let i = 0; i < 8; i++) countTry(name, known, AHEAD + i * 61_000);
    countTry(name, known, NOW);
    const who = known ? 'a real name' : 'a made-up one';
    t.ok(waitFor(name, NOW) > 0, `${who}: the first try after it, a wait`);
    t.ok(waitFor(name, NOW + 1000) > 0, `${who}: and a second later too`);
  }
  t.end();
});

test('414: a slot forgotten by age stays forgotten after a restart', (t) => {
  const { at, restart } = place();
  const [x, y, z] = [code(), code(), code()];
  for (let i = 0; i < 7; i++) countTry(x, true, NOW + i);
  // Somebody else's try a day later, just before x is forgotten: written whole.
  const T = NOW + 6 + 24 * HOUR - 400;
  countTry(y, false, T);
  const whole = at.slotWrites;
  // Within the second: x is forgotten in another's try, then tried again.
  countTry(z, false, T + 600);
  countTry(x, true, T + 700);
  t.equal(at.slotWrites, whole, 'both in the journal only');
  restart();
  t.equal(waitFor(x, T + 700), 0, 'one try since: no wait, as before');
  t.end();
});

test('414: slots are forgotten by age: a day later, no wait and no slot', (t) => {
  for (const known of [false, true]) {
    const { at, restart } = place();
    const [name, other] = [code(), code()];
    const who = known ? 'a real name' : 'a made-up one';
    for (let i = 0; i < 5; i++) countTry(name, known, NOW + i);
    t.ok(waitFor(name, NOW + 5) > 0, `${who}: five wrong, a wait`);
    // Somebody else, 25 hours later: the old slot leaves the file.
    countTry(other, false, NOW + 25 * HOUR);
    restart();
    const kept = Object.keys(JSON.parse(at.slots ?? '{}').slots ?? {});
    t.notOk(
      kept.includes(name.slice(0, 4)),
      `${who}: its slot isn’t kept a day on`
    );
    countTry(name, known, NOW + 25 * HOUR + 10);
    t.equal(
      waitFor(name, NOW + 25 * HOUR + 10),
      0,
      `${who}: one more, no wait`
    );
  }
  t.end();
});

test('414: the clock put back by seconds: the waits hold at once', (t) => {
  for (const back of [5_000, 30_000, 59_000]) {
    place();
    const name = code();
    for (let i = 0; i < 12; i++) countTry(name, false, NOW + back + i);
    countTry(name, false, NOW);
    t.equal(
      waitFor(name, NOW),
      LONGEST_WAIT,
      `put back ${back / 1000} s: the next try waits a minute`
    );
  }
  t.end();
});

test('414: two names of v0.4.90 in one slot: folded with the later time', (t) => {
  const [recent, older] = [code(), code()];
  const sameSlot = recent.slice(0, 4) + older.slice(4);
  const { restart } = place(
    JSON.stringify({
      tries: {
        [recent]: { count: 6, last: NOW, until: NOW + 4000, isKnown: false },
        [sameSlot]: {
          ...{ count: 1, last: NOW - 2 * HOUR },
          ...{ until: 0, isKnown: false },
        },
      },
    })
  );
  restart();
  t.ok(
    waitFor(recent, NOW + 10) > 0,
    'seven in the slot, the latest try just now: a wait'
  );
  t.end();
});

test('414: every slot taken: a try is still counted, the file stays bounded', (t) => {
  const slots: Record<string, [number, number]> = {};
  for (let i = 0; i < 65_536; i++) {
    const h = i.toString(16).padStart(4, '0');
    slots[h] = [3, 0];
    slots[`s:${h}`] = [3, 0];
  }
  const { at, restart } = place(JSON.stringify({ slotsApart: true }));
  at.slots = JSON.stringify({
    ...{ format: 1, writtenAt: NOW - 5000 },
    ...{ base: Math.ceil((NOW - 5000) / 1000), slots },
  });
  restart();
  const real = code();
  for (let i = 0; i < 3; i++) countTry(real, true, NOW + i);
  t.equal(
    waitFor(real, NOW + 3),
    4000 - 1,
    'its slot: three and three, six: the second wait'
  );
  t.equal(triesFor(real), 3, 'its own count: three');
  const size = (at.slots ?? '').length;
  t.ok(size < 3_000_000, `the slots' file: ${size} characters`);
  t.end();
});

test('414: last seen: written once an hour, never from the future', (t) => {
  const { at, restart } = place();
  t.equal(lastSeen('SIB-1', NOW, NOW), NOW, 'never used: when it was made');
  for (let i = 0; i < 100; i++) noteSeen('SIB-1', NOW + i * 1000);
  t.equal(at.writes, 1, 'a hundred requests, one write');
  t.equal(lastSeen('SIB-1', 0, NOW + HOUR), NOW + 99_000, 'here to the second');
  noteSeen('SIB-1', NOW + HOUR);
  t.equal(at.writes, 2, 'after an hour again');
  restart();
  t.equal(lastSeen('SIB-1', 0, NOW + 2 * HOUR), NOW + HOUR, 'after a restart');
  noteSeen('SIB-2', NOW + HOUR + BROWSER_LIVES + 1);
  t.notOk((at.text ?? '').includes('SIB-1'), 'one that ended goes');

  place(JSON.stringify({ seen: { 'SIB-1': NOW + 365 * 24 * HOUR } }));
  t.equal(lastSeen('SIB-1', NOW - HOUR, NOW), NOW - HOUR, 'still to come');
  noteSeen('SIB-1', NOW);
  t.equal(lastSeen('SIB-1', NOW - HOUR, NOW), NOW, 'and it is put right');

  const full = place();
  full.at.full = true;
  t.doesNotThrow(() => noteSeen('SIB-1', NOW), 'a full disk stops no work');
  t.throws(() => countTry('lan', true, NOW), /space/, 'but no try is free');
  t.end();
});

test('414: what ended stays ended', (t) => {
  const { at, restart } = place();
  keepEndedPassword('pw');
  keepEndedBrowsers(['aa', 'bb', ''], NOW);
  keepEndedBrowsers(['aa'], NOW);
  t.equal(at.writes, 2, 'nothing new: not written');
  restart();
  t.deepEqual(
    ['pw', 'aa', 'bb', 'cc', ''].map(isKeptAsEnded),
    [true, true, true, false, false],
    'after a restart too'
  );
  keepEndedBrowsers(['dd'], NOW + 3 * BROWSER_LIVES);
  t.deepEqual(
    ['pw', 'aa', 'dd'].map(isKeptAsEnded),
    [true, false, true],
    "a password's for good, a browser's while its key could still be young"
  );
  keepLapsing(['SIB-1', 'SIB-2']);
  keepLapsing(['SIB-1']);
  restart();
  t.deepEqual(
    ['SIB-1', 'SIB-2', 'SIB-3'].map(isKeptAsLapsing),
    [true, true, false],
    'what the owner ended lapses for good'
  );
  setSignInsMemory(null);
  t.equal(isKeptAsEnded('pw'), false, 'nowhere to keep it: the file counts');
  t.end();
});
