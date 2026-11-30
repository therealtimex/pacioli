/**
 * r23: the browser tab's title while a page shows one document or approval
 * ("Sales invoice SINV-1001 · Pacioli"); the app's own title (index.html's)
 * when no such page is open.
 *
 * ui-verify2 r35: going straight from one titled page to another, the new
 * page sets up before the old one unmounts. So the app's title is read
 * once, when this module loads, never from the page before; and a page
 * gives the title back only while the tab still shows its own, so the old
 * page's unmount can't wipe the new page's title (or a later page's).
 */
import { onUnmounted, watchEffect } from 'vue';

/** The app's own title, as index.html gives it, read once. */
export const APP_TITLE =
  typeof document === 'undefined' ? 'Pacioli' : document.title;

/**
 * One page's hold on a title (pure, for the test): `set` shows its title
 * (null: nothing yet); `release` gives the app's title back, only if the tab
 * still shows this page's.
 */
export function titleHold(doc: { title: string }, appTitle: string) {
  let mine: string | null = null;
  const release = () => {
    if (mine !== null && doc.title === mine) doc.title = appTitle;
    mine = null;
  };
  return {
    set(title: string | null) {
      if (!title) return release();
      mine = `${title} · Pacioli`;
      doc.title = mine;
    },
    release,
  };
}

export function usePageTitle(title: () => string | null): void {
  const hold = titleHold(document, APP_TITLE);
  watchEffect(() => hold.set(title()));
  onUnmounted(hold.release);
}
