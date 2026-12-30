/**
 * Task ga1 (G3 area 1, issue 131): the Document template's back link goes
 * "where it was opened from" (docs/design.md, Page templates).
 *
 * vue-router keeps the previous address in its history state (`back`). When
 * that address is one of the app's own pages, the link goes back there,
 * named by that page's title (lib/nav routeTitleKey), or, for one record, by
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
import { routeTitleKey } from './nav';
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
  // Task ga2 (issue 144): a lead's page is a place to go back to, named by
  // the lead (a contact opened from its customer link).
  lead: (p) => p.name,
  // Task ga6 (issue 163, Product/UX ga6 Q1): a price list by its name, and
  // a customer's loyalty points by the customer, as their headers say.
  'price-list': (p) => p.name,
  // Issue 403: the entry, bill or approval opened from it goes back to it.
  'customs-declaration': (p) => t('customs.back', { name: p.name }),
  'customer-loyalty': (p) => t('loyalty.customerTitle', { party: p.party }),
  // Task ga5 (G3 area 4, issue 160): a till session is a place to go back
  // to, named as its page is ("Till session TILL-0001"), so an invoice
  // opened from it goes back to it.
  'till-session': (p) => t('till.session.title', { session: p.name }),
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
  'new-journal-entry',
  'new-sales-invoice',
  'new-purchase-invoice',
  'new-payment',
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
  const key = routeTitleKey(name);
  return key ? { to: found.fullPath, label: t(key) } : null;
}

/**
 * The back link for a page: where it was opened from, else `fallback`
 * (its list), else none. PageHeader does the rest: when the link goes to
 * the page before this one in the history it steps back there
 * (`router.back()`), never pushes (Product/UX ga1 as-built S2-1; lifted
 * into PageHeader by G3, ga1 follow-up 3).
 */
export function useBackLink(fallback: () => BackLink | null): {
  back: ComputedRef<BackLink | null>;
} {
  const router = useRouter();
  const route = useRoute();
  const from = computed(() => openedFrom(router, route.fullPath));
  return { back: computed(() => from.value ?? fallback()) };
}
