/**
 * For testIsolate: signs in in its test, leaves it so, and forgets the session's
 * module, as testSignInWhere414 does with ui/tests/sfc.ts's forgetPageMocks.
 */
import test from 'tape';
import { session, signIn } from '../../../ui/src/lib/session';

test('sessionForgets: signs in and forgets the module', (t) => {
  signIn('sample-leaky-key', 'Sample Leaky', 'viewer');
  Object.assign(session, { lang: 'pl' });
  const file = require.resolve('../../../ui/src/lib/session');
  t.ok(require.cache[file], 'the module is loaded');
  delete require.cache[file];
  t.end();
});
