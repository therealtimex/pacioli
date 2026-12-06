/**
 * Loading state for a page: data, error message, loading flag, reload.
 *
 * The data shown is always the answer to the latest request: a new load
 * clears what the previous one showed (so a document that is not found never
 * leaves the last document on screen under the new name), and an answer to
 * an earlier request that arrives late is dropped. A till wait stays
 * mounted while rereading the same source; pages whose source can change
 * pass its key so a different document never shows the previous wait.
 */
import { ref } from 'vue';
import type { Ref } from 'vue';
import { handleError } from './useApi';
import { tillWaitOf } from './tillWait';
import type { TillWait } from './tillWait';

export function useLoad<T>(fn: () => Promise<T>, source?: () => unknown) {
  const data = ref<T | null>(null) as Ref<T | null>;
  const error = ref('');
  /** #79: a till's refusal (a wait, shown with Try again), else null. */
  const wait = ref<TillWait | null>(null);
  const loading = ref(false);
  let latest = 0;
  let previousSource: unknown;
  async function load() {
    const seq = ++latest;
    const currentSource = source?.();
    loading.value = true;
    error.value = '';
    // #80: a reread keeps the alert mounted until an answer replaces it.
    // A different document must never inherit the previous one's wait.
    if (currentSource !== previousSource) wait.value = null;
    previousSource = currentSource;
    data.value = null;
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
