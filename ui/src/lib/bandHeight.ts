import { onBeforeUnmount, shallowRef, watch } from 'vue';

/**
 * A band held at the window's edge: how high it is now, in the CSS variable
 * `name` (theme.css), so what else is held there and the page itself make room.
 */
export function useBandHeight(name: '--copy-band' | '--busy-band') {
  const band = shallowRef<HTMLElement | null>(null);
  let sizes: ResizeObserver | undefined;
  const setHeight = (px: number) =>
    globalThis.document?.documentElement?.style?.setProperty(name, `${px}px`);
  watch(band, () => {
    const el = band.value;
    sizes?.disconnect();
    setHeight(el?.offsetHeight ?? 0);
    if (!el || typeof ResizeObserver === 'undefined') return;
    sizes = new ResizeObserver(() => setHeight(el.offsetHeight));
    sizes.observe(el);
  });
  onBeforeUnmount(() => {
    sizes?.disconnect();
    setHeight(0);
  });
  return band;
}
