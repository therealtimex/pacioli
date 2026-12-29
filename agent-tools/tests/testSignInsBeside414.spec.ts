/**
 * Issue 414: tries, last seen and ended sign-ins beside the company file. A
 * wait never lasts longer than a minute, whatever stands there; a time that is
 * still to come keeps no browser alive; made-up names don't fill the disk; and
 * all of it outlives a restart.
 */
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
  unknownNamesTried,
  waitFor,
} from '../signInsBeside';

const NOW = Date.UTC(2027, 2, 1, 9);
const HOUR = 3_600_000;

/** A place to keep it, and `restart`, which forgets all but that. */
function place(text: string | null = null) {
  const at = { text, writes: 0, full: false };
  const memory = {
    read: (id: string) => (id === MAIN_COMPANY ? at.text : null),
    write: (_: string, to: string) => {
      if (at.full) throw new Error('No space left');
      at.text = to;
      at.writes++;
    },
  };
  const restart = () => setSignInsMemory(memory);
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
  for (let i = 0; i < 4; i++) countTry('lan', false, NOW + i);
  countTry('lan', false, NOW + 20 * HOUR); // right in the other company
  countTry('lan', false, NOW + 20 * HOUR + 50); // a guess, meanwhile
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
  t.equal(triesFor('lan'), 5, 'and the count holds them all');
  t.end();
});

test('414: a wait written from outside keeps nobody out', (t) => {
  for (const until of [NOW + LONGEST_WAIT + 1, NOW + 1e12, 1e300]) {
    place(
      JSON.stringify({
        tries: { lan: { count: 9, last: NOW, until, isKnown: true } },
      })
    );
    t.equal(waitFor('lan', NOW), 0, String(until));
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

test('414: made-up names stay few, and never push out a real one', (t) => {
  const { at } = place();
  countTry('lan', true, NOW - 1000);
  for (let i = 0; i < 1000; i++) countTry(`name-${i}`, false, NOW + i);
  t.equal(unknownNamesTried(), 200, 'the last 200');
  t.equal(triesFor('lan'), 1, 'a user is still counted');
  t.ok((at.text ?? '').length < 30_000, `${(at.text ?? '').length} characters`);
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
