/**
 * Pacioli (#57): a pinned, still-moving clock for tests.
 *
 * Loaded first by scripts/runner.sh, only when PACIOLI_TEST_NOW is set
 * (an ISO date-time, e.g. 2027-04-01T12:00:00+07:00). Unset, it does
 * nothing and `Date` is the original.
 *
 * Set, it replaces the global `Date` so that "now" (`new Date()`, `Date()`,
 * `Date.now()`, and luxon's DateTime.now()/local(), which read Date.now())
 * is the real time plus a fixed offset: the process starts at the pin and
 * time moves on from there. It is shifted, not frozen: a frozen clock would
 * make same-millisecond names collide and break timeouts and orderings.
 * Dates built from a value (`new Date(ms)`, `new Date('2026-01-01')`) are
 * untouched.
 *
 * The core is not changed: it reads `new Date()`/luxon as before and gets
 * the shifted time.
 *
 * Child processes (lead r23 point 1): the first load records the pin and
 * its offset in PACIOLI_TEST_CLOCK_OFFSET (`<pin>|<offset>`) and adds `--require <this file>` to
 * NODE_OPTIONS, so a child that inherits the environment (a server, a
 * scenario, a CLI) loads the same clock with the same offset and agrees
 * with the spec on "today". A child given a fresh environment needs
 * clockEnv() from tests/helpers.ts.
 *
 * Plain CommonJS, so it loads in a plain `node` child without ts-node.
 */
'use strict';

/**
 * A `Date` whose "now" is `now()`: the one construction of the shifted
 * clock, here for the run's pin and in tests/pinClock.ts for one file's
 * (task ck1, #152). A function, not a class: `Date()` without `new` must
 * still work (it returns the time as a string). Instances keep the real
 * Date.prototype, so `instanceof Date` holds whichever `Date` made them.
 */
function shiftedDate(RealDate, now) {
  function TestDate(...args) {
    if (!new.target) return new RealDate(now()).toString();
    return Reflect.construct(
      RealDate,
      args.length === 0 ? [now()] : args,
      new.target
    );
  }
  Object.setPrototypeOf(TestDate, RealDate);
  TestDate.prototype = RealDate.prototype;
  Object.defineProperty(TestDate, 'length', { value: 7 });
  Object.defineProperty(TestDate, 'name', { value: 'Date' });
  TestDate.now = now;
  TestDate.parse = RealDate.parse;
  TestDate.UTC = RealDate.UTC;
  return TestDate;
}
module.exports = { shiftedDate };

const pin = process.env.PACIOLI_TEST_NOW;

if (pin && !globalThis.__pacioliTestClock) {
  const RealDate = Date;
  const target = RealDate.parse(pin);
  if (Number.isNaN(target)) {
    throw new Error(`PACIOLI_TEST_NOW is not a date-time: "${pin}"`);
  }

  // `<pin>|<offset>`: an inherited offset counts only for the same pin, so
  // a stale one (another pin's, or a bare number exported by hand) can't
  // silently run the clock somewhere else (verifier-2 r23 note 1). The part
  // after the bar must be a number as written: `Number('')` is 0, so an empty
  // one would run at the real time (verifier-2 r26 note 1).
  const inherited = process.env.PACIOLI_TEST_CLOCK_OFFSET ?? '';
  const bar = inherited.lastIndexOf('|');
  const given = inherited.slice(bar + 1);
  let offset =
    bar > 0 &&
    inherited.slice(0, bar) === pin &&
    /^-?\d+(\.\d+)?$/.test(given)
      ? Number(given)
      : NaN;
  if (!Number.isFinite(offset)) {
    offset = target - RealDate.now();
    process.env.PACIOLI_TEST_CLOCK_OFFSET = `${pin}|${offset}`;
  }

  const now = () => RealDate.now() + offset;
  const TestDate = shiftedDate(RealDate, now);

  globalThis.Date = TestDate;
  globalThis.__pacioliTestClock = { pin, target, offset, RealDate };

  const self = JSON.stringify(__filename);
  const options = process.env.NODE_OPTIONS ?? '';
  if (!options.includes(self)) {
    process.env.NODE_OPTIONS = `${options} --require ${self}`.trim();
  }
}
