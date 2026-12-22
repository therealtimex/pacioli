/**
 * Task fa6 (Product/UX answer 1, point 2): whether the person has done
 * something else since they pressed a control, so an answer that comes later
 * doesn't pull the page back. A key, a press, a scroll by wheel or touch
 * anywhere but on that control (`from`, a selector: a second press on it
 * isn't moving on, a key that scrolls the page from it is) calls `moved` once. Returns the stop.
 */
interface Seen {
  type?: string;
  key?: string;
  target?: unknown;
}
interface Doc {
  addEventListener?(type: string, fn: (e: Seen) => void, opts?: unknown): void;
  removeEventListener?(
    type: string,
    fn: (e: Seen) => void,
    opts?: unknown
  ): void;
}
export const MOVES = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;

export function onMovedOn(
  from: string,
  moved: () => void,
  doc: Doc | null = typeof document === 'undefined'
    ? null
    : (document as unknown as Doc)
): () => void {
  const opts = { capture: true, passive: true };
  const stop = () => {
    for (const x of MOVES) doc?.removeEventListener?.(x, seen, opts);
  };
  const seen = (e: Seen) => {
    const el = e.target as { closest?(s: string): unknown } | null;
    // Another key there (Page Down, Tab) is moving on; a press of it isn't.
    const presses = e.type !== 'keydown' || /^(Enter| )$/.test(e.key ?? '');
    if (presses && typeof el?.closest === 'function' && el.closest(from))
      return;
    stop();
    moved();
  };
  for (const x of MOVES) doc?.addEventListener?.(x, seen, opts);
  return stop;
}
