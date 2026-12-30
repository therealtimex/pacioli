/**
 * Issue 414: signing out. A browser signed in with a password also tells the
 * server, so that its key counts for nothing from then on. The page drops the
 * key at once; the server is told in the background:
 *   - with `keepalive`, so that closing the tab right after doesn't lose it;
 *   - tried again after 0.5, 1 and 2 seconds when Pacioli didn't answer,
 *     answered with a fault of its own (5xx) or asked to wait (429);
 *   - a 401 of Pacioli's counts as done: that key had ended already. One of
 *     the web address in front of Pacioli (its own password ran out) does
 *     not: Pacioli wasn't told, and the page says what to do (`inFront`).
 *     Kept in this page's memory, so the words say to keep the page open.
 * When it can't be told, or after 10 seconds without an answer, the sign-in
 * page says so and offers it again (`untold`, components/SignOutUntold.vue);
 * a request without an answer goes on meanwhile, for during a large batch
 * Pacioli answers late and still does it. Every sign-out that wasn't told is
 * kept, so a later one in the same tab (somebody else's, on a shared
 * computer) never takes an earlier one's warning away, and "Sign out again"
 * tells them all; it is busy for SIGN_OUT_LATE at most, and can be pressed
 * again after that while its requests go on. When the last one that was said
 * is told, by that or by a late answer, the page says that Pacioli ended it,
 * until somebody signs in or out again. The keys for that are kept in this
 * module's memory only, never in the browser's storage, until they are told
 * or the page is closed.
 */
import { ref, watch } from 'vue';
import { ADDRESS_GATE, ApiError } from './apiError';
import { isPasswordSignIn, session, signOut } from './session';
import { api } from './useApi';

type Tell = (key: string) => Promise<unknown>;

/** The waits before each new try, in milliseconds. */
export const SIGN_OUT_RETRIES = [500, 1000, 2000];
/** After how long without an answer the page says it (339177b3's S3). */
export const SIGN_OUT_LATE = { ms: 10_000 };

/**
 * A sign-out the server wasn't told of: what the sign-in page offers again;
 * `trying` while "Sign out again" waits for its answer.
 */
export const untold = ref<{ trying: boolean; inFront?: boolean } | null>(null);
/**
 * Product/UX's S2: after "Sign out again" took, the page says that Pacioli
 * ended it, instead of only taking the warning away.
 */
export const toldAgain = ref(false);

interface Kept {
  tell: Tell;
  key: string;
  /** Not told, or no answer yet after SIGN_OUT_LATE: the page says it. */
  said: boolean;
  /** The last try was answered by the web address in front of Pacioli. */
  inFront?: boolean;
}
/** Each sign-out not told yet, by its key. */
const kept = new Map<string, Kept>();
let tryingAgain = false;

/** Somebody signs in, or out: what was said of an earlier one is over. */
function freshStart(): void {
  toldAgain.value = false;
}
watch(
  () => session.token,
  (now) => {
    if (now) freshStart();
  },
  { flush: 'sync' }
);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * True once the server has it (or had ended that key itself); 'inFront' when
 * the web address in front of Pacioli answered in its place.
 */
async function told(tell: Tell, key: string): Promise<boolean | 'inFront'> {
  for (let i = 0; ; i++) {
    try {
      await tell(key);
      return true;
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      // The address in front answered: Pacioli wasn't told.
      if (err instanceof ApiError && err.code === ADDRESS_GATE)
        return 'inFront';
      if (status === 401) return true;
      // Another refusal won't change by asking again.
      const again = status === 0 || status === 429 || status >= 500;
      if (!again || i >= SIGN_OUT_RETRIES.length) return false;
      await wait(SIGN_OUT_RETRIES[i]);
    }
  }
}

const anySaid = () => [...kept.values()].some((k) => k.said);

function show(): void {
  // Nothing said is left: not busy any more either (339177b3's A).
  if (!anySaid()) tryingAgain = false;
  const said = [...kept.values()].filter((k) => k.said);
  const inFront = said.some((k) => k.inFront === true);
  untold.value = said.length
    ? inFront
      ? { trying: tryingAgain, inFront }
      : { trying: tryingAgain }
    : null;
}

/** Told at last: if it was said, and none said is left, the page says so. */
function toldNow(k: Kept): void {
  if (kept.get(k.key) !== k) return;
  kept.delete(k.key);
  if (k.said && !anySaid()) toldAgain.value = true;
  show();
}

/** What one try (and its own tries again) came to, if it is still the one. */
function settled(k: Kept, done: boolean | 'inFront'): void {
  if (kept.get(k.key) !== k) return;
  if (done === true) return toldNow(k);
  k.said = true;
  k.inFront = done === 'inFront';
  show();
}

function tellServer(tell: Tell, key: string): void {
  const k: Kept = { tell, key, said: false };
  kept.set(key, k);
  show();
  const late = setTimeout(() => {
    if (kept.get(key) !== k) return;
    k.said = true;
    show();
  }, SIGN_OUT_LATE.ms);
  void told(tell, key).then((done) => {
    clearTimeout(late);
    settled(k, done);
  });
}

/**
 * "Sign out again" on the sign-in page: every one that wasn't told. Busy
 * until they are told, for SIGN_OUT_LATE at most: a link that still doesn't
 * answer mustn't keep it from being pressed once it is well again.
 */
export async function signOutAgain(): Promise<void> {
  const all = [...kept.values()].filter((k) => k.said);
  if (tryingAgain || !all.length) return;
  tryingAgain = true;
  show();
  const busy = setTimeout(() => {
    tryingAgain = false;
    show();
  }, SIGN_OUT_LATE.ms);
  await Promise.all(
    all.map(async (k) => {
      // Not told again: still said, whatever the first try does later.
      const done = await told(k.tell, k.key);
      if (done === true) toldNow(k);
      else k.inFront = done === 'inFront';
    })
  );
  clearTimeout(busy);
  tryingAgain = false;
  show();
}

export function leave(notice = ''): void {
  freshStart();
  const key = session.token;
  let tell: Tell | null = null;
  if (key && isPasswordSignIn())
    tell = (k) => api.signOutOwner(k, { keepalive: true });
  else if (key && session.isPassword)
    tell = (k) => api.signOutMine(k, { keepalive: true });
  signOut(notice);
  if (key && tell) tellServer(tell, key);
}
