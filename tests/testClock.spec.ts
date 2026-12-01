/**
 * Pacioli (#57): tests/clock.cjs, the pinned test clock.
 *
 * The clock is checked in child processes, so this spec runs the same in
 * every run, pinned or not. When this run is itself pinned, the last test
 * checks that this process got the clock too.
 */
import { spawnSync } from 'child_process';
import path from 'path';
import test from 'tape';
import { clockEnv } from 'tests/helpers';

const root = path.resolve(__dirname, '..');
const clock = path.join(root, 'tests', 'clock.cjs');

/** Runs `code` in a plain node with the clock required, prints JSON. */
function probe(
  code: string,
  env: Record<string, string | undefined>,
  require = true
) {
  const clean = { ...process.env };
  for (const k of [
    'PACIOLI_TEST_NOW',
    'PACIOLI_TEST_CLOCK_OFFSET',
    'NODE_OPTIONS',
  ]) {
    delete clean[k];
  }
  const run = spawnSync(
    process.execPath,
    [...(require ? ['--require', clock] : []), '-e', code],
    { cwd: root, encoding: 'utf8', env: { ...clean, ...env } }
  );
  return { ...run, json: () => JSON.parse(run.stdout) };
}

const READ = `
const { DateTime } = require('luxon');
const a = Date.now();
const out = {
  iso: new Date().toISOString(),
  now: Date.now(),
  call: Date(),
  luxon: DateTime.local().toISODate(),
  luxonUtc: DateTime.utc().toISO(),
  fixed: new Date(0).toISOString(),
  parsed: new Date('2026-01-01').toISOString(),
  instance: new Date() instanceof Date,
  native: /native code/.test(Function.prototype.toString.call(Date)),
  options: process.env.NODE_OPTIONS ?? '',
  offset: process.env.PACIOLI_TEST_CLOCK_OFFSET ?? null,
};
class Later extends Date {}
out.subclass = new Later() instanceof Later && new Later() instanceof Date;
out.subclassYear = new Later().getFullYear();
const t0 = Date.now(); while (Date.now() - t0 < 15) {}
out.moved = Date.now() > a;
out.child = require('child_process')
  .execFileSync(process.execPath, ['-e', 'process.stdout.write(String(Date.now()))'], { encoding: 'utf8' })
  .trim();
console.log(JSON.stringify(out));
`;

test('clock: pinned west of UTC, the local and UTC days differ (23:30 Los Angeles on 31 Dec)', (t) => {
  const pin = '2026-12-31T23:30:00-08:00';
  const r = probe(READ, { TZ: 'America/Los_Angeles', PACIOLI_TEST_NOW: pin });
  t.equal(r.status, 0, r.stderr);
  const o = r.json();
  const pinMs = Date.parse(pin);
  t.ok(
    o.now >= pinMs && o.now - pinMs < 10_000,
    'Date.now() starts at the pin'
  );
  t.equal(o.iso.slice(0, 16), '2027-01-01T07:30', 'new Date() is the pin');
  t.ok(o.call.startsWith('Thu Dec 31 2026 23:30'), 'Date() (no new) too');
  t.equal(o.luxon, '2026-12-31', 'luxon local date: still 31 Dec');
  t.equal(o.luxonUtc.slice(0, 10), '2027-01-01', 'luxon UTC: already 1 Jan');
  t.equal(o.fixed, '1970-01-01T00:00:00.000Z', 'a date from a value is untouched');
  t.equal(o.parsed, '2026-01-01T00:00:00.000Z', 'a parsed date is untouched');
  t.ok(o.instance, 'instanceof Date holds');
  t.ok(o.subclass, 'a subclass of Date made later works');
  t.equal(o.subclassYear, 2026, 'and reads the pinned clock');
  t.ok(o.moved, 'the clock moves: shifted, not frozen');
  t.end();
});

test('clock: a child process inherits the clock and its offset', (t) => {
  const pin = '2027-01-01T00:30:00+07:00';
  const r = probe(READ, { TZ: 'Asia/Ho_Chi_Minh', PACIOLI_TEST_NOW: pin });
  t.equal(r.status, 0, r.stderr);
  const o = r.json();
  t.ok(o.options.includes(JSON.stringify(clock)), 'NODE_OPTIONS requires the clock');
  t.ok(
    o.offset !== null &&
      o.offset.startsWith(`${pin}|`) &&
      Number.isFinite(Number(o.offset.slice(pin.length + 1))),
    'the pin and its offset are passed on'
  );
  const child = Number(o.child);
  t.ok(
    child >= o.now && child - o.now < 10_000,
    `the child reads the same clock, not the real time (${child} vs ${o.now})`
  );
  t.equal(o.luxon, '2027-01-01', 'Ho Chi Minh: 1 Jan locally');
  t.equal(o.iso.slice(0, 10), '2026-12-31', 'while UTC is still 31 Dec');
  t.end();
});

test('clock: a given offset is kept (the child agrees with the parent)', (t) => {
  const pin = '2027-04-01T12:00:00+07:00';
  // The real time: this run may itself be pinned.
  const RealDate = globalThis.__pacioliTestClock?.RealDate ?? Date;
  const offset = String(Date.parse('2030-06-15T00:00:00Z') - RealDate.now());
  const r = probe('console.log(JSON.stringify({ iso: new Date().toISOString() }))', {
    TZ: 'Asia/Ho_Chi_Minh',
    PACIOLI_TEST_NOW: pin,
    PACIOLI_TEST_CLOCK_OFFSET: `${pin}|${offset}`,
  });
  t.equal(r.status, 0, r.stderr);
  t.equal(r.json().iso.slice(0, 10), '2030-06-15', 'the inherited offset wins');
  t.end();
});

