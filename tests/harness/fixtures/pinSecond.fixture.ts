/**
 * Task ck1 (#152): no clock an earlier file pinned, at this file's load or
 * in its tests: the run's own (the real time, or the run's pin).
 */
import test from 'tape';

const PIN = Date.parse('2031-03-03T03:03:03Z');
const FAR = 30 * 86_400_000;
const atLoad = Date.now();

test('pinSecond: the run’s clock', (t) => {
  t.ok(
    Math.abs(atLoad - PIN) > FAR,
    'at its load: not the file before’s clock'
  );
  t.ok(
    Math.abs(Date.now() - PIN) > FAR,
    'in its tests: not the file before’s clock'
  );
  t.notEqual(
    process.env.PACIOLI_TEST_NOW,
    '2031-03-03T03:03:03Z',
    'nor its pin in the env'
  );
  t.end();
});
