/**
 * Task ga1 (G3 area 1, issue 131): the Document template's back link goes
 * "where it was opened from" (docs/design.md, Page templates).
 *
 * vue-router keeps the previous address in its history state (`back`). When
 * that address is one of the app's own pages, the link goes back there,
 * named by that page's title (lib/nav ROUTE_TITLES), or, for one record, by
 * the record ("APR-0098", "Sales invoice SINV-1036"). A sign-in, a form or
 * an address from outside the app gives the page's own fallback (its
 * list), or no link.
 *
 * It reads the router's history, never `window.history`, so it works the
 * same under the hash history and in tests' memory history.
 */
import { computed } from 'vue';
import type { ComputedRef } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { RouteLocationRaw, Router } from 'vue-router';
import { documentTypeName } from './docTypes';
import { ROUTE_TITLES } from './nav';
import { t } from './session';

export type BackLink = { to: RouteLocationRaw; label: string };

/**
 * Product/UX ga1 S2-1: a page showing one record is named by that record,
 * as its own PageHeader names it, never by its list's title ("← Approvals"
 * going to APR-0098 misleads). An order is its number alone (lead Q3: the
 * address doesn't say its side).
 */
const RECORD_TITLES: Record<string, (p: Record<string, string>) => string> = {
  detail: (p) => p.id,
  // Product/UX ga1 as-built S3-1: an invoice's address can't say whether
  // it is a credit note, so an invoice is its number alone.
  document: (p) =>
    NUMBER_ONLY.has(p.schemaName)
      ? p.name
      : `${documentTypeName(t, p.schemaName)} ${p.name}`,
  quote: (p) => `${t('quotes.heading')} ${p.name}`,
  order: (p) => p.name,
  einvoice: (p) => `${t('einv.heading')} ${p.invoice}`,
};

/**
 * Documents whose type the address can't tell for sure (a sales or
 * purchase invoice may be a credit or debit note): named by number alone,
 * here and in their page's title while it loads.
 */
export const NUMBER_ONLY = new Set(['SalesInvoice', 'PurchaseInvoice']);

/**
 * Pages never gone back to by this link: sign-in, the forms, and records
 * with no title of their own here.
 */
const NOT_A_PLACE = new Set([
  'signin',
  'setup-company',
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
  if (!found.matched.length || NOT_A_PLACE.has(name)) return null;
  const record = RECORD_TITLES[name];
  if (record) {
    const params = Object.fromEntries(
      Object.entries(found.params).map(([k, v]) => [
        k,
        Array.isArray(v) ? v.join('/') : String(v),
      ])
    );
    return { to: found.fullPath, label: record(params) };
  }
  const key = ROUTE_TITLES[name];
  return key ? { to: found.fullPath, label: t(key) } : null;
}

/**
 * The back link for a page: where it was opened from, else `fallback`
 * (its list), else none.
 *
 * Product/UX ga1 as-built S2-1: going back to where the page was opened
 * from is a step back in the history (`router.back()`), never a new page:
 * a push would make the two pages each other's "back" and drop the inbox
 * from the chain. `backClick` goes on the page's `main` (click, capture
 * phase): on the back link, while it is the page it was opened from, it
 * stops the link's own navigation and steps back. The link keeps its href
 * (a new tab still opens it). A fallback link is an ordinary link.
 */
export function useBackLink(fallback: () => BackLink | null): {
  back: ComputedRef<BackLink | null>;
  backClick: (e: Event) => void;
} {
  const router = useRouter();
  const route = useRoute();
  const from = computed(() => openedFrom(router, route.fullPath));
  const back = computed(() => from.value ?? fallback());
  function backClick(e: Event) {
    const target = e.target as { closest?: (s: string) => unknown } | null;
    if (!from.value || !target?.closest?.('[data-test="page-back"]')) return;
    const m = e as MouseEvent;
    // A new tab or window: the browser's own, as any link.
    if (m.metaKey || m.ctrlKey || m.shiftKey || m.altKey || m.button > 0)
      return;
    e.preventDefault();
    router.back();
  }
  return { back, backClick };
}
