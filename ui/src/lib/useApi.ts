/** The API bound to the session; a refused token ends the session. */
import { ApiError, createApi, isTokenRefusal } from './api';
import { cashierRefusalKey } from './cashiers';
import { tillWaitOf } from './tillWait';
import { session, signOut, t } from './session';
import { router } from '../router';

export const api = createApi();

export function token(): string {
  if (!session.token) throw new ApiError(401, 'UNAUTHORIZED', 'not signed in');
  return session.token;
}

/** Message for an error; a refused token (isTokenRefusal) signs out and returns to sign-in. */
export function handleError(err: unknown): string {
  if (err instanceof ApiError) {
    // #79 (verifier-2 r83 note): a till view's refusal is a 403 FORBIDDEN
    // with `details.reason` and no `field`, which isTokenRefusal would take
    // for a refused token. It never is one: the cashier stays signed in and
    // is told why. So it is asked first.
    const wait = tillWaitOf(err);
    if (wait) return wait.words;
    if (isTokenRefusal(err)) {
      signOut(t('signin.expired', { message: err.message }));
      void router.push({ name: 'signin' });
      return err.message;
    }
    if (err.status === 0) return t('app.unreachable');
    // #65: a cashier's refusals (e.g. a page only the approver opens).
    const words = cashierRefusalKey(err.code);
    if (words) return `${t(words)} (${err.code})`;
    return `${err.code}: ${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}
