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
 */
import { ref } from 'vue';
import type { Ref } from 'vue';
import { handleError } from './useApi';

export function useLoad<T>(fn: () => Promise<T>) {
  const data = ref<T | null>(null) as Ref<T | null>;
  const error = ref('');
  const loading = ref(false);
  let latest = 0;
  async function load(opts?: { keep?: boolean }) {
    const seq = ++latest;
    loading.value = true;
    error.value = '';
    // Called as an event handler (onMounted(load), @click="load"), opts is
    // not ours: only a literal keep: true keeps.
    if (opts?.keep !== true) data.value = null;
    try {
      const out = await fn();
      if (seq === latest) data.value = out;
    } catch (err) {
      // Always handled (a 401 signs out), shown only for the latest request.
      const message = handleError(err);
      if (seq === latest) error.value = message;
    } finally {
      if (seq === latest) loading.value = false;
    }
  }
  return { data, error, loading, load };
}
