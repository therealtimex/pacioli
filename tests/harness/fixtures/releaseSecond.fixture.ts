/**
 * imac-spec-leaks (tests/harness/testReleaseEnded.spec.ts): after
 * releaseFirst.fixture.ts's [file done], is the object its module scope held
 * collected? PACIOLI_RELEASE_EXPECT says which answer the run expects:
 * "released" with the harness, "kept" without it. Run with --expose-gc.
 */
import test from 'tape';

test("releaseSecond: the first file's module scope, after its tests", async (t) => {
  const ref = (globalThis as Record<symbol, unknown>)[
    Symbol.for('pacioli.test.releaseProbe')
  ] as WeakRef<object> | undefined;
  const gc = (globalThis as { gc?: () => void }).gc;
  t.ok(ref, 'releaseFirst left its WeakRef');
  t.ok(gc, 'the run has --expose-gc');
  // A WeakRef's target is kept to the end of the job that made or read it:
  // collect in later turns.
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    gc?.();
  }
  const expected = process.env.PACIOLI_RELEASE_EXPECT;
  t.equal(
    ref?.deref() === undefined ? 'released' : 'kept',
    expected,
    `the object releaseFirst's scope held is ${String(expected)}`
  );
  t.end();
});
