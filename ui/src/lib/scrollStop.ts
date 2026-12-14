/**
 * task set3 P3b v2 (Product/UX P3b S4-2): a table's scroll box is a Tab stop
 * only while it scrolls sideways; a box that fits adds no stop that does
 * nothing. Its size, and its table's, are watched (rows come and go).
 *
 * Without a ResizeObserver, or before the box is measured, it stays a stop:
 * a box that scrolls must be reachable by keyboard.
 */
import { onScopeDispose, ref, watch } from 'vue';
import type { Ref } from 'vue';

export function useScrollStop(box: {
  readonly value: HTMLElement | null;
}): Ref<boolean> {
  const stop = ref(true);
  let ro: ResizeObserver | null = null;
  const done = () => {
    ro?.disconnect();
    ro = null;
  };
  watch(
    () => box.value,
    (el) => {
      done();
      stop.value = true;
      if (
        !el ||
        typeof ResizeObserver === 'undefined' ||
        typeof el.scrollWidth !== 'number'
      )
        return;
      const measure = () => {
        stop.value = el.scrollWidth > el.clientWidth + 1;
      };
      ro = new ResizeObserver(measure);
      ro.observe(el);
      if (el.firstElementChild) ro.observe(el.firstElementChild);
      measure();
    },
    { immediate: true, flush: 'post' }
  );
  onScopeDispose(done);
  return stop;
}
