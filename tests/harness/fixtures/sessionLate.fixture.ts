/**
 * For testIsolate: takes the session only in its test, as a page mounted there
 * does, after sessionReloads has loaded the module anew.
 */
import test from 'tape';

test('sessionLate: signed out', (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { session } =
    require('../../../ui/src/lib/session') as typeof import('../../../ui/src/lib/session');
  t.deepEqual(
    [session.token, session.role],
    [null, 'approver'],
    'nobody is signed in'
  );
  t.end();
});
