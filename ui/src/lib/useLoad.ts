/** Loading state for a page: data, error message, loading flag, reload. */
import { ref } from 'vue';
import type { Ref } from 'vue';
import { handleError } from './useApi';

export function useLoad<T>(fn: () => Promise<T>) {
  const data = ref<T | null>(null) as Ref<T | null>;
  const error = ref('');
  const loading = ref(false);
  async function load() {
    loading.value = true;
    error.value = '';
    try {
      data.value = await fn();
    } catch (err) {
      error.value = handleError(err);
    } finally {
      loading.value = false;
    }
  }
  return { data, error, loading, load };
}
