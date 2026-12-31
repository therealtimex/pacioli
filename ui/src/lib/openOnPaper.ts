import { onBeforeUnmount, onMounted, shallowRef } from 'vue';
import type { ShallowRef } from 'vue';

/**
 * For the `ref` of a `details` element: on paper it stands open, and shuts
 * again after, unless the reader had opened it.
 */
export function openOnPaper(): ShallowRef<HTMLDetailsElement | null> {
  const fold = shallowRef<HTMLDetailsElement | null>(null);
  let shut = false;
  const unfold = () => {
    shut = !!fold.value && !fold.value.open;
    if (shut && fold.value) fold.value.open = true;
  };
  const refold = () => {
    if (shut && fold.value) fold.value.open = false;
    shut = false;
  };
  const win = typeof window === 'undefined' ? null : window;
  onMounted(() => {
    win?.addEventListener?.('beforeprint', unfold);
    win?.addEventListener?.('afterprint', refold);
  });
  onBeforeUnmount(() => {
    win?.removeEventListener?.('beforeprint', unfold);
    win?.removeEventListener?.('afterprint', refold);
  });
  return fold;
}
