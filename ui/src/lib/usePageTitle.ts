/**
 * r23: the browser tab's title while a page shows one document or approval
 * ("Sales invoice SINV-1001 · Pacioli"); the page's own title comes back
 * when it closes. `title` gives null while there is nothing to name.
 */
import { onUnmounted, watchEffect } from 'vue';

export function usePageTitle(title: () => string | null): void {
  const before = document.title;
  watchEffect(() => {
    const t = title();
    document.title = t ? `${t} · Pacioli` : before;
  });
  onUnmounted(() => {
    document.title = before;
  });
}
