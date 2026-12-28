/**
 * Task rf1 (v0.4.64's check, BN): a page left open in another tab shows what
 * was so when it was read. A request can be decided, lapse or be replaced in
 * the meantime, and then its page still offers Approve. So it reads again when
 * a person comes back to it: only while `waits` says that it can still change
 * here, never under an open question, and not on every glance.
 *
 * Task small75: also when its window is used again, as one can stand beside
 * another all day, and when its own link is opened again, which leaves the
 * page as it is.
 */
import { onMounted, onUnmounted } from 'vue';
import { t } from './session';
import { shownStatus } from './statusShown';

/** Reading a large batch takes the server a while. */
export const NOT_BEFORE_MS = 15_000;

type State = { status: string; effectiveStatus?: string | null };
/** For a screen reader (Product/UX): the state, only when it is another one. */
export function changedWords(was: State | null, is: State): string {
  const [before, now] = [was && shownStatus(was), shownStatus(is)];
  return before === now
    ? ''
    : t('lookAgain.changed', { status: t(`status.${now}`) });
}

/** A question that is open is about what it says; the server checks again. */
export const isAsking = () =>
  Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]'));

/** What shows the answer; `false`: Pacioli gave none. */
export type Read = () => Promise<(() => void) | false | undefined>;
/**
 * `shown`: what the page shows. `read` gives what shows the new answer; that is
 * left out where a question was opened, or the page changed, meanwhile.
 */
export async function lookOnce(shown: () => unknown, read: Read) {
  const was = shown();
  const show = await read();
  if (show && shown() === was && !isAsking()) show();
}

export function useLookAgain(
  shown: () => unknown,
  waits: () => boolean,
  read: Read
) {
  let last = Date.now();
  let looking = false;
  const onReturn = async () => {
    if (document.visibilityState !== 'visible' || looking || !waits()) return;
    if (Date.now() - last < NOT_BEFORE_MS) return;
    if (isAsking()) return;
    looking = true;
    try {
      await lookOnce(shown, read);
    } finally {
      last = Date.now();
      looking = false;
    }
  };
  const listener = () => void onReturn();
  let address = '';
  const sameLink = () => {
    if (location.href === address) listener();
  };
  onMounted(() => {
    document.addEventListener('visibilitychange', listener);
    if (typeof location === 'undefined') return;
    address = location.href;
    window.addEventListener('focus', listener);
    window.addEventListener('popstate', sameLink);
  });
  onUnmounted(() => {
    document.removeEventListener('visibilitychange', listener);
    if (typeof location === 'undefined') return;
    window.removeEventListener('focus', listener);
    window.removeEventListener('popstate', sameLink);
  });
}
