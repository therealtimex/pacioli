/**
 * Task ga2 (G3 area 2, issue 144): a list the page has whole (the view's
 * first 500 or 200), shown 25 a page, the page in the address (`?page=`,
 * lib/paging), so Back lands on the same page.
 *
 * - The page comes from the address; junk or past the end is page 1.
 * - Only the rows shown change with the page: nothing is read again.
 * - A new page moves focus to the list (`focus`, a selector), as area 1's
 *   lists do (Product/UX ga2 S4-1), so a keyboard user starts at its top.
 *
 * A new tab or filter starts again at page 1: the page drops `page` from
 * the address when it sets one (`withoutPage`).
 */
import { computed, watch } from 'vue';
import type { ComputedRef } from 'vue';
import { useRoute } from 'vue-router';
import type { LocationQuery, LocationQueryRaw } from 'vue-router';
import { focusAfter } from './focusHeading';
import { PAGE_SIZE, pageOf, pageRows } from './paging';

export function useListPage<T>(
  rows: () => readonly T[],
  focus: string,
  size = PAGE_SIZE
): {
  page: ComputedRef<number>;
  shown: ComputedRef<T[]>;
  total: ComputedRef<number>;
} {
  const route = useRoute();
  const total = computed(() => rows().length);
  const page = computed(() => pageOf(route.query.page, total.value, size));
  const shown = computed(() => pageRows(rows(), page.value, size));
  watch(
    () => route.query.page,
    (now, before) => {
      if (now !== before && total.value) void focusAfter(focus);
    }
  );
  return { page, shown, total };
}

/** The address's query with `page` dropped: a new tab or filter's page 1. */
export function withoutPage(
  query: LocationQuery | LocationQueryRaw
): LocationQueryRaw {
  const { page: _drop, ...rest } = query;
  void _drop;
  return rest as LocationQueryRaw;
}
