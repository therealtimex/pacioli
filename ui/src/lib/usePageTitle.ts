/**
 * r23: the browser tab's title while a page shows one document or approval
 * ("Sales invoice SINV-1001 · Pacioli"); the app's own title (index.html's)
 * when no such page is open.
 *
 * ui-verify2 r35: going straight from one titled page to another, the new
 * page sets up before the old one unmounts. So the app's title is read
 * once, when this module loads, never from the page before; and a page
 * gives the title back only while it still owns the tab (r24: a token per
 * page, not the title text), so the old page's unmount can't wipe the new
 * page's title, nor a later page's.
 */
import { onUnmounted, watchEffect } from 'vue';

/** The app's own title, as index.html gives it, read once. */
export const APP_TITLE =
  typeof document === 'undefined' ? 'Pacioli' : document.title;

/** Which page's hold shows its title on each tab (r24: a token, not the text). */
const owners = new WeakMap<object, symbol>();

/**
 * One page's hold on a title (pure, for the test): `set` shows its title
 * (null: nothing yet); `release` gives the app's title back, only while this
 * page still owns the tab. r24 (verifier-2's r36 note 1): ownership is a
 * token per hold, not the title text, so two pages with the same title
 * can't release each other's.
 */
export function titleHold(doc: { title: string }, appTitle: string) {
  const me = Symbol('page title');
  const release = () => {
    if (owners.get(doc) !== me) return;
    owners.delete(doc);
    doc.title = appTitle;
  };
  return {
    set(title: string | null) {
      if (!title) return release();
      owners.set(doc, me);
      doc.title = `${title} · Pacioli`;
    },
    release,
  };
}

export function usePageTitle(title: () => string | null): void {
  const hold = titleHold(document, APP_TITLE);
  watchEffect(() => hold.set(title()));
  onUnmounted(hold.release);
}
