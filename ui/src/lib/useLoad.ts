/**
 * Loading state for a page: data, error message, loading flag, reload.
 *
 * The data shown is always the answer to the latest request: a new load
 * clears what the previous one showed (so a document that is not found never
 * leaves the last document on screen under the new name), and an answer to
 * an earlier request that arrives late is dropped.
 *
 * `load({ keep: true })` reloads the same thing after an action: what's
 * shown stays until the answer comes (tools-verify2 r72: a cleared list
 * unmounted Companies' shown key, and the focus meant for it, while the
 * list reloaded). If the reload fails, the error shows above what was there.
 *
 * #80: a till wait stays mounted while the same source is read again. A
 * page whose document can change (another session's name, say) must pass
 * `source`, its key: without one every load counts as the same source, and
 * a different document would show the previous one's wait until answered.
 * `keep` is about the data, `source` about the wait: they don't interact.
 *
 * ui r142 (verifier-2, ui-verify2 r98): a load runs only while the route is
 * the one the page was made on. Leaving a report page whose period is in
 * the address emptied the query first, so its watcher read once more, for
 * the default period: a read nobody made, in #95's read log. A page that
 * serves several routes (NewInvoice) changes route while mounted, so it
 * must not use useLoad (pinned in testUiR142). Outside a router: no guard.
 */
import { getCurrentInstance, inject, ref } from 'vue';
import { routeLocationKey } from 'vue-router';
import type { Ref } from 'vue';
import { handleError } from './useApi';
import { tillWaitOf } from './tillWait';
import type { TillWait } from './tillWait';

export function useLoad<T>(fn: () => Promise<T>, source?: () => unknown) {
  const data = ref<T | null>(null) as Ref<T | null>;
  const error = ref('');
  /** #79: a till's refusal (a wait, said in the till's words), else null. */
  const wait = ref<TillWait | null>(null);
  const loading = ref(false);
  let latest = 0;
  let previousSource: unknown;
  const route = getCurrentInstance() ? inject(routeLocationKey, null) : null;
  const ownRoute = route?.name;
  async function load(opts?: { keep?: boolean }) {
    if (route && route.name !== ownRoute) return;
    const seq = ++latest;
    const currentSource = source?.();
    loading.value = true;
    error.value = '';
    // #80: a reread keeps the alert mounted until an answer replaces it.
    // A different document must never inherit the previous one's wait.
    if (currentSource !== previousSource) wait.value = null;
    previousSource = currentSource;
    // #68: called as an event handler (onMounted(load), @click="load"), opts
    // is not ours: only a literal keep: true keeps what's shown.
    if (opts?.keep !== true) data.value = null;
    try {
      const out = await fn();
      if (seq === latest) {
        data.value = out;
        wait.value = null;
      }
    } catch (err) {
      // Always handled (a 401 signs out), shown only for the latest request.
      const message = handleError(err);
      const w = tillWaitOf(err);
      if (seq === latest) {
        wait.value = w;
        if (!w) error.value = message;
      }
    } finally {
      if (seq === latest) loading.value = false;
    }
  }
  return { data, error, wait, loading, load };
}
