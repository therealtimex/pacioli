/**
 * Issue 284: a page with figures that is left open shows what the books said
 * when it was read, while the agent goes on posting. So every load of such a
 * page (useLoad puts itself here) is read again when the person comes back to
 * its tab or window: all together, and shown together.
 *
 * Only the tab in front reads, 15 seconds after its last read at the
 * earliest. Never while the person has something open on the page: a
 * question, a field they are in or have changed, or lines they unfolded. The
 * page then stays as it is, until they come back with nothing open. A form
 * that was saved isn't open any more.
 *
 * While the person looks at it, the page only says that its figures may be old
 * (lib/oldFigures.ts); `readNow` is what they press then.
 */
import { getCurrentInstance, inject, onScopeDispose, ref, watch } from 'vue';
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
  ...['changed-invoices', 'open-amounts', 'control-findings'],
  // Customers, suppliers and stock
  ...['party-statement', 'overdue', 'collections', 'collections-party'],
  ...['quotes', 'quote', 'orders', 'order', 'customer-loyalty'],
  ...['stock-balance', 'stock-ledger', 'stock-tie', 'stock-trace'],
  ...['received-not-billed', 'donors', 'restrictions', 'units'],
  ...['unit-ledger', 'assessments', 'delinquent-units', 'coop-members'],
  // Taxes
  ...['vat', 'purchase-vat', 'vat-return', 'gst-register', 'gst-f5-return'],
  ...['customs', 'customs-declaration'],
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
 * the agent's key, an e-invoice, the statutory forms), rates being typed, and
 * a payment being entered.
 */
export const STAYS: ReadonlySet<string> = new Set([
  ...['device', 'companies', 'agent-key', 'credentials', 'approval-rules'],
  ...['passkeys', 'till-sessions', 'till-session'],
  // Issue 253: what it loads fills in a form; it looks again when it saves.
  ...['new-payment'],
  // Issue 414: the number the owner compares must not change under them.
  ...['confirm-approver'],
  ...['activity', 'csv-imports', 'contacts', 'lead', 'tax-templates'],
  ...['loyalty', 'pricing', 'prices', 'price-list', 'vnd-rates'],
  ...['einvoices', 'einvoice', 'statutory-forms', 'shareholders', 'partners'],
]);

/** Looks by itself on a return; what may be old there is the form shown. */
const FORMS = 'statutory-forms';
/** Whether a page of this name can say that its figures are old. */
export const hasFigures = (name: unknown): boolean =>
  READ_AGAIN.has(String(name)) || name === FORMS;
/** These show documents that aren't posted, too. */
export const SHOWS_DRAFTS: ReadonlySet<string> = new Set([
  ...['home', 'document', 'bank', 'card-clearing', 'month-end', 'collections'],
  ...['recurring-open', 'quotes', 'quote', 'orders', 'order'],
  ...['received-not-billed', 'restrictions', 'assessments'],
  ...['gst-f5-return', 'income-distribution'],
]);

interface Shown {
  /** What the page shows of this load; null before its first answer. */
  shown: () => unknown;
  loading: () => boolean;
  again: Read;
  /** Of the books when it was read (lib/booksMark.ts); not where a load beside
   * it, read at the same time, has them. */
  marks?: () => ReadonlySet<string>;
  /** Only its marks count here; the page reads it again by itself. */
  figures?: boolean;
}
const loads = new Set<Shown>();
let last = 0;
/** The look under way; one that a page left behind doesn't hold up the next. */
let looking: object | null = null;
/** The page that the loads are of. */
let on: { route: unknown; name: unknown } | null = null;
export const pageOpened = () => on;
/** Counts the reads of the page. */
export const pageReads = ref(0);
export const openMarks = () => ({
  marks: [...loads].flatMap((x) =>
    x.shown() === null ? [] : [...(x.marks?.() ?? [])]
  ),
  drafts: SHOWS_DRAFTS.has(String(on?.name)),
  loading: [...loads].some((x) => x.loading()),
});

