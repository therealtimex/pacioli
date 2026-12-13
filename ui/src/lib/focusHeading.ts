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

/**
 * #68 (lead r90, Product/UX S3 4): after an action, focus `sel` (the key
 * shown, the button back, the next alert or the page heading). It waits a
 * turn, so the page has re-rendered and a closing dialog has already put
 * focus back on its opener; this then moves it on. Something that isn't a
 * control (a heading, an alert) gets tabindex -1 to take it. Resolves true
 * when it focused something.
 */
export function focusAfter(
  sel: string,
  doc: Pick<FocusDoc, 'querySelector'> = document
): Promise<boolean> {
  return new Promise((resolve) =>
    setTimeout(() => {
      const el = doc.querySelector(sel);
      if (!isTarget(el)) return resolve(false);
      const tag = String((el as { tagName?: string }).tagName ?? '');
      if (
        !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/i.test(tag) &&
        !el.hasAttribute('tabindex')
      )
        el.setAttribute('tabindex', '-1');
      el.focus();
      resolve(true);
    }, 0)
  );
}

/**
 * G3 (ga1 follow-up 3): after an action re-renders the place focus was in
 * (Try again in a StateBlock, a step back to a page that stays on screen),
 * focus `sel` a turn later, as focusAfter does, but only while focus is
 * still where the action left it:
 * - inside `from`, a selector for that place (the StateBlock, the back
 *   link);
 * - or on nothing, because the control that had it was taken away while
 *   the part loaded.
 *
 * Focus the person has put somewhere else meanwhile stays where they put
 * it. A heading or a region gets tabindex -1 to take focus.
 * `preventScroll` keeps the page where it is: a step back keeps its place.
 * Resolves true when it focused something.
 */
export function focusAfterIfStill(
  sel: string,
  from: string,
  opts: { preventScroll?: boolean } = {},
  doc?: FocusDoc
): Promise<boolean> {
  const d = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!d) return Promise.resolve(false);
  return new Promise((resolve) =>
    setTimeout(() => {
      const a = d.activeElement as {
        closest?(s: string): unknown;
      } | null;
      const still =
        !a ||
        a === d.body ||
        (typeof a.closest === 'function' && !!a.closest(from));
      const el = d.querySelector(sel);
      if (!still || !isTarget(el)) return resolve(false);
      const tag = String((el as { tagName?: string }).tagName ?? '');
      if (
        !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/i.test(tag) &&
        !el.hasAttribute('tabindex')
      )
        el.setAttribute('tabindex', '-1');
      el.focus(opts.preventScroll ? { preventScroll: true } : undefined);
      resolve(true);
    }, 0)
  );
}
