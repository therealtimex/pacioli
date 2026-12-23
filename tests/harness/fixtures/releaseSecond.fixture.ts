/**
 * imac-spec-leaks (tests/harness/testReleaseEnded.spec.ts): after
 * releaseFirst.fixture.ts's [file done], is the object its module scope held
 * collected? PACIOLI_RELEASE_EXPECT says which answer the run expects:
 * "released" with the harness, "kept" without it. Run with --expose-gc.
 */
import test from 'tape';

/** Collections at most, before the object counts as kept. */
const TURNS = 40;

test("releaseSecond: the first file's module scope, after its tests", async (t) => {
  const ref = (globalThis as Record<symbol, unknown>)[
    Symbol.for('pacioli.test.releaseProbe')
  ] as WeakRef<object> | undefined;
  const gc = (globalThis as { gc?: () => void }).gc;
  t.ok(ref, 'releaseFirst left its WeakRef');
  t.ok(gc, 'the run has --expose-gc');
  // A WeakRef's target is kept to the end of the job that made or read it:
  // collect in later turns. How many it takes isn't fixed (v0.4.48: three
  // weren't enough on a busy machine), so until it is gone; a real leak is
  // held by tape itself and outlasts every turn.
  for (let i = 0; i < TURNS && ref?.deref() !== undefined; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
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
