/**
 * Task ck1 (Refs #152): a ui spec's shared session. Signed in while it
 * loads, that's its setup; signed in again in its test, in Polish, and
 * left so, that's a leak the harness takes back (testOverdueRefusedSw1
 * left the next file in Polish: ga4 verdict B-v1).
 */
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const shared =
  require('../../../ui/src/lib/session') as typeof import('../../../ui/src/lib/session');
shared.signIn('sample-load-key', 'Sample Load', 'viewer');

test('sessionFirst: its own load-time sign-in', (t) => {
  t.deepEqual(
    [shared.session.token, shared.session.name, shared.session.role],
    ['sample-load-key', 'Sample Load', 'viewer'],
    'its own load-time sign-in'
  );
  shared.signIn('sample-leaky-key', 'Sample Leaky', 'approver');
  Object.assign(shared.session, {
    lang: 'pl',
    company: { id: 'sample-co', name: 'Sample Co (synthetic)' },
  });
  t.end();
});
