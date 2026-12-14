/**
 * Scrollbars hidden until needed (docs/design.md, Scrollbars; the Human,
 * 12-13): the page's own and those of the vertical scroll areas marked
 * `scroll-reveal` show while they scroll. This marks the one scrolling with
 * `data-scrolling` and takes the mark off a moment after it stops, as a
 * Mac with a trackpad does. Hover and focus are CSS (styles.css). Nothing
 * else: no layout, no storage.
 */

/** How long a scrollbar stays after the last scroll, in ms. */
export const SHOW_MS = 1000;

interface Marked {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  classList?: { contains(name: string): boolean };
}
interface ScrollDoc {
  documentElement: Marked;
  body?: unknown;
  addEventListener(
    type: 'scroll',
    fn: (e: { target: unknown }) => void,
    opts: { capture: boolean; passive: boolean }
  ): void;
  removeEventListener(
    type: 'scroll',
    fn: (e: { target: unknown }) => void,
    capture: boolean
  ): void;
}
interface Timers {
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

/**
 * Watch every scroll in `doc` (scroll events don't bubble, so on capture).
 * The page's scroll marks <html>; an element's marks it if it is
 * `scroll-reveal`; any other (a table that scrolls sideways keeps its
 * scrollbar) is left alone. Returns a function that stops watching and
 * takes every mark off.
 */
export function watchScrolling(
  doc: ScrollDoc = document as unknown as ScrollDoc,
  timers: Timers = window as unknown as Timers
): () => void {
  const root = doc.documentElement;
  const pending = new Map<Marked, number>();
  const which = (target: unknown): Marked | null => {
    if (target === doc || target === root || target === doc.body) return root;
    const el = target as Marked | null;
    return el?.classList?.contains('scroll-reveal') ? el : null;
  };
  const onScroll = (e: { target: unknown }) => {
    const el = which(e.target);
    if (!el) return;
    el.setAttribute('data-scrolling', '');
    const before = pending.get(el);
    if (before !== undefined) timers.clearTimeout(before);
    pending.set(
      el,
      timers.setTimeout(() => {
        el.removeAttribute('data-scrolling');
        pending.delete(el);
      }, SHOW_MS)
    );
  };
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => {
    doc.removeEventListener('scroll', onScroll, true);
    for (const [el, id] of pending) {
      timers.clearTimeout(id);
      el.removeAttribute('data-scrolling');
    }
    pending.clear();
  };
}
