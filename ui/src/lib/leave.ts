/**
 * Issue 414: signing out. A browser signed in with a password also tells the
 * server, so that its key counts for nothing from then on; the page doesn't
 * wait for the answer, and drops the key either way.
 */
import { isPasswordSignIn, session, signOut } from './session';
import { api } from './useApi';

export function leave(notice = ''): void {
  const key = session.token;
  if (key && isPasswordSignIn()) void api.signOutOwner(key).catch(() => null);
  else if (key && session.isPassword)
    void api.signOutMine(key).catch(() => null);
  signOut(notice);
}
