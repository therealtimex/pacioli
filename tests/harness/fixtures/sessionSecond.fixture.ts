/**
 * Task ck1 (Refs #152): no sign-in, language or company an earlier file
 * left on the ui's session. Then it signs in and out as a spec's takeBack
 * does, which keeps the last name: not a leak to name.
 */
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const shared =
  require('../../../ui/src/lib/session') as typeof import('../../../ui/src/lib/session');

test('sessionSecond: the session as it first loaded', (t) => {
  t.deepEqual(
    [
      shared.session.token,
      shared.session.role,
      shared.session.company,
      shared.session.name,
    ],
    [null, 'approver', null, ''],
    'signed out: no token, company or name left by the file before'
  );
  t.notEqual(shared.session.lang, 'pl', 'no language left by the file before');
  shared.signIn('sample-tidy-key', 'Sample Tidy');
  shared.signOut();
  t.end();
});
