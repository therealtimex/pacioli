/** The API bound to the session; a refused token ends the session. */
import { ApiError, createApi, isTokenRefusal } from './api';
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
    if (isTokenRefusal(err)) {
      signOut(t('signin.expired', { message: err.message }));
      void router.push({ name: 'signin' });
      return err.message;
    }
    if (err.status === 0) return t('app.unreachable');
    return `${err.code}: ${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}
