/**
 * For testIsolate: forgets the session's module, loads it anew and signs in
 * there, and leaves it so. The new module is the one a later page would get.
 */
import test from 'tape';
import '../../../ui/src/lib/session';

test('sessionReloads: signs in on a newly loaded module', (t) => {
  const file = require.resolve('../../../ui/src/lib/session');
  const old = require.cache[file]?.exports as unknown;
  delete require.cache[file];
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const anew =
    require('../../../ui/src/lib/session') as typeof import('../../../ui/src/lib/session');
  t.notEqual(anew, old, 'another module');
  anew.signIn('sample-leaky-key', 'Sample Leaky', 'viewer');
  t.end();
});
