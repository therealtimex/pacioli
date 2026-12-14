/**
 * Task ck1 (#152): a spec file on its own clock (tests/pinClock.ts), set
 * while it loads: its tests and its children see it.
 */
import { spawnSync } from 'child_process';
import { DateTime } from 'luxon';
import test from 'tape';
import { pinClock } from '../../pinClock';

const PIN = Date.parse('2031-03-03T03:03:03Z');
const NEAR = 10 * 60_000;
pinClock('2031-03-03T03:03:03Z');
const atLoad = Date.now();

test('pinFirst: its own clock, at its load and in its tests', (t) => {
  t.ok(Math.abs(atLoad - PIN) < NEAR, 'at its load: its own clock');
  t.ok(Math.abs(Date.now() - PIN) < NEAR, 'in its tests: its own clock');
  t.ok(
    Math.abs(new Date().getTime() - PIN) < NEAR &&
      new Date().getUTCFullYear() === 2031 &&
      Date().includes('2031'),
    'new Date() and Date() too'
  );
  t.ok(Math.abs(DateTime.now().toMillis() - PIN) < NEAR, "luxon's now too");
  t.ok(new Date(0) instanceof Date, 'a date made from a value is a Date');
  const child = spawnSync(
    process.execPath,
    ['-e', 'process.stdout.write(String(Date.now()))'],
    { env: process.env, encoding: 'utf8' }
  );
  t.ok(
    Math.abs(Number(child.stdout) - PIN) < NEAR,
    'a child that inherits the env: the same clock'
  );
  t.end();
});
