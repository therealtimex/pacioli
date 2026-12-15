/**
 * Task gp3 item 3 (set5 PUX-2 S3-3, ga2 PUX S4-6): Back keeps the place,
 * decided once, in the router's scrollBehavior.
 *
 * Without one, the browser put the place back on Back before the page had
 * loaded: the page was a short loading block then, so the place was cut to
 * the top and stayed there. With one, vue-router keeps the place in the
 * history entry when a page is left (before the next page draws) and hands
 * it back on Back or Forward. Here:
 * - **A step back or forward:** the top at once (not the page left's
 *   place), then, once the page is tall enough to reach the place kept (its
 *   view has loaded), that place. At most WAIT_MS; then as far as it goes.
 * - **It gives way:** the person scrolls, or uses the wheel, touch or a key;
 *   the page moves itself (Settings' `?focus=` row); another navigation
 *   starts. The wait ends there, without a jump.
 * - **A new visit to another page (push or replace to another path):** the
 *   top. Before, the browser kept the page left's place, cut to the new
 *   page's height (Settings at y 900 → Lists at y 108).
 * - **A filter or a page in the address (the same path):** nothing: the
 *   list stays where the owner is.
 * - **Pages that keep their own place** (OWN_PLACE: the approvals list,
 *   lib/inbox inboxKept; the GST F5 return, lib/gstF5 gstF5Kept): only the
 *   top at once, as the browser did; the page does the rest.
 *
 * Focus (task hm6 item 2, gp3 PUX-2 S3): on a new page it's App.vue's,
 * the heading, taken without scrolling (lib/focusHeading). On Back or
 * Forward to another page it goes back to the link or button the owner
 * left from (`leaving` remembers it, before the page changes), once the
 * page has it, without scrolling: so the first Tab goes on from there, not
 * from the top. Only while focus is still free or on the heading, and not
 * once the person has moved; a link that's gone leaves it on the heading.
 */
import type { RouteLocationNormalized, RouterScrollBehavior } from 'vue-router';

/** Route names whose pages put their own place back after Back. */
export const OWN_PLACE: ReadonlySet<string> = new Set([
  'list',
  'gst-f5-return',
]);
/**
 * How long Back waits for the page to be tall enough, in ms. Task hm6
 * (PRODUCTUX-2 S3-2): 15 s, not 3: Home drew 11.8 s after Back from Month
 * end on a rig. Any key, click, wheel or touch ends the wait without a
 * jump, so a late return only takes an owner who hasn't moved back.
 */
export const WAIT_MS = 15000;
/** How often it looks, in ms. */
export const STEP_MS = 50;

/** What keepPlace uses of the window (a stand-in in the specs). */
export interface PlaceWindow {
  readonly scrollY: number;
  readonly innerHeight: number;
  readonly document: {
    readonly documentElement: { readonly scrollHeight: number };
  };
  scrollTo(x: number, y: number): void;
  addEventListener(type: string, fn: () => void, opts?: unknown): void;
  removeEventListener(type: string, fn: () => void, opts?: unknown): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  performance?: { now(): number };
}

/** What `leaving` and the focus on Back use of the document. */
export interface FocusDocument {
  readonly activeElement: unknown;
  readonly body: unknown;
  querySelectorAll(sel: string): ArrayLike<unknown>;
  addEventListener?(
    type: string,
    fn: (e: unknown) => void,
    opts?: unknown
  ): void;
}
/** An element as `leaving` reads it (a stand-in in the specs). */
interface MarkElement {
  readonly tagName: string;
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
  closest(sel: string): unknown;
  focus(opts?: { preventScroll?: boolean }): void;
}

/**
 * The link or button the owner left from: a link by its address and
 * words, a button by its words, and which of the page's same ones it was.
 */
export interface LeftFrom {
  tag: 'a' | 'button';
  href: string | null;
  text: string;
  nth: number;
}

/** The page's own content: the menu and the bar are left out. */
const IN_PAGE = 'main';
/** How many pages' marks are kept (the oldest go first). */
export const MARKS_KEPT = 50;

const isMarkElement = (x: unknown): x is MarkElement =>
  !!x &&
  typeof (x as MarkElement).tagName === 'string' &&
  typeof (x as MarkElement).getAttribute === 'function' &&
  typeof (x as MarkElement).closest === 'function' &&
  typeof (x as MarkElement).focus === 'function';

