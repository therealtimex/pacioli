/**
 * G3 S10c: the design gallery's stand-in for ui/src/lib/useApi.ts. The
 * gallery's own build (ui/gallery/build.mjs, swaps.json) points every
 * import of useApi here, so a component that calls the server draws in
 * the gallery as it is, unchanged, answered from its entry's sample data.
 * The app's build never sees this file (testGallery checks both builds).
 *
 * Nothing here talks to a server: `api` is a stand-in that only answers
 * what a state gave it (`answered`), keyed by the api's own method names,
 * so a sample answer has the method's real type. A call nobody answered
 * fails with GALLERY_NO_ANSWER, which the component shows in its own words
 * for a failure: the gap is plain on the page.
 *
 * Which state a call belongs to (the "All states" page draws them side by
 * side): a call made while a component sets up or mounts, the state it is
 * drawn in (inject); a call from a click or a key, the state the event
 * happened in (each state's wrapper notes it first, as the event starts);
 * else the state drawn last (one state alone, or a dialog moved to the
 * page's end).
 */
import { defineComponent, getCurrentInstance, h, inject, provide } from 'vue';
import type { InjectionKey, VNodeChild } from 'vue';
import { ApiError, isTokenRefusal } from '../src/lib/api';
import type { Api } from '../src/lib/api';
import { askingRefusal } from '../src/lib/asking';
import { cashierRefusalKey } from '../src/lib/cashiers';
import {
  credentialRefusalKey,
  isCredentialTokenInvalid,
  nameMismatchParams,
} from '../src/lib/credentials';
import { passkeyWords } from '../src/lib/passkeyWords';
import { rulesRefusal } from '../src/lib/rulesRefused';
import { session, t } from '../src/lib/session';
import { tillWaitOf } from '../src/lib/tillWait';

type Method = keyof Api;
type Out<M extends Method> = Api[M] extends (...a: never[]) => infer R
  ? Awaited<R>
  : never;
type In<M extends Method> = Api[M] extends (...a: infer A) => unknown
  ? A
  : never;

/** The answer stays unanswered: a state that shows the component loading. */
export const WAITING = Symbol('waiting');

/**
 * One method's sample answer: its result, an ApiError (refused), WAITING,
 * or a function of the call's own arguments that gives one of those.
 */
export type Answer<M extends Method> =
  | Out<M>
  | ApiError
  | typeof WAITING
  | ((...args: In<M>) => Out<M> | ApiError | typeof WAITING);

export type Answers = { [M in Method]?: Answer<M> };

const KEY: InjectionKey<Answers> = Symbol('gallery answers');
/** The state a click or key is in, noted as the event starts. */
let active: Answers | null = null;
/** The state drawn last. */
let last: Answers | null = null;

/** The words a call nobody answered fails with. */
export const NO_ANSWER = 'GALLERY_NO_ANSWER';

function answersNow(): Answers | null {
  const inScope = getCurrentInstance() ? inject(KEY, null) : null;
  return inScope ?? active ?? last;
}

/** Plain objects and arrays copied; anything else (bytes, an error) as is. */
function copy(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(copy);
  if (
    v &&
    typeof v === 'object' &&
    Object.getPrototypeOf(v) === Object.prototype
  )
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)]));
  return v;
}

async function respond(name: string, args: unknown[]): Promise<unknown> {
  const answers = answersNow() as Record<string, unknown> | null;
  if (!answers || !(name in answers))
    throw new ApiError(
      501,
      NO_ANSWER,
      `The gallery has no sample answer for api.${name}`
    );
  const a = answers[name];
  const out =
    typeof a === 'function' ? (a as (...x: unknown[]) => unknown)(...args) : a;
  if (out === WAITING) return new Promise(() => undefined);
  await Promise.resolve();
  if (out instanceof ApiError) throw out;
  // A component's own state (a read it reloads, a list it edits) never
  // shares objects with the entry's sample data.
  return copy(out);
}

/**
 * The api's own helpers that call nothing (pages telling each other the
 * approvals changed): as in the app, with no one else to tell.
 */
const LOCAL: Record<string, unknown> = {
  approvalsChangedElsewhere: () => undefined,
  onApprovalsChanged: () => () => undefined,
};

/** The api, answered from the state's sample data only. */
export const api = new Proxy({} as Api, {
  get: (_target, name) =>
    typeof name !== 'string'
      ? undefined
      : name in LOCAL
      ? LOCAL[name]
      : (...args: unknown[]) => respond(name, args),
});

/**
 * `api.view`'s answers by route (its second argument): a route not listed
 * fails as an unanswered call does.
 */
export const views =
  (routes: Record<string, unknown>) =>
  (_token: string, route: string): unknown =>
    route in routes
      ? routes[route]
      : new ApiError(
          501,
          NO_ANSWER,
          `The gallery has no sample answer for api.view ${route}`
        );

/** As useApi's: the signed-in sample's token (as.ts sets a plain word). */
export function token(): string {
  if (!session.token) throw new ApiError(401, 'UNAUTHORIZED', 'not signed in');
  return session.token;
}

/**
 * As useApi's, in the same words, but nothing signs out or moves: a refused
 * sign-in is said, and the gallery stays on its page.
 */
export function handleError(err: unknown): string {
  if (err instanceof ApiError) {
    const wait = tillWaitOf(err);
    if (wait) return wait.words;
    if (isCredentialTokenInvalid(err.code))
      return t(credentialRefusalKey(err.code) ?? '');
    const rules = rulesRefusal(err, t('rules.owner'));
    if (rules) return t(rules.key, rules.params);
    if (isTokenRefusal(err)) return err.message;
    if (err.status === 0) return t('app.unreachable');
    const passkey = passkeyWords(err);
    if (passkey) return t(passkey.key, passkey.params);
    const asking = askingRefusal(err);
    if (asking) return t(asking);
    const words = cashierRefusalKey(err.code);
    if (words) return t(words);
    const person = credentialRefusalKey(err.code);
    if (person) return t(person, nameMismatchParams(err.details, session.name));
    return `${err.code}: ${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * A state whose server calls are answered from `answers` (the method's
 * real result shape, an ApiError, WAITING, or a function of the call).
 */
export function answered(
  answers: Answers,
  render: () => VNodeChild
): VNodeChild {
  return h(
    defineComponent({
      setup() {
        provide(KEY, answers);
        last = answers;
        const note = () => {
          active = answers;
        };
        return () =>
          h(
            'div',
            {
              style: 'display: contents',
              onPointerdownCapture: note,
              onMousedownCapture: note,
              onKeydownCapture: note,
              onFocusinCapture: note,
              onClickCapture: note,
              onInputCapture: note,
              onChangeCapture: note,
              onSubmitCapture: note,
            },
            [render()]
          );
      },
    })
  );
}

/** A refusal as the server sends it: status, code, words and details. */
export const refused = (
  status: number,
  code: string,
  message: string,
  details?: unknown
) => new ApiError(status, code, message, details);
