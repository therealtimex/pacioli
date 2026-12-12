/**
 * imac-spec-leaks (tests/harness/testReleaseEnded.spec.ts): this file's
 * module scope holds an object only its test uses. A WeakRef to it is left
 * on globalThis for releaseSecond.fixture.ts, which runs next.
 */
import test from 'tape';

const held = { rows: Array.from({ length: 1000 }, (_, i) => `row ${i}`) };
(globalThis as Record<symbol, unknown>)[
  Symbol.for('pacioli.test.releaseProbe')
] = new WeakRef(held);

test('releaseFirst: a test that uses its module scope', (t) => {
  t.equal(held.rows.length, 1000, 'the rows');
  t.end();
});
