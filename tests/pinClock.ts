/**
 * Task ck1 (#152): one spec file's own clock. A spec written around a year
 * (groups, books and returns dated in it) calls `pinClock(iso)` at its top,
 * with a line saying why; its writes and reads then share one clock that
 * starts at `iso` and moves on, whatever the real day or the run's own pin
 * (`--ahead`, PACIOLI_TEST_NOW). Its assertions don't change.
 *
 * - The clock is tests/clock.cjs's shifted `Date` (`new Date()`, `Date()`,
 *   `Date.now()`, luxon's now), from the real time, not the run's pin.
 * - Children: PACIOLI_TEST_NOW and PACIOLI_TEST_CLOCK_OFFSET name the same
 *   pin and offset, and NODE_OPTIONS loads tests/clock.cjs, so a child that
 *   inherits the env (or takes clockEnv() from tests/helpers.ts) agrees.
 * - tests/harness/isolate.ts keeps it to the file: set at the file's load,
 *   it is the file's setup (`Date` and the env), put back after the load
 *   so the next file loads on the run's clock, set again for the file's
 *   tests, and put back after them.
 */
import path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { shiftedDate } = require('./clock.cjs') as {
  shiftedDate: (real: DateConstructor, now: () => number) => DateConstructor;
};

type Clocked = typeof globalThis & {
  __pacioliTestClock?: { RealDate: DateConstructor };
  __pacioliRealDate?: DateConstructor;
};
const g = globalThis as Clocked;
/** The real Date: before the run's pin and any file's. */
const RealDate: DateConstructor =
  g.__pacioliRealDate ?? g.__pacioliTestClock?.RealDate ?? Date;
g.__pacioliRealDate = RealDate;

const CLOCK = path.join(__dirname, 'clock.cjs');

/** This file runs on a clock that starts at `iso` (an ISO date-time). */
export function pinClock(iso: string): void {
  const target = RealDate.parse(iso);
  if (Number.isNaN(target))
    throw new Error(`pinClock: not a date-time: "${iso}"`);
  const offset = target - RealDate.now();
  globalThis.Date = shiftedDate(RealDate, () => RealDate.now() + offset);
  process.env.PACIOLI_TEST_NOW = iso;
  process.env.PACIOLI_TEST_CLOCK_OFFSET = `${iso}|${offset}`;
  const self = JSON.stringify(CLOCK);
  const options = process.env.NODE_OPTIONS ?? '';
  if (!options.includes(self))
    process.env.NODE_OPTIONS = `${options} --require ${self}`.trim();
}
