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

/**
 * S4-1 (ui r91 U1): what the tab shows under any page's own title, per
 * document: the route's name for its page and the company (App.vue sets
 * them). Without one (the tests' documents), the app's title as loaded.
 */
interface TitleBase {
  route: string | null;
  company: string | null;
}
const bases = new WeakMap<object, TitleBase>();

/** Which page's hold shows its title on each tab (r24: a token, not the text). */
const owners = new WeakMap<object, { me: symbol; title: string }>();

/** "Page · Company · Pacioli"; without a company, "Page · Pacioli". */
export function composeTitle(title: string, company: string | null): string {
  return company ? `${title} · ${company} · Pacioli` : `${title} · Pacioli`;
}

function fallback(doc: object, appTitle: string): string {
  const base = bases.get(doc);
  return base?.route ? composeTitle(base.route, base.company) : appTitle;
}

/**
 * One page's hold on a title (pure, for the test): `set` shows its title
 * (null: nothing yet); `release` gives the tab back to the route's title
 * (or the app's), only while this page still owns the tab. r24
 * (verifier-2's r36 note 1): ownership is a token per hold, not the title
 * text, so two pages with the same title can't release each other's.
 */
export function titleHold(doc: { title: string }, appTitle: string) {
  const me = Symbol('page title');
  const release = () => {
    if (owners.get(doc)?.me !== me) return;
    owners.delete(doc);
    doc.title = fallback(doc, appTitle);
  };
  return {
    set(title: string | null) {
      if (!title) return release();
      owners.set(doc, { me, title });
      doc.title = composeTitle(title, bases.get(doc)?.company ?? null);
    },
    release,
  };
}

/**
 * App.vue: the route's page name and the company, shown when no page holds
 * the tab, and the company added to a page's own title.
 */
export function setTitleBase(
  doc: { title: string },
  appTitle: string,
  route: string | null,
  company: string | null
): void {
  bases.set(doc, { route, company });
  const held = owners.get(doc);
  doc.title = held
    ? composeTitle(held.title, company)
    : fallback(doc, appTitle);
}

export function usePageTitle(title: () => string | null): void {
  const hold = titleHold(document, APP_TITLE);
  watchEffect(() => hold.set(title()));
  onUnmounted(hold.release);
}
