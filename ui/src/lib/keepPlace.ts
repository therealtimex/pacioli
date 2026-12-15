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
 * Focus is App.vue's: the heading, taken without scrolling
 * (lib/focusHeading), so the place and the heading go together.
 */
import type { RouterScrollBehavior } from 'vue-router';

/** Route names whose pages put their own place back after Back. */
export const OWN_PLACE: ReadonlySet<string> = new Set([
  'list',
  'gst-f5-return',
]);
/** How long Back waits for the page to be tall enough, in ms. */
export const WAIT_MS = 3000;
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

/** The person's own moves: any of these ends the wait. */
const INPUTS = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;

/**
 * The router's scrollBehavior over `win`. Each call starts a new wait and
 * ends the one before (another navigation). Resolves `false` always: the
 * scrolling is its own, so a wait the next navigation ended never scrolls.
 */
export function keepPlace(
  getWin: () => PlaceWindow | null = () =>
    typeof window === 'undefined' ? null : (window as unknown as PlaceWindow)
): RouterScrollBehavior {
  let stop: (() => void) | null = null;
  return (to, from, saved) => {
    stop?.();
    stop = null;
    const win = getWin();
    if (!win) return false;
    if (!saved) {
      if (to.path !== from.path) win.scrollTo(0, 0);
      return false;
    }
    win.scrollTo(0, 0);
    const y = Math.max(0, Math.round(saved.top ?? 0));
    if (!y || OWN_PLACE.has(String(to.name ?? ''))) return false;
    stop = wait(win, y);
    return false;
  };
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