const TYPED =
  'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])';
const QUESTION = '[role="dialog"], [role="alertdialog"]';
const isTyped = (x: Element | null) => Boolean(x?.matches?.(TYPED));
const rawOf = (x: Element) => (x as HTMLInputElement).value ?? '';
const valueOf = (x: Element) => rawOf(x).trim();
/** Fields the person changed, and folds they pressed. */
const changed = new Set<Element>();
const folds = new Set<Element>();
const fields = () => [...document.querySelectorAll('input, select, textarea')];
/** What stood in a field when the person came into it. */
let stood = new WeakMap<Element, string>();
/** What stood in a field when they left it, and the one they are in. */
let leftAt = new WeakMap<Element, string>();
let inside: Element | null = null;
/**
 * What they sent: a form, or the fields beside a button that is in none. Its
 * fields, until one is changed again; `asked`: the form was submitted, so its
 * new address asks for all of them.
 */
let sent: { scope: Element; fields: Set<Element>; asked: boolean } | null =
  null;
/** The fields there were before they pressed anything; null: nothing yet. */
let before: Set<Element> | null = null;
/** The field they stood in when the page took its new address. */
let settled: Element | null = null;

const isOpenFold = (x: Element) =>
  x.isConnected &&
  (x.getAttribute('aria-expanded') === 'true' ||
    Boolean(x.closest('summary')?.closest('details')?.open));

/** Whether they typed or chose something that isn't saved or asked for. */
export function hasTyped(): boolean {
  for (const x of changed)
    if (!x.isConnected || (isTyped(x) && stood.get(x) === rawOf(x)))
      changed.delete(x);
  return changed.size > 0;
}
/** Whether the person has something open here that has to stay as it is. */
export function isInUse(): boolean {
  if (isAsking()) return true;
  const at = document.activeElement;
  return (
    hasTyped() ||
    [...folds].some(isOpenFold) ||
    // A form they opened, also with nothing filled in yet.
    (before !== null && fields().some((x) => !before?.has(x))) ||
    (at !== settled && isTyped(at))
  );
}

// Not `change`: that comes once more when a field is left, or on Enter, when
// its value is asked for already.
function onChange(e: Event) {
  if (e.target) {
    changed.add(e.target as Element);
    sent?.fields.delete(e.target as Element);
  }
  settled = null;
}
function onEnter(e: Event) {
  const at = e.target as Element | null;
  // A date field says it is entered once more when its value is set, before
  // it says that it changed: it is what it was before that.
  const again = at !== null && (at === inside || leftAt.get(at) === rawOf(at));
  inside = at;
  if (!at || !isTyped(at) || changed.has(at)) return;
  if (!again || !stood.has(at)) stood.set(at, rawOf(at));
}
function onLeave(e: Event) {
  const at = e.target as Element | null;
  if (at && isTyped(at)) leftAt.set(at, rawOf(at));
  inside = null;
}
function onSubmit(e: Event) {
  const form = e.target as Element | null;
  sent = form && {
    scope: form,
    fields: new Set(fields().filter((x) => x.closest('form') === form)),
    asked: true,
  };
}
/** What a button sends: its form, or else the fields nearest to it. */
function sentBy(button: Element): typeof sent {
  const form = button.closest('form');
  const free = fields().filter((x) => x.closest('form') === form);
  let scope: Element | null = form ?? button.parentElement;
  while (scope && !form && !free.some((x) => scope?.contains(x)))
    scope = scope.parentElement;
  return (
    scope && {
      scope,
      fields: new Set(free.filter((x) => scope?.contains(x))),
      asked: false,
    }
  );
}
/** What was sent is saved, or asked for: nothing is open in those fields. */
function forgetSent() {
  if (!sent) return;
  for (const x of sent.fields) {
    changed.delete(x);
    stood.set(x, rawOf(x));
  }
  const at = document.activeElement;
  if (at && sent.fields.has(at)) settled = at;
  sent = null;
}
/** Pacioli took a change (lib/useApi.ts): the form that was sent is saved. */
export const formSaved = () => forgetSent();
function onPress(e: Event) {
  before ??= new Set(fields());
  const at = e.target as Element | null;
  // It sends nothing of the page.
  if (at?.closest?.('[data-read-again]')) return;
  if (isTyped(at)) settled = null;
  const fold = at?.closest?.('summary, [aria-expanded]');
  if (fold) folds.add(fold);
  // The question that it asks is part of it. Anything else: it was refused.
  if (at?.closest?.(QUESTION)) return;
  const button = fold ? null : at?.closest?.('button');
  if (button) sent = sentBy(button);
  else if (sent && !sent.scope.contains(at)) sent = null;
}