test('clock: a stale offset (another pin, or a bare number) is not used', (t) => {
  // verifier-2 r23 note 1: the run goes at its own pin, not the real time
  // or another pin's. r26 note 1: nor with nothing (or no number) after the
  // bar, which `Number` would read as 0.
  const pin = '2027-04-01T12:00:00+07:00';
  for (const [stale, what] of [
    ['0', 'a bare 0'],
    ['2026-01-01T00:00:00Z|0', "another pin's offset"],
    ['garbage', 'not an offset'],
    [`${pin}|`, 'this pin, nothing after the bar'],
    [`${pin}| `, 'this pin, a space after the bar'],
    [`${pin}|0x10`, 'this pin, not a decimal number'],
  ]) {
    const r = probe(
      'console.log(JSON.stringify({ iso: new Date().toISOString(), offset: process.env.PACIOLI_TEST_CLOCK_OFFSET }))',
      {
        TZ: 'Asia/Ho_Chi_Minh',
        PACIOLI_TEST_NOW: pin,
        PACIOLI_TEST_CLOCK_OFFSET: stale,
      }
    );
    t.equal(r.status, 0, r.stderr);
    const o = r.json();
    t.equal(o.iso.slice(0, 13), '2027-04-01T05', `${what}: the run is at its pin`);
    t.ok(o.offset.startsWith(`${pin}|`), `${what}: replaced by this pin's`);
  }
  t.end();
});

test('clock: unset, nothing changes', (t) => {
  const r = probe(READ, { TZ: 'Asia/Ho_Chi_Minh' });
  t.equal(r.status, 0, r.stderr);
  const o = r.json();
  t.ok(o.native, 'Date is the original');
  t.ok(Math.abs(o.now - Date.parse(new Date().toISOString())) < 60_000 || !!process.env.PACIOLI_TEST_NOW, 'the real time');
  t.equal(o.options, '', 'no NODE_OPTIONS added');
  t.equal(o.offset, null, 'no offset');
  t.end();
});

test('clock: a pin that is not a date-time is refused', (t) => {
  const r = probe('1', { PACIOLI_TEST_NOW: '31/12/2026' });
  t.notEqual(r.status, 0, 'the process fails');
  t.ok(r.stderr.includes('PACIOLI_TEST_NOW is not a date-time'), 'and says why');
  t.end();
});

test('clock: the runner loads it only when pinned', (t) => {
  const runner = path.join(root, 'scripts', 'runner.sh');
  const code = path.join(root, 'tests', 'fixtures', 'clock-probe.ts');
  const clean = { ...process.env };
  delete clean.PACIOLI_TEST_CLOCK_OFFSET;
  delete clean.NODE_OPTIONS;
  const pinned = spawnSync(runner, [code], {
    encoding: 'utf8',
    env: { ...clean, TZ: 'UTC', PACIOLI_TEST_NOW: '2027-03-31T12:00:00Z' },
  });
  t.equal(pinned.status, 0, pinned.stderr);
  t.equal(pinned.stdout.trim().slice(0, 13), '2027-03-31T12', 'pinned');
  delete clean.PACIOLI_TEST_NOW;
  const real = spawnSync(runner, [code], {
    encoding: 'utf8',
    env: { ...clean, TZ: 'UTC' },
  });
  t.equal(real.status, 0, real.stderr);
  t.equal(
    real.stdout.trim().slice(0, 10),
    new (globalThis.__pacioliTestClock?.RealDate ?? Date)().toISOString().slice(0, 10),
    'unpinned: the real date'
  );
  t.end();
});

test('clock: clockEnv() hands a fresh child environment the clock and TZ', (t) => {
  const env = clockEnv();
  if (process.env.TZ) t.equal(env.TZ, process.env.TZ, 'TZ');
  if (process.env.PACIOLI_TEST_NOW) {
    t.equal(env.PACIOLI_TEST_NOW, process.env.PACIOLI_TEST_NOW, 'the pin');
    t.equal(env.PACIOLI_TEST_CLOCK_OFFSET, process.env.PACIOLI_TEST_CLOCK_OFFSET, 'the offset');
    t.ok(env.NODE_OPTIONS?.includes('clock.cjs'), 'NODE_OPTIONS');
  } else {
    t.notOk('PACIOLI_TEST_NOW' in env, 'no pin when unpinned');
  }
  t.end();
});

test('clock: this run, when pinned, has the clock', (t) => {
  const pin = process.env.PACIOLI_TEST_NOW;
  if (!pin) {
    t.notOk(globalThis.__pacioliTestClock, 'unpinned run: no clock');
    t.end();
    return;
  }
  t.ok(globalThis.__pacioliTestClock, 'pinned run: the clock is loaded');
  t.ok(Date.now() >= Date.parse(pin), 'now is at or after the pin');
  t.end();
});

declare global {
  // eslint-disable-next-line no-var
  var __pacioliTestClock:
    | { pin: string; target: number; offset: number; RealDate: DateConstructor }
    | undefined;
}
