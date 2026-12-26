/**
 * For testIsolate: signs in while it loads, as sessionSameTwo does with the very same
 * values, and takes it back at its end.
 */
import test from 'tape';
import { session, signOut } from '../../../ui/src/lib/session';

Object.assign(session, {
  company: { id: 'same', name: 'Same (synthetic)', currency: 'VND' },
});

test('sessionSameOne', (t) => {
  t.equal(session.company?.currency, 'VND', 'sessionSameOne: its own company');
  signOut();
  t.end();
});
