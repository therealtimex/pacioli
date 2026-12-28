/**
 * Issue 284: a page with figures that is left open shows what the books said
 * when it was read, while the agent goes on posting. So every load of such a
 * page (useLoad puts itself here) is read again when the person comes back to
 * its tab or window: all together, and shown together.
 *
 * Only the tab in front reads, 15 seconds after its last read at the
 * earliest. Never while the person has something open on the page: a
 * question, a field they are in or have changed, or lines they unfolded. The
 * page then stays as it is, until they come back with nothing open.
 */
import { getCurrentInstance, inject, onScopeDispose, watch } from 'vue';
import { routeLocationKey } from 'vue-router';
import { isAsking, NOT_BEFORE_MS } from './lookAgain';
import type { Read } from './lookAgain';
import { slowAnswer } from './slowAnswer';

/** The pages with figures, by route name. */
export const READ_AGAIN: ReadonlySet<string> = new Set([
  // Home, the statements and the books
  ...['home', 'trial-balance', 'profit-and-loss', 'balance-sheet'],
  ...['general-ledger', 'ledger', 'cash-flow', 'changes-in-equity', 'why'],
  ...['accounting-books', 'document', 'bank', 'card-clearing', 'month-end'],
  ...['fixed-assets', 'schedules', 'group-accounts', 'dimensions'],
  ...['budgets', 'project-comparison', 'note-totals', 'recurring-open'],
  ...['changed-invoices', 'control-findings'],
  // Customers, suppliers and stock
  ...['party-statement', 'overdue', 'collections', 'collections-party'],
  ...['quotes', 'quote', 'orders', 'order', 'customer-loyalty'],
  ...['stock-balance', 'stock-ledger', 'stock-tie', 'stock-trace'],
  ...['received-not-billed', 'donors', 'restrictions', 'units'],
  ...['unit-ledger', 'assessments', 'delinquent-units', 'coop-members'],
  // Taxes
  ...['vat', 'purchase-vat', 'vat-return', 'gst-register', 'gst-f5-return'],
  ...['pit-return', 'cit-quarters', 'cit-return', 'household'],
  ...['household-methods', 'revenue-tax', 'cooperative-revenue-tax'],
  ...['landlord', 'member-business', 'income-distribution', 'payroll-taxes'],
  ...['contractor-return', 'contractor-tax', 'related-parties'],
  ...['related-year', 'form-1099', 'schedule-c', 'form-1120', 'form-1120-s'],
  ...['form-1065', 'foundation'],
]);

/**
 * Pages that load and stay as they are: sign-ins, settings and lists without
 * figures, the till (a sale is under way), what looks by itself (the device,
 * the agent's key, an e-invoice, the statutory forms), and rates being typed.
 */
export const STAYS: ReadonlySet<string> = new Set([
  ...['device', 'companies', 'agent-key', 'credentials', 'approval-rules'],
  ...['passkeys', 'till-cashiers', 'till-sessions', 'till-session'],
  ...['activity', 'csv-imports', 'contacts', 'lead', 'tax-templates'],
  ...['loyalty', 'pricing', 'prices', 'price-list', 'vnd-rates'],
  ...['einvoices', 'einvoice', 'statutory-forms', 'shareholders', 'partners'],
]);

interface Shown {
  /** What the page shows of this load; null before its first answer. */
  shown: () => unknown;
  loading: () => boolean;
  again: Read;
}
const loads = new Set<Shown>();
let last = 0;
/** The look under way; one that a page left behind doesn't hold up the next. */
let looking: object | null = null;
/** The page that the loads are of. */
let on: { route: unknown; name: unknown } | null = null;

const TYPED =
  'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])';
const isTyped = (x: Element | null) => Boolean(x?.matches?.(TYPED));
const valueOf = (x: Element) => (x as HTMLInputElement).value?.trim() ?? '';
/** Fields the person changed, and folds they pressed. */
const changed = new Set<Element>();
const folds = new Set<Element>();
const fields = () => [...document.querySelectorAll('input, select, textarea')];
/** The fields there were before they pressed anything; null: nothing yet. */
let before: Set<Element> | null = null;
/** The field they stood in when the page took its new address. */
let settled: Element | null = null;

