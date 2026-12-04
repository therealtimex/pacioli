/**
 * The review's design rule (ui r91 U1, #71 S2-6): after navigation, focus
 * goes to the new page's heading (`main h1`), so a keyboard or screen
 * reader user starts at the top of the page they chose, not on a Menu link
 * that is gone. A page still loading gets its heading a moment later, so it
 * is looked for a few times. Focus a page put somewhere on purpose (the
 * till's scan field, a form's first field) is left where it is: only focus
 * on nothing, the body, or the header and navigation moves.
 */
interface FocusTarget {
  focus(opts?: { preventScroll?: boolean }): void;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
}
interface FocusDoc {
  activeElement: unknown;
  body: unknown;
  querySelector(sel: string): unknown;
}

const isTarget = (x: unknown): x is FocusTarget =>
  !!x &&
  typeof (x as FocusTarget).focus === 'function' &&
  typeof (x as FocusTarget).setAttribute === 'function';

/** Whether focus is free to move: nowhere, the body, or the header and nav. */
export function focusIsFree(doc: FocusDoc): boolean {
  const a = doc.activeElement as { closest?(sel: string): unknown } | null;
  if (!a || a === doc.body) return true;
  return typeof a.closest === 'function' && !!a.closest('header, nav');
}

/**
 * Focus the page heading once it's there; `tries` × `wait` ms at most.
 * Resolves true when it focused it.
 */
export async function focusHeading(
  doc: FocusDoc,
  tries = 20,
  wait = 100
): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (!focusIsFree(doc)) return false;
    const h = doc.querySelector('main h1');
    if (isTarget(h)) {
      if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
      h.focus({ preventScroll: true });
      return true;
    }
    await new Promise((r) => setTimeout(r, wait));
  }
  return false;
}
