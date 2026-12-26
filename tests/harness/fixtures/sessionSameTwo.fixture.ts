/**
 * For testIsolate: signs in while it loads, as sessionSameOne does with the very same
 * values, and takes it back at its end.
 */
import test from 'tape';
import { session, signOut } from '../../../ui/src/lib/session';

Object.assign(session, {
  company: { id: 'same', name: 'Same (synthetic)', currency: 'VND' },
});

test('sessionSameTwo', (t) => {
  t.equal(session.company?.currency, 'VND', 'sessionSameTwo: its own company');
  signOut();
  t.end();
});
