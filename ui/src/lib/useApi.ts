/** The API bound to the session; a refused token ends the session. */
import { ApiError, createApi, isTokenRefusal, patientFetch } from './api';
import { ADDRESS_GATE } from './apiError';
import type { Api } from './api';
import { askingRefusal } from './asking';
import { markFor } from './booksMark';
import { cashierRefusalKey } from './cashiers';
import { COPY_REFUSALS } from './companyCopy';
import {
  credentialRefusalKey,
  isCredentialTokenInvalid,
  nameMismatchParams,
} from './credentials';
import { formSaved } from './pageLook';
import { withPassword } from './passwordAgain';
import { passkeyWords } from './passkeyWords';
import { rulesRefusal } from './rulesRefused';
import { tillWaitOf } from './tillWait';
import { session, signOut, t } from './session';
import { DeviceError } from './webauthn';
import { router } from '../router';

const asked = createApi('', patientFetch, formSaved, markFor);
/** Issue 414: these ask a password sign-in for the password once more. */
export const api: Api = {
  ...asked,
  agentToken: withPassword(asked.agentToken),
  companyAgentToken: withPassword(asked.companyAgentToken),
  replaceAgentKey: withPassword(asked.replaceAgentKey),
};

export function token(): string {
  if (!session.token) throw new ApiError(401, 'UNAUTHORIZED', 'not signed in');
  return session.token;
}

/**
 * To the sign-in page, with why. Issue 414: whoever just signed out isn't told
 * so: signing out ends a password's sign-in, and a read that was still under
 * way is then refused.
 */
function endSession(why: string) {
  if (session.token) signOut(why);
  void router.push({ name: 'signin' });
}

/** Message for an error; a refused token (isTokenRefusal) signs out and returns to sign-in. */
export function handleError(err: unknown): string {
  if (err instanceof ApiError) {
    // The web address in front of Pacioli, not Pacioli: nobody is signed out
    // and the page stays as it is, with what was typed.
    if (err.code === ADDRESS_GATE) return t('app.addressGate');
    // Issue 414: a wrong name or password is no refused key: nobody was
    // signed in with it, so nothing is said of one.
    if (err.code === 'SIGN_IN_REFUSED') return t('signin.password.refused');
    // Issue 414 U3.2a: at the phone address, a password over https only;
    // never said as a wrong password.
    if (err.code === 'PASSWORD_NEEDS_HTTPS')
      return t('signin.password.needsHttps');
    if (err.code === 'PASSWORD_NEEDS_LINE')
      return t('signin.password.needsLine');
    if (err.code === 'PASSWORD_NOT_HTTPS') return t('signin.password.notHttps');
    // Issue 414 (339177b3's S3-3): the agent's sentence isn't for a person.
    if (err.code === 'APPROVAL_WAITS_FOR_OWNER')
      return t('approval.waitsForOwner.post');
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
      endSession(words);
      return words;
    }
    // Issue 359: before the token's, as a changed sign-in is FORBIDDEN too.
    const rules = rulesRefusal(err, t('rules.owner'));
    if (rules) return t(rules.key, rules.params);
    if (isTokenRefusal(err)) {
      endSession(t('signin.expired', { message: err.message }));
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