const isOpenFold = (x: Element) =>
  x.isConnected &&
  (x.getAttribute('aria-expanded') === 'true' ||
    Boolean(x.closest('summary')?.closest('details')?.open));

/** Whether the person has something open here that has to stay as it is. */
export function isInUse(): boolean {
  if (isAsking()) return true;
  for (const x of changed) if (!x.isConnected) changed.delete(x);
  const at = document.activeElement;
  return (
    changed.size > 0 ||
    [...folds].some(isOpenFold) ||
    // A form they opened, also with nothing filled in yet.
    (before !== null && fields().some((x) => !before?.has(x))) ||
    (at !== settled && isTyped(at))
  );
}

// Not `change`: that comes once more when a field is left, or on Enter, when
// its value is asked for already.
function onChange(e: Event) {
  if (e.target) changed.add(e.target as Element);
  settled = null;
}
function onPress(e: Event) {
  before ??= new Set(fields());
  const at = e.target as Element | null;
  if (isTyped(at)) settled = null;
  const fold = at?.closest?.('summary, [aria-expanded]');
  if (fold) folds.add(fold);
}

/**
 * The page has another address: what was chosen or typed is asked for now.
 * Typed words that the address doesn't have belong to something else, which is
 * still open.
 */
function addressChanged(asked: readonly unknown[]) {
  const has = new Set(asked.flat().map((x) => String(x).trim()));
  for (const x of changed)
    if (!isTyped(x) || !valueOf(x) || has.has(valueOf(x))) changed.delete(x);
  before = null;
  const at = document.activeElement;
  settled = at && !changed.has(at) ? at : null;
}

async function look() {
  if (document.visibilityState !== 'visible' || looking) return;
  if (Date.now() - last < NOT_BEFORE_MS || slowAnswer.busy) return;
  if (isInUse() || [...loads].some((x) => x.loading())) return;
  const mine = (looking = {});
  try {
    const answers = await Promise.all(
      [...loads]
        .filter((x) => x.shown() !== null)
        .map(async (x) => ({ x, was: x.shown(), show: await x.again() }))
    );
    if (looking !== mine || isInUse()) return;
    for (const { x, was, show } of answers)
      if (loads.has(x) && x.shown() === was) show?.();
    before = null;
  } finally {
    if (looking === mine) {
      last = Date.now();
      looking = null;
    }
  }
}
const onReturn = () => void look();

/**
 * The page has just read: the next look is 15 seconds away. Read once more
 * (after a save, say), it may have other rows, with fields of their own.
 */
export function justRead(isReload: boolean) {
  last = Date.now();
  if (isReload) before = null;
}

const listen = (on: 'addEventListener' | 'removeEventListener') => {
  document[on]('visibilitychange', onReturn);
  document[on]('input', onChange, true);
  document[on]('click', onPress, true);
  if (typeof window !== 'undefined') window[on]?.('focus', onReturn);
};

/** In a page's (or its part's) setup: this is read again on a return. */
export function usePageLook(load: Shown) {
  const route = getCurrentInstance() ? inject(routeLocationKey, null) : null;
  if (!route || !READ_AGAIN.has(String(route.name))) return;
  if (typeof document === 'undefined') return;
  if (!loads.size || on?.route !== route || on.name !== route.name) {
    on = { route, name: route.name };
    loads.clear();
    looking = null;
    justRead(true);
    changed.clear();
    folds.clear();
    settled = null;
    listen('addEventListener');
  }
  loads.add(load);
  onScopeDispose(() => {
    if (loads.delete(load) && !loads.size) listen('removeEventListener');
  });
  // Each part of the address by itself: they change one after the other.
  watch(
    [() => route.query, () => route.params],
    ([query, params]) =>
      addressChanged([...Object.values(query), ...Object.values(params)]),
    { flush: 'sync' }
  );
}
