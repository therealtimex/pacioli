/**
 * Task ga1 (G3 area 1, issue 131): the Document template's back link goes
 * "where it was opened from" (docs/design.md, Page templates).
 *
 * vue-router keeps the previous address in its history state (`back`). When
 * that address is one of the app's own pages with a title (lib/nav
 * ROUTE_TITLES), the link goes back there, named by that page's title.
 * Another document, an approval, a sign-in or an address from outside the
 * app gives the page's own fallback (its list), or no link.
 *
 * It reads the router's history, never `window.history`, so it works the
 * same under the hash history and in tests' memory history.
 */
import { computed } from 'vue';
import type { ComputedRef } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { RouteLocationRaw, Router } from 'vue-router';
import { ROUTE_TITLES } from './nav';
import { t } from './session';

export type BackLink = { to: RouteLocationRaw; label: string };

/**
 * Pages a document is never "opened from" for its back link: one document
 * or request (their titles are a type, not a place), and sign-in.
 */
const NOT_A_PLACE = new Set([
  'signin',
  'setup-company',
  'document',
  'detail',
  'quote',
  'order',
  'einvoice',
  'lead',
  'price-list',
  'customer-loyalty',
  'till-session',
  'new-journal-entry',
  'new-sales-invoice',
  'new-purchase-invoice',
]);

/** The page this one was opened from, if it is a place to go back to. */
export function openedFrom(router: Router, here: string): BackLink | null {
  const back = (router.options.history.state as { back?: unknown } | null)
    ?.back;
  if (typeof back !== 'string' || !back || back === here) return null;
  let found;
  try {
    found = router.resolve(back);
  } catch {
    return null;
  }
  const name = String(found.name ?? '');
  const key = ROUTE_TITLES[name];
  if (!found.matched.length || !key || NOT_A_PLACE.has(name)) return null;
  return { to: found.fullPath, label: t(key) };
}

/**
 * The back link for a page: where it was opened from, else `fallback`
 * (its list), else none.
 */
export function useBackLink(
  fallback: () => BackLink | null
): ComputedRef<BackLink | null> {
  const router = useRouter();
  const route = useRoute();
  return computed(() => openedFrom(router, route.fullPath) ?? fallback());
}
