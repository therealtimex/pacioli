/** The page's period from the route query, defaulting to the fiscal year. */
import { computed } from 'vue';
import type { ComputedRef } from 'vue';
import { useRoute } from 'vue-router';
import { session } from './session';
import { defaultPeriod, periodFrom } from './views';
import { today } from './format';

/**
 * ui r143 (verifier-2 ui-verify2 r99, Product/UX r142): a computed value
 * that stays the same object while its values are the same. A page's period
 * is recomputed whenever what it reads changes: the company's zone (for
 * today) and its fiscal year arrive after the page is made, on reload and
 * just after sign-in. Each time it was a new object with the same dates,
 * so a page watching it read the same period again (three reads on open,
 * in #95's read log). Values are compared as JSON: plain data only.
 */
export function steady<T>(get: () => T): ComputedRef<T> {
  let last: { value: T; key: string } | null = null;
  return computed(() => {
    const value = get();
    const key = JSON.stringify(value);
    if (last && last.key === key) return last.value;
    last = { value, key };
    return value;
  });
}

export function usePeriod() {
  const route = useRoute();
  return steady(() =>
    periodFrom(route.query, defaultPeriod(session.companyView, today()))
  );
}