/**
 * The page has another address: what was chosen or typed is asked for now.
 * Typed words that the address doesn't have belong to something else, which is
 * still open.
 */
function addressChanged(asked: readonly unknown[]) {
  if (sent?.asked) forgetSent();
  const has = new Set(asked.flat().map((x) => String(x).trim()));
  for (const x of changed)
    if (!isTyped(x) || !valueOf(x) || has.has(valueOf(x))) {
      changed.delete(x);
      stood.set(x, rawOf(x));
    }
  before = null;
  const at = document.activeElement;
  settled = at && !changed.has(at) ? at : null;
}

async function look() {
  if (document.visibilityState !== 'visible' || looking) return;
  if (Date.now() - last < NOT_BEFORE_MS || slowAnswer.busy) return;
  if (isInUse() || [...loads].some((x) => x.loading())) return;
  await readAll(
    [...loads].filter((x) => !x.figures),
    isInUse
  );
}
const onReturn = () => void look();

/** Whether Pacioli answered for any of the figures, changed or not. */
async function readAll(all: Shown[], isOpen: () => boolean): Promise<boolean> {
  const mine = (looking = {});
  try {
    const answers = await Promise.all(
      all
        .filter((x) => x.shown() !== null)
        .map(async (x) => ({
          x,
          was: x.shown(),
          figures: Boolean(x.marks?.().size),
          show: await x.again(),
        }))
    );
    const answered = answers.some((a) => a.figures && a.show !== false);
    if (looking !== mine || isOpen()) return answered;
    for (const { x, was, show } of answers)
      if (show && loads.has(x) && x.shown() === was) show();
    before = null;
    return answered;
  } finally {
    if (looking === mine) {
      last = Date.now();
      looking = null;
      pageReads.value++;
    }
  }
}
/** The person asks for it: all of the page, now. What they typed stays. */
export const readNow = () => readAll([...loads], hasTyped);

/**
 * The page has just read: the next look is 15 seconds away. Read once more
 * (after a save, say), it may have other rows, with fields of their own.
 */
export function justRead(isReload: boolean) {
  last = Date.now();
  if (isReload) before = null;
  pageReads.value++;
}

const listen = (on: 'addEventListener' | 'removeEventListener') => {
  document[on]('visibilitychange', onReturn);
  document[on]('input', onChange, true);
  document[on]('click', onPress, true);
  document[on]('focusin', onEnter, true);
  document[on]('focusout', onLeave, true);
  document[on]('submit', onSubmit, true);
  if (typeof window !== 'undefined') window[on]?.('focus', onReturn);
};

/** In a page's (or its part's) setup: this is read again on a return. */
export function usePageLook(load: Shown) {
  const route = getCurrentInstance() ? inject(routeLocationKey, null) : null;
  if (!route) return;
  if (
    load.figures ? !hasFigures(route.name) : !READ_AGAIN.has(String(route.name))
  )
    return;
  if (typeof document === 'undefined') return;
  if (!loads.size || on?.route !== route || on.name !== route.name) {
    on = { route, name: route.name };
    loads.clear();
    looking = null;
    justRead(true);
    changed.clear();
    folds.clear();
    settled = null;
    stood = new WeakMap();
    leftAt = new WeakMap();
    inside = null;
    sent = null;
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
