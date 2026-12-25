/** Task ci2 fixture: a file whose test moves the clock, as many specs do. */
import test from 'tape';

const now = Date.now;

test('movesClock: years later', (t) => {
  Date.now = () => now() + 1e11;
  t.pass('moved');
  t.end();
});
