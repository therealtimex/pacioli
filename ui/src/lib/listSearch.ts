/**
 * Task ls1 (issue 148): a list's search box (the List template's, in its
 * FilterBar), kept in the address as `?search=`.
 *
 * - The address is the truth: the list reads `search` from it, so Back, a
 *   reload and a link show the same search, and the box shows it.
 * - Typing puts the box's text in the address 400 ms after the last key,
 *   Enter at once (`commit`). A new search drops `page` (page 1).
 * - The page keeps `search` when it changes its own query (`keepSearch`),
 *   so a new tab keeps it.
 * - The box keeps what is typed (Product/UX ls1 S2-2): the address writes
 *   into it only when it changes from outside (Back, a link, Clear), never
 *   when it is the box's own search arriving while more is typed.
 * - The server folds capitals and accents; the page only trims.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { LocationQuery, LocationQueryRaw } from 'vue-router';
import { withoutPage } from './listPage';

/** How long after the last key the search goes in (ms). */
export const SEARCH_DELAY = 400;
/** The server's limit (agent-tools: `search` up to 200 characters). */
export const SEARCH_MAX = 200;

/** How much of a search the nothing-found title repeats (Product/UX ls1 S4-2). */
export const SEARCH_ECHO = 40;

/** The search as the nothing-found title repeats it: at most 40 characters, then "…". */
export function searchEcho(search: string): string {
  const chars = [...search];
  return chars.length > SEARCH_ECHO
    ? `${chars.slice(0, SEARCH_ECHO).join('').trimEnd()}…`
    : search;
}

/**
 * Product/UX ls1 S2-1: what the page's search status line says. The
 * nothing-found title once a read with a search ends with no rows; else
 * nothing (with rows the Pager's count speaks; with no search, nothing
 * to say). The line is always there, outside the aria-busy wrapper, so a
 * change of its words is announced.
 */
export function searchSaid(
  search: string,
  nothingFound: boolean,
  words: (text: string) => string
): string {
  return search && nothingFound ? words(searchEcho(search)) : '';
}

/** The address's search: trimmed, at most SEARCH_MAX; '' for none. */
export function searchOf(query: LocationQuery | LocationQueryRaw): string {
  const raw = Array.isArray(query.search) ? query.search[0] : query.search;
  return typeof raw === 'string' ? raw.trim().slice(0, SEARCH_MAX) : '';
}

/** `query` with this search (none when blank) and without `page`. */
export function withSearch(
  query: LocationQuery | LocationQueryRaw,
  search: string
): LocationQueryRaw {
  const { search: _old, ...rest } = withoutPage(query) as Record<
    string,
    unknown
  >;
  void _old;
  const text = search.trim().slice(0, SEARCH_MAX);
  return { ...(rest as LocationQueryRaw), ...(text ? { search: text } : {}) };
}

/** A page's own query (tab, filter) with the address's search kept. */
export function keepSearch(
  query: LocationQuery | LocationQueryRaw,
  next: LocationQueryRaw
): LocationQueryRaw {
  const search = searchOf(query);
  return { ...next, ...(search ? { search } : {}) };
}

export function useListSearch(delay = SEARCH_DELAY): {
  /** The search the list reads: the address's. */
  search: ComputedRef<string>;
  /** The box's text, as typed. */
  box: Ref<string>;
  /** Put the box's text in the address now (Enter). */
  commit: () => void;
  /** A key in the box: commit after `delay`. */
  typed: () => void;
} {
  const route = useRoute();
  const router = useRouter();
  /**
   * The list's own path. While a row opens, the list may still be mounted:
   * the search keeps its value then, and a timer still due does nothing.
   */
  const listPath = route.path;
  // Read with the route itself (not a watcher later), so a page's watch
  // sees the new search and its dropped page in one change.
  let last = searchOf(route.query);
  const search = computed(() => {
    if (route.path === listPath) last = searchOf(route.query);
    return last;
  });
  const box = ref(last);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  /** The searches the box put in the address, not yet arrived. */
  const own: string[] = [];
  // Back, a link or Clear filters: the box follows the address. The box's
  // own search arriving leaves it alone: more may have been typed since.
  watch(search, (now) => {
    const mine = own.indexOf(now);
    if (mine >= 0) {
      own.splice(0, mine + 1);
      return;
    }
    own.length = 0;
    if (box.value.trim() !== now) {
      stop();
      box.value = now;
    }
  });
  function commit() {
    stop();
    if (route.path !== listPath) return;
    const text = box.value.trim().slice(0, SEARCH_MAX);
    if (text === search.value) return;
    own.push(text);
    void router.replace({ query: withSearch(route.query, text) });
  }
  function typed() {
    stop();
    timer = setTimeout(commit, delay);
  }
  onBeforeUnmount(stop);
  return { search, box, commit, typed };
}
