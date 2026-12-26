/**
 * Task rf1 (v0.4.64's check, BN): a page left open in another tab shows what
 * was so when it was read. A request can be decided, lapse or be replaced in
 * the meantime, and then its page still offers Approve. So it reads again when
 * a person comes back to it: only while `waits` says that it can still change
 * here, never under an open question, and not on every glance.
 */
import { onMounted, onUnmounted } from 'vue';
import { t } from './session';
import { shownStatus } from './statusShown';

/** Reading a large batch takes the server a while. */
const NOT_BEFORE_MS = 15_000;

type State = { status: string; effectiveStatus?: string | null };
/** For a screen reader (Product/UX): the state, only when it is another one. */
export function changedWords(was: State | null, is: State): string {
  const [before, now] = [was && shownStatus(was), shownStatus(is)];
  return before === now
    ? ''
    : t('lookAgain.changed', { status: t(`status.${now}`) });
}

export function useLookAgain(waits: () => boolean, look: () => Promise<void>) {
  let last = Date.now();
  let looking = false;
  const onReturn = async () => {
    if (document.visibilityState !== 'visible' || looking || !waits()) return;
    if (Date.now() - last < NOT_BEFORE_MS) return;
    // A question that is open is about what it says; the server checks again.
    if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    looking = true;
    try {
      await look();
    } finally {
      last = Date.now();
      looking = false;
    }
  };
  const listener = () => void onReturn();
  onMounted(() => document.addEventListener('visibilitychange', listener));
  onUnmounted(() => document.removeEventListener('visibilitychange', listener));
}