const words = (el: MarkElement) =>
  (el.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * The link or button `el` is in, else null. One outside the page's content
 * (the menu, the bar) is none of `alike`'s, so it's never a mark.
 */
function control(el: unknown): MarkElement | null {
  if (!isMarkElement(el)) return null;
  const c = el.closest('a[href], button');
  return isMarkElement(c) ? c : null;
}

/** The page's links or buttons like `m` (same tag, address and words). */
function alike(doc: FocusDocument, m: Omit<LeftFrom, 'nth'>): MarkElement[] {
  const sel = m.tag === 'a' ? `${IN_PAGE} a[href]` : `${IN_PAGE} button`;
  return Array.from(doc.querySelectorAll(sel)).filter(
    (x): x is MarkElement =>
      isMarkElement(x) &&
      (m.tag === 'button' || x.getAttribute('href') === m.href) &&
      words(x) === m.text
  );
}

/** `el` as a mark, or null when it isn't a link or button in the page. */
export function markOf(doc: FocusDocument, el: unknown): LeftFrom | null {
  const c = control(el);
  if (!c) return null;
  const tag = c.tagName.toLowerCase() === 'a' ? 'a' : 'button';
  const m = {
    tag,
    href: tag === 'a' ? c.getAttribute('href') : null,
    text: words(c),
  } as const;
  const nth = alike(doc, m).indexOf(c);
  return nth < 0 ? null : { ...m, nth };
}

/** The page's element for `m`, if it's there. */
export function findMark(doc: FocusDocument, m: LeftFrom): MarkElement | null {
  return alike(doc, m)[m.nth] ?? null;
}

/** Focus is free to go back: nowhere, the body, or the page's heading. */
function focusFree(doc: FocusDocument): boolean {
  const a = doc.activeElement;
  if (!a || a === doc.body) return true;
  return isMarkElement(a) && !!a.closest(`${IN_PAGE} h1`);
}

/** The person's own moves: any of these ends the wait. */
const INPUTS = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;

/** The router's scrollBehavior, and what the router calls as a page is left. */
export type KeepPlace = RouterScrollBehavior & {
  /**
   * A router guard (`beforeEach`), before the page changes: remembers the
   * link or button the owner is leaving from, by the page's address.
   */
  leaving(to: RouteLocationNormalized, from: RouteLocationNormalized): void;
};

/**
 * The router's scrollBehavior over `win`. Each call starts a new wait and
 * ends the one before (another navigation). Resolves `false` always: the
 * scrolling is its own, so a wait the next navigation ended never scrolls.
 */
export function keepPlace(
  getWin: () => PlaceWindow | null = () =>
    typeof window === 'undefined' ? null : (window as unknown as PlaceWindow),
  getDoc: () => FocusDocument | null = () =>
    typeof document === 'undefined'
      ? null
      : (document as unknown as FocusDocument)
): KeepPlace {
  let stop: (() => void) | null = null;
  let stopFocus: (() => void) | null = null;
  /** The marks, by the page's full address (newest last). */
  const marks = new Map<string, LeftFrom>();
  /** What was last clicked (Safari doesn't focus a link it clicks). */
  let clicked: unknown = null;
  let watching = false;
  const watchClicks = (doc: FocusDocument) => {
    if (watching || !doc.addEventListener) return;
    watching = true;
    doc.addEventListener(
      'click',
      (e) => {
        clicked = (e as { target?: unknown }).target ?? null;
      },
      { capture: true, passive: true }
    );
    // Verdict v1 S4-6: a key pressed since makes that click old news (the
    // owner may have moved on from the menu). A link opened with Enter is
    // still marked: its click comes after the key.
    doc.addEventListener(
      'keydown',
      () => {
        clicked = null;
      },
      { capture: true, passive: true }
    );
  };
  const behave = ((to, from, saved) => {
    stop?.();
    stop = null;
    stopFocus?.();
    stopFocus = null;
    const win = getWin();
    if (!win) return false;
    const doc = getDoc();
    if (doc) watchClicks(doc);
    if (!saved) {
      if (to.path !== from.path) win.scrollTo(0, 0);
      return false;
    }
    win.scrollTo(0, 0);
    const mark = to.path !== from.path ? marks.get(to.fullPath) : undefined;
    if (doc && mark) stopFocus = refocus(win, doc, mark);
    const y = Math.max(0, Math.round(saved.top ?? 0));
    if (!y || OWN_PLACE.has(String(to.name ?? ''))) return false;
    stop = wait(win, y);
    return false;
  }) as KeepPlace;
  behave.leaving = (to, from) => {
    const doc = getDoc();
    if (!doc) return;
    watchClicks(doc);
    // A filter (the same page) is remembered too: only Back to another
    // page uses a mark.
    const mark = markOf(doc, doc.activeElement) ?? markOf(doc, clicked);
    clicked = null;
    marks.delete(from.fullPath);
    if (!mark) return;
    marks.set(from.fullPath, mark);
    if (marks.size > MARKS_KEPT) {
      const [oldest] = marks.keys();
      marks.delete(oldest);
    }
  };
  return behave;
}

/**
 * Back or Forward: once the page has the link or button the owner left
 * from, focus it without scrolling; at most WAIT_MS. Returns how to end it.
 */
function refocus(
  win: PlaceWindow,
  doc: FocusDocument,
  mark: LeftFrom
): () => void {
  const now = () => win.performance?.now() ?? Date.now();
  const start = now();
  let timer: unknown = null;
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    if (timer !== null) win.clearTimeout(timer);
    for (const t of INPUTS) win.removeEventListener(t, end);
  };
  for (const t of INPUTS) win.addEventListener(t, end, { passive: true });
  const look = () => {
    timer = null;
    if (over) return;
    const el = findMark(doc, mark);
    if (el) {
      if (focusFree(doc)) el.focus({ preventScroll: true });
      return end();
    }
    if (now() - start >= WAIT_MS) return end();
    timer = win.setTimeout(look, STEP_MS);
  };
  // After the page has drawn: the old page's link may still be there now.
  timer = win.setTimeout(look, 0);
  return end;
}

/** Wait for the page to reach `y`, then go there; returns how to end it. */
function wait(win: PlaceWindow, y: number): () => void {
  const now = () => win.performance?.now() ?? Date.now();
  const start = now();
  let timer: unknown = null;
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    if (timer !== null) win.clearTimeout(timer);
    for (const t of INPUTS) win.removeEventListener(t, end);
  };
  for (const t of INPUTS) win.addEventListener(t, end, { passive: true });
  const look = () => {
    timer = null;
    if (over) return;
    // The page moved itself (or the person did, by the scrollbar).
    if (Math.abs(win.scrollY) > 1) return end();
    const room = win.document.documentElement.scrollHeight - win.innerHeight;
    if (room >= y || now() - start >= WAIT_MS) {
      win.scrollTo(0, y);
      return end();
    }
    timer = win.setTimeout(look, STEP_MS);
  };
  look();
  return end;
}
