/**
 * Task ga2 (G3 area 2, issue 144): a list the page has whole (the view's
 * first 500 or 200), shown 25 a page, the page in the address (`?page=`,
 * lib/paging), so Back lands on the same page.
 *
 * - The page comes from the address; junk or past the end is page 1.
 * - Only the rows shown change with the page: nothing is read again.
 * - A new page moves focus to the list (`focus`, a selector), as area 1's
 *   lists do (Product/UX ga2 S4-1), so a keyboard user starts at its top,
 *   and brings the list's top into view (`top`, a selector; the list
 *   itself by default): a plain focus() doesn't scroll a box already partly
 *   on screen, which left the view at the bottom of the new page (Product/UX
 *   ga2 ask 2, S2-1).
 *
 * A new tab or filter starts again at page 1: the page drops `page` from
 * the address when it sets one (`withoutPage`).
 */
import { computed, watch } from 'vue';
import type { ComputedRef } from 'vue';
import { useRoute } from 'vue-router';
import type { LocationQuery, LocationQueryRaw } from 'vue-router';
import { PAGE_SIZE, pageOf, pageRows } from './paging';

/** What toPageTop uses of an element and the document (a fake in specs). */
interface TopEl {
  tagName?: string;
  focus(opts?: { preventScroll?: boolean }): void;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
  scrollIntoView?(opts?: { block?: 'start' }): void;
}
interface TopDoc {
  querySelector(sel: string): unknown;
}
const isEl = (x: unknown): x is TopEl =>
  !!x && typeof (x as TopEl).focus === 'function';

/**
 * A new page: focus the list (`focus`) without scrolling, then scroll
 * `top` (else the list) to the top of the view. Something that isn't a
 * control gets tabindex -1 to take focus. True when it focused the list.
 */
export function toPageTop(focus: string, top: string, doc?: TopDoc): boolean {
  const d =
    doc ?? (typeof document === 'undefined' ? undefined : (document as TopDoc));
  if (!d) return false;
  const el = d.querySelector(focus);
  if (!isEl(el)) return false;
  if (
    !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/i.test(String(el.tagName ?? '')) &&
    !el.hasAttribute('tabindex')
  )
    el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
  const head = d.querySelector(top);
  (isEl(head) ? head : el).scrollIntoView?.({ block: 'start' });
  return true;
}

export function useListPage<T>(
  rows: () => readonly T[],
  focus: string,
  size = PAGE_SIZE,
  top = focus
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
    () => [route.query.page, otherKeys(route.query)] as const,
    ([now, rest], [before, restBefore]) => {
      // Only a new page moves focus (the Pager's Next or Prev). A new
      // search, tab, filter or period drops `page` in the same navigation
      // and leaves focus where it is: in the search box (task ls1,
      // Product/UX ls1 S2-2, S3-3), on the tab, in the date typed (task
      // gp2: PeriodPicker drops `page` itself, while the old rows are
      // still shown). Back to another period is not a new page either.
      if (rest !== restBefore) return;
      // A turn later, so the new page's rows are rendered.
      if (now !== before && total.value)
        setTimeout(() => toPageTop(focus, top), 0);
    }
  );
  return { page, shown, total };
}

/**
 * Product/UX ga2 ask 2 S4-3, as ga1's inbox: Clear removes itself, so focus
 * goes to the first field (`id`), or to the Filters button when the bar's
 * fields are folded (below 640 px of content).
 */
export function focusFirstFilter(id: string): void {
  setTimeout(() => {
    if (typeof document === 'undefined') return;
    const first = document.getElementById?.(id);
    if (first?.offsetParent) first.focus();
    else
      document
        .querySelector?.<HTMLElement>('[data-test="filters-toggle"]')
        ?.focus();
  }, 0);
}

/** Everything in the address but `page`, as one string to compare. */
function otherKeys(query: LocationQuery): string {
  return JSON.stringify(
    Object.entries(withoutPage(query)).sort(([a], [b]) => (a < b ? -1 : 1))
  );
}

/** The address's query with `page` dropped: a new tab or filter's page 1. */
export function withoutPage(
  query: LocationQuery | LocationQueryRaw
): LocationQueryRaw {
  const { page: _drop, ...rest } = query;
  void _drop;
  return rest as LocationQueryRaw;
}
