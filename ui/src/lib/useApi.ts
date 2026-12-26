/** The API bound to the session; a refused token ends the session. */
import { ApiError, createApi, isTokenRefusal, patientFetch } from './api';
import { askingRefusal } from './asking';
import { cashierRefusalKey } from './cashiers';
import { COPY_REFUSALS } from './companyCopy';
import {
  credentialRefusalKey,
  isCredentialTokenInvalid,
  nameMismatchParams,
} from './credentials';
import { passkeyWords } from './passkeyWords';
import { rulesRefusal } from './rulesRefused';
import { tillWaitOf } from './tillWait';
import { session, signOut, t } from './session';
import { DeviceError } from './webauthn';
import { router } from '../router';

export const api = createApi('', patientFetch);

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
    // #95: a named approver's or viewer's sign-in revoked or unknown (either
    // envelope): signed out, with its words on the sign-in page.
    if (isCredentialTokenInvalid(err.code)) {
      const words = t(credentialRefusalKey(err.code) ?? '');
      signOut(words);
      void router.push({ name: 'signin' });
      return words;
    }
    // Issue 359: before the token's, as a changed sign-in is FORBIDDEN too.
    const rules = rulesRefusal(err, t('rules.owner'));
    if (rules) return t(rules.key, rules.params);
    if (isTokenRefusal(err)) {
      signOut(t('signin.expired', { message: err.message }));
      void router.push({ name: 'signin' });
      return err.message;
    }
    if (err.status === 0) return t('app.unreachable');
    // Issue 360: a change that waits for a passkey, or a passkey refused.
    const passkey = passkeyWords(err);
    if (passkey) return t(passkey.key, passkey.params);
    // Issue 310: whom the agent may ask.
    const asking = askingRefusal(err);
    if (asking) return t(asking);
    // Issue 376: what a copy doesn't do.
    const copy = COPY_REFUSALS[err.code];
    if (copy) return t(copy);
    // #65: a cashier's refusals (e.g. a page only the approver opens).
    const words = cashierRefusalKey(err.code);
    // ui r140 (task 77 S3): the person's words alone; the code stays on
    // the error (err.code) for whatever reads it.
    if (words) return t(words);
    // #95: a viewer or a named approver at a route not theirs, a read that
    // couldn't be recorded, the owner key's recorded name: in words.
    const person = credentialRefusalKey(err.code);
    if (person) return t(person, nameMismatchParams(err.details, session.name));
    return `${err.code}: ${err.message}`;
  }
  if (err instanceof DeviceError) return t(`device.no.${err.why}`);
  return err instanceof Error ? err.message : String(err);
}
