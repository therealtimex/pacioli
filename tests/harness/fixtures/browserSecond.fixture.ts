/** ui r154: no browser global an earlier file set is still there. */
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const g = globalThis as any;
g.location = { hash: '#/sample' };

test('browserSecond: the globals as the run started', (t) => {
  t.equal(g.window, undefined, 'no window left by the file before');
  t.notEqual(
    g.navigator?.language,
    'pl',
    "no navigator left by the file before (Node's own, if any)"
  );
  t.equal(g.location?.hash, '#/sample', 'its own load-time location');
  t.end();
});
