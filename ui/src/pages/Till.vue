<script setup lang="ts">
/**
 * #21 point of sale, `#/till` (the till routes, lib/till.ts): open a till
 * session with a count of the drawer, then sell.
 *
 * - Owner-run tills only in v1 (lead's decision 3): the page says plainly
 *   that anyone at this screen can approve.
 * - A sale is drafts only (an invoice, its payments and its shipment, made
 *   at once by one request); nothing posts until the session's batch is
 *   approved at closing (rule B).
 * - Keyboard and scanner: the scan field has the focus; a scanner types a
 *   code and Enter. F2 back to the scan field, F4 the total, F8 the sale,
 *   F9 the sale with its receipt printed.
 * - Every total is the server's (POST …/price saves nothing). The page
 *   adds only a count and the change. A total that moved since it was
 *   shown is refused (PRICE_CHANGED): the page prices it again.
 * - #97: the total is live from the first item: each change to the sale is
 *   priced after a short pause, the last request winning; Sale waits for
 *   the current total (never a stale one). Quick cash amounts from the
 *   till's notes; cash first, the other methods one tap away with the
 *   rest; on a phone the total and Sale stay in a bar at the bottom.
 * - The receipt prints tools-dev's PDF (components/till/TillReceipt.vue).
 * - No answer to a send blocks the page ("Not recorded"); Try again sends
 *   the same request under the same key. Nothing is kept in storage.
 *
 * Task ga5 (G3 area 4, issue 160): the List template's header and states;
 * the sell screen keeps its own layout. "Close the till" and "Till
 * sessions" are outline actions on one row under the title (Product/UX ga5
 * S4-1); the first read of the tills in a StateBlock (no till: its empty
 * state); the wait is the page's one stop with its two actions (Q5); the
 * opening's difference and no cash account attentions, "only the cashier
 * sells here" a note. The sales are cards up to 639 px, the zone once in
 * the Time heading (gp3 follow-up 1).
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  addToCart,
  cartBody,
  cartIssues,
  cashTendered,
  customerRefusalText,
  customerRequiredText,
  countBody,
  countTotal,
  countReady,
  countTyped,
  differenceWords,
  magnitude,
  minus,
  parseScan,
  quickCash,
  paymentsBody,
  paymentState,
  plus,
  isZero,
  pricedAddsUp,
  pricedPartShown,
  returnNotFoundText,
  unitLabel,
  scanQuantity,
  sign,
  type CartIssue,
  type CartLine,
  type PricedCart,
  type SaleResult,
  type Till,
  tillLabel,
  type TillItem,
  type TillSale,
  type TillSession,
} from '../lib/till';
import { focusTarget } from '../lib/fctChoices';
import { tillRefusalText, useTillSend } from '../lib/useTillSend';
import { session, t, tn } from '../lib/session';
import { amt, when } from '../lib/format';
import { ApiError } from '../lib/api';
import { currencyDecimals, toUnits, unitsToString } from '../lib/money';
import { api, handleError as baseError, token } from '../lib/useApi';
import { tillWaitOf } from '../lib/tillWait';
import { focusAfter } from '../lib/focusHeading';
import type { TillWait } from '../lib/tillWait';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import Alert from '../components/ui/Alert.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Icon from '../components/ui/Icon.vue';
import Textarea from '../components/ui/Textarea.vue';
import OwnerRunLine from '../components/till/OwnerRunLine.vue';
import CashierMark from '../components/till/CashierMark.vue';
import CountTable from '../components/till/CountTable.vue';
import NotRecorded from '../components/till/NotRecorded.vue';
import SalesList from '../components/till/SalesList.vue';
import ReturnForm from '../components/till/ReturnForm.vue';
import TillReceipt from '../components/till/TillReceipt.vue';
import ReceiptPrint from '../components/till/ReceiptPrint.vue';
import PayFields from '../components/till/PayFields.vue';
import PayBar from '../components/till/PayBar.vue';

/** The core's till refusals in words; anything else as usual. */
const handleError = (err: unknown) =>
  tillRefusalText(err, till.value?.customer) ?? baseError(err);

usePageTitle(() => t('till.title'));

const route = useRoute();
const router = useRouter();
const send = useTillSend();

// ------------------------------------------------------------ the tills
const tills = ref<Till[] | null>(null);
const loadError = ref('');
/**
 * #79 (Product/UX r111 S3): a till's refusal (the owner's session open, or
 * another cashier's) is a wait, in the warn tone with "Try again", which
 * reads the till again: once the session is closed, the cashier is led on
 * to open their own.
 */
const loadWait = ref<TillWait | null>(null);
function loadFailed(err: unknown) {
  const w = tillWaitOf(err);
  loadWait.value = w;
  loadError.value = w ? '' : handleError(err);
}
let latestLoad = 0;
async function loadTills() {
  const seq = ++latestLoad;
  try {
    const rows = (await api.view<{ tills: Till[] }>(token(), 'tills')).tills;
    const picked =
      typeof route.query.till === 'string' && route.query.till
        ? route.query.till
        : rows[0]?.name ?? null;
    const selected = rows.find((x) => x.name === picked);
    let nextSession: TillSession | null = null;
    let nextWait: TillWait | null = null;
    let nextError = '';
    if (selected?.openSession) {
      try {
        nextSession = (
          await api.view<{ session: TillSession }>(
            token(),
            `till-sessions/${encodeURIComponent(selected.openSession)}`
          )
        ).session;
      } catch (err) {
        nextWait = tillWaitOf(err);
        if (!nextWait) nextError = handleError(err);
      }
    }
    // The view and its session are one answer: don't remove the wait
    // between those two reads, or let an earlier till replace a new one.
    if (seq !== latestLoad) return;
    tills.value = rows;
    sess.value = nextSession;
    loadWait.value = nextWait;
    loadError.value = nextError;
  } catch (err) {
    if (seq === latestLoad) loadFailed(err);
  }
}
const retrying = ref(false);
async function tryAgain() {
  if (retrying.value) return;
  retrying.value = true;
  try {
    await loadTills();
  } finally {
    retrying.value = false;
  }
}
/** null: the company's one till (no POS profile set up). */
const tillName = computed(() =>
  typeof route.query.till === 'string' && route.query.till
    ? route.query.till
    : tills.value?.[0]?.name ?? null
);
const till = computed(
  () => tills.value?.find((x) => x.name === tillName.value) ?? null
);
const cur = computed(() => till.value?.currency ?? null);
const closingSession = computed(() => till.value?.waitingSession ?? null);
const pageWait = computed<TillWait | null>(() => {
  const closing = closingSession.value;
  const statusKey =
    closing?.status === 'approved'
      ? 'till.wait.approved'
      : closing?.status === 'rejected'
      ? 'till.wait.rejected'
      : 'till.wait.closing';
  const key = `${statusKey}${session.role === 'approver' ? 'Approver' : ''}`;
  return closing
    ? {
        words: t(key, { session: closing.name }),
        reason: 'SESSION_CLOSING',
        key,
      }
    : loadWait.value;
});
/** Task ga5: the first read of the tills, for StateBlock. */
const tillsState = computed(() => {
  if (!tills.value) return loadError.value ? 'error' : 'loading';
  return tills.value.length ? 'ready' : 'empty';
});
const canOpen = computed(() =>
  !!till.value && !till.value.openSession && !pageWait.value && !loadError.value
);
watch(pageWait, (now, before) => {
  if (before && !now && canOpen.value)
    // #80 / #68: the shared helper (waits a turn, then focuses).
    void focusAfter('#till-open-heading');
});
function pickTill(name: string) {
  void router.replace({ query: { ...route.query, till: name } });
}

// ------------------------------------------------------------ the session
const sess = ref<TillSession | null>(null);
/**
 * Issue 156: the session's sales, an empty list where its view gives none
 * (a session shown after a refused open), so the page still renders.
 */
const sessSales = computed(() => sess.value?.sales ?? []);
async function loadSession() {
  const name = till.value?.openSession;
  if (!name) {
    sess.value = null;
    return;
  }
  try {
    // Keeps what is shown until the answer arrives (no flicker after a sale).
    sess.value = (
      await api.view<{ session: TillSession }>(
        token(),
        `till-sessions/${encodeURIComponent(name)}`
      )
    ).session;
    loadWait.value = null;
    loadError.value = '';
  } catch (err) {
    loadFailed(err);
  }
}
watch(
  () => route.query.till,
  () => {
    sess.value = null;
    loadWait.value = null;
    loadError.value = '';
    void loadTills();
  }
);
// The scan field has the focus whenever a session is shown anew.
watch(
  () => sess.value?.name,
  (now, before) => {
    if (now && now !== before) focusScan();
  }
);
onMounted(async () => {
  await loadTills();
  window.addEventListener('keydown', onKey);
});
onUnmounted(() => window.removeEventListener('keydown', onKey));

// ------------------------------------------------------------ opening
const openCounts = ref<Record<string, string>>({});
const openTotal = computed(() =>
  till.value ? countTotal(
        countBody(till.value.denominations, openCounts.value, till.value.currency)
      ) : '0'
);
/**
 * #73 (lead r125, Product/UX S2-1): the opening is measured against what
 * the till's last session left in it (`lastClose.expected`, as the core
 * records it), not the cash account's balance. null: the till's first
 * session, nothing to compare with.
 */
const lastClose = computed(() => till.value?.lastClose ?? null);
const openDiff = computed(() =>
  lastClose.value ? minus(openTotal.value, lastClose.value.expected) : null
);
/**
 * #73 (lead r130, Product/UX S3): nothing counted yet, so no difference to
 * show (not "244.00 less" in amber before the first note is typed).
 */
const openTyped = computed(() => countTyped(openCounts.value));
/** #97 v2: a count by total opens only with a valid total. */
const openReady = computed(() =>
  till.value
    ? countReady(till.value.denominations, openCounts.value, till.value.currency)
    : false
);
/** The Open screen's first line: what the count is compared with. */
const openIntro = computed(() => {
  const lc = lastClose.value;
  if (!lc) return t('till.open.introFirst');
  const params = {
    amount: amt(lc.expected, cur.value),
    session: lc.session,
    cashOut: amt(lc.cashOut, cur.value),
  };
  return t(
    sign(lc.cashOut) !== 0 ? 'till.open.introCashOut' : 'till.open.intro',
    params
  );
});
/** S2-2: what the server measured once opened (null: a first session). */
const opened = ref<{
  openingDifference: string | null;
  expectedAtOpen: string | null;
  expectedFrom: string | null;
} | null>(null);
const openedWords = computed(() => {
  const o = opened.value;
  if (!o || o.openingDifference === null || sign(o.openingDifference) === 0)
    return '';
  return t(
    sign(o.openingDifference) > 0
      ? 'till.open.differsMore'
      : 'till.open.differsLess',
    {
      amount: amt(magnitude(o.openingDifference), cur.value),
      expected: amt(o.expectedAtOpen ?? '0', cur.value),
      session: o.expectedFrom ?? '',
    }
  );
});
const refused = ref('');
const sending = ref(false);
const opener = send.sender('open', (b: Record<string, unknown>) =>
  api.till.open(token(), b)
);
async function openTill() {
  if (!till.value || !openReady.value) return;
  refused.value = '';
  sending.value = true;
  try {
    const out = await send.run(
      opener,
      {
        till: till.value.name,
        openedBy: session.name,
        openingCount: countBody(
          till.value.denominations,
          openCounts.value,
          till.value.currency
        ),
      },
      'open'
    );
    opened.value = out.session;
    openCounts.value = {};
    await loadTills();
  } catch (err) {
    const wait = tillWaitOf(err);
    if (wait) {
      loadWait.value = wait;
      await nextTick();
      document.getElementById('till-wait-retry')?.focus();
    } else refused.value = handleError(err);
  } finally {
    sending.value = false;
  }
}

// ------------------------------------------------------------ the sale
const scan = ref('');
const results = ref<TillItem[]>([]);
const active = ref(-1);
const scanNote = ref('');
const cart = ref<CartLine[]>([]);
const customer = ref('');
const customerError = ref('');
watch(customer, () => {
  customerError.value = '';
});
async function customerFailed(words: string) {
  customerError.value = words;
  await focusAfter('#till-customer');
}
const coupon = ref('');
const points = ref('');
const paper = ref({ on: false, number: '', soldAt: '' });
const priced = ref<PricedCart | null>(null);
const pricing = ref(false);
const paid = ref<Record<string, string>>({});
const issues = ref<CartIssue[]>([]);
const saleError = ref('');
const lastSale = ref<SaleResult | null>(null);
const receipt = ref<InstanceType<typeof ReceiptPrint> | null>(null);
/** A return's refund: what its payments give back. */
const refundOf = (s: SaleResult) =>
  s.payments.reduce((a, p) => plus(a, p.amount), '0');

/**
 * #97 item 1: the live total. What the sale is now (its lines, customer,
 * coupon, points), and what the shown total was priced for: they differ
 * while a change waits for its pricing (`stale`), and Sale waits.
 */
const PRICE_PAUSE_MS = 300;
const saleKey = computed(() =>
  JSON.stringify([
    customer.value.trim(),
    coupon.value.trim(),
    points.value.trim(),
    cart.value.map((l) => [l.item.item, l.quantity, l.rate, l.discountPercent]),
  ])
);
const pricedFor = ref('');
const stale = computed(() => !!priced.value && pricedFor.value !== saleKey.value);
/** #97 item 4: the non-cash methods tapped open, and the one holding the rest. */
const shownOther = ref<string[]>([]);
const restOf = ref<string | null>(null);
/**
 * #97 v2 (Product/UX S2): the payment of the sale on screen only. An
 * emptied cart (lines removed, Clear sale) leaves no amount, no "the rest"
 * and no opened method for the next customer: an abandoned sale's cash
 * must never be recorded on another.
 */
function clearPayment() {
  paid.value = {};
  shownOther.value = [];
  restOf.value = null;
}
let priceTimer: ReturnType<typeof setTimeout> | null = null;
/** A pricing waits for its pause (reactive, for the words). */
const priceWaiting = ref(false);
/** The last pricing asked; an answer to an earlier one is dropped. */
let priceSeq = 0;
function cancelPricing() {
  if (priceTimer) clearTimeout(priceTimer);
  priceTimer = null;
  priceWaiting.value = false;
}
watch(saleKey, () => {
  cancelPricing();
  if (!cart.value.length) {
    priceSeq++;
    priced.value = null;
    pricing.value = false;
    issues.value = [];
    clearPayment();
    return;
  }
  priceWaiting.value = true;
  priceTimer = setTimeout(() => {
    priceTimer = null;
    priceWaiting.value = false;
    void price('auto');
  }, PRICE_PAUSE_MS);
});
/**
 * #97 v2 (Product/UX S3 2): why there's no current total. Updating while a
 * pricing waits or runs; otherwise what stops it (no customer, a line to
 * fix, the customer refused, the pricing refused), never "Updating"
 * forever. '' when the total shown is current.
 */
const totalWhy = computed(() => {
  if (!cart.value.length) return '';
  if (pricing.value || priceWaiting.value) return t('till.updating');
  if (priced.value && !stale.value) return '';
  if (!customer.value.trim()) return t('till.total.needCustomer');
  if (issues.value.length) return t('till.total.fixLines');
  if (customerError.value) return customerError.value;
  return t('till.total.retry');
});
const updating = computed(() => pricing.value || priceWaiting.value);
/** #97 v2: Clear sale, for a customer who walks away. */
function clearSale() {
  cart.value = [];
  coupon.value = '';
  points.value = '';
  paper.value = { on: false, number: '', soldAt: '' };
  customer.value = till.value?.customer ?? '';
  saleError.value = '';
  customerError.value = '';
  clearPayment();
  focusScan();
}
onUnmounted(cancelPricing);
watch(till, (v) => {
  customer.value = v?.customer ?? '';
  clearPayment();
});

function focusScan() {
  void nextTick(() => document.getElementById('till-scan')?.focus());
}

let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(scan, (v) => {
  if (v.trim()) scanNote.value = '';
  if (searchTimer) clearTimeout(searchTimer);
  const q = v.trim();
  // A scanner types digits fast and ends with Enter: search only words.
  if (q.length < 2 || /^\d+$/.test(q)) {
    results.value = [];
    active.value = -1;
    return;
  }
  searchTimer = setTimeout(() => void search(q), 250);
});

async function items(params: Record<string, string>) {
  if (!till.value) return [];
  return (
    await api.view<{ items: TillItem[] }>(token(), 'till-items', {
      till: till.value.name,
      ...params,
    })
  ).items;
}
async function search(q: string) {
  try {
    results.value = await items({ search: q });
    active.value = results.value.length ? 0 : -1;
  } catch (err) {
    scanNote.value = handleError(err);
  }
}
function add(item: TillItem, quantity = '1', clear = true) {
  lastSale.value = null;
  saleError.value = '';
  addToCart(cart.value, item, quantity);
  // A scanned code's field was emptied when Enter was pressed, and the next
  // code may already be on its way into it: leave it alone.
  if (clear) scan.value = '';
  results.value = [];
  active.value = -1;
  scanNote.value = t('till.scan.added', { item: item.itemName });
  focusScan();
}
/** Lookups one after another, so the cart keeps the order of the scans. */
let scans: Promise<void> = Promise.resolve();
function onScanEnter() {
  if (active.value >= 0 && results.value[active.value])
    return add(results.value[active.value]);
  const code = scan.value.trim();
  if (!code) return;
  // Taken at once: a scanner may type the next code before this one is found.
  scan.value = '';
  scans = scans.then(() => lookup(code));
}
async function lookup(code: string) {
  const p = parseScan(code, till.value?.weightBarcode ?? null);
  try {
    let found = await items({ barcode: p.code });
    if (!found.length && p.weight === null)
      found = await items({ search: code });
    if (found.length === 1)
      return add(found[0], scanQuantity(p.weight, found[0].unit), false);
    if (!found.length) {
      scanNote.value = t('till.scan.none', { code });
      return;
    }
    results.value = found;
    active.value = 0;
  } catch (err) {
    scanNote.value = handleError(err);
  }
}
function onScanKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown' && results.value.length) {
    e.preventDefault();
    active.value = (active.value + 1) % results.value.length;
  } else if (e.key === 'ArrowUp' && results.value.length) {
    e.preventDefault();
    active.value =
      (active.value - 1 + results.value.length) % results.value.length;
  } else if (e.key === 'Escape') {
    scan.value = '';
    results.value = [];
    active.value = -1;
  }
}
function removeLine(i: number) {
  cart.value.splice(i, 1);
  focusScan();
}
const issueAt = (line: number, field: string) =>
  issues.value.find((x) => x.line === line && x.field === field);

/**
 * Price the sale. `now` (Total, F4): as before, its refusals take the
 * focus, and the cursor goes to Cash after. `auto` (#97, after each change):
 * the same words, without moving the focus; nothing sent while the
 * customer or a line isn't valid yet.
 */
async function price(mode: 'auto' | 'now' = 'now') {
  if (!sess.value || !till.value) return;
  const auto = mode === 'auto';
  if (!auto) cancelPricing();
  saleError.value = '';
  customerError.value = '';
  const name = customer.value.trim();
  if (!name) {
    // Lead r132: said by whether the till has a default (it was cleared).
    const words = customerRequiredText(session.role, till.value.customer);
    if (auto) customerError.value = words;
    else await customerFailed(words);
    return;
  }
  issues.value = cartIssues(cart.value);
  if (issues.value.length) return;
  const key = saleKey.value;
  const seq = ++priceSeq;
  pricing.value = true;
  try {
    const out = (
      await api.till.price(token(), sess.value.name, {
        customer: name,
        coupon: coupon.value.trim() || undefined,
        redeemLoyaltyPoints: points.value.trim() || undefined,
        lines: cartBody(cart.value, till.value.canChangeRate),
      })
    ).priced;
    if (seq !== priceSeq) return;
    priced.value = out;
    pricedFor.value = key;
    // The method holding the rest follows the new total.
    if (restOf.value) exact(restOf.value);
    if (!auto) {
      await nextTick();
      document.getElementById('till-pay-0')?.focus();
    }
  } catch (err) {
    if (seq !== priceSeq) return;
    // #80 (lead r161): the customer refusals by code (details.field
    // 'customer'): no such customer, no receivable account, none chosen.
    // Their guidance stays at Customer, worded for who asks.
    const words = customerRefusalText(err, session.role, till.value?.customer);
    if (words && customer.value.trim() === name) {
      if (auto) customerError.value = words;
      else await customerFailed(words);
    } else saleError.value = handleError(err);
  } finally {
    if (seq === priceSeq) pricing.value = false;
  }
}

/**
 * The payment fields, cash first (the view lists methods by name): F4 puts
 * the cursor in the cash field, the usual case; then card and transfer.
 */
const payMethods = computed(() => {
  const all = till.value?.methods ?? [];
  return [
    ...all.filter((m) => m.type === 'Cash'),
    ...all.filter((m) => m.type !== 'Cash'),
  ];
});
/**
 * #97 item 4: cash first; the other methods are one tap away (shown once
 * tapped or holding an amount). A till without a cash method shows all.
 */
const cashMethods = computed(() =>
  payMethods.value.filter((m) => m.type === 'Cash')
);
const shownMethods = computed(() =>
  cashMethods.value.length
    ? payMethods.value.filter(
        (m) =>
          m.type === 'Cash' ||
          shownOther.value.includes(m.name) ||
          (paid.value[m.name] ?? '').trim() !== ''
      )
    : payMethods.value
);
const otherMethods = computed(() =>
  payMethods.value.filter((m) => !shownMethods.value.includes(m))
);
function payOther(method: string) {
  shownOther.value = [...shownOther.value, method];
  exact(method);
  void nextTick(() => {
    const i = shownMethods.value.findIndex((m) => m.name === method);
    document.getElementById(`till-pay-${i}`)?.focus();
  });
}
function typed(method: string, v: string) {
  paid.value = { ...paid.value, [method]: v };
  if (restOf.value === method) restOf.value = null;
}
/** #97 item 3: quick cash amounts from the till's notes (none while stale). */
const quick = computed(() =>
  priced.value && till.value && cashMethods.value.length
    ? quickCash(priced.value.grandTotal, till.value.denominations)
    : []
);
function quickPay(amount: string) {
  const m = cashMethods.value[0]?.name;
  if (m) typed(m, amount);
}
const paidList = computed(() =>
  payMethods.value.map((m) => ({
    method: m.name,
    amount: paid.value[m.name] ?? '',
  }))
);
const pay = computed(() =>
  priced.value && till.value
    ? paymentState(priced.value.grandTotal, paidList.value, till.value.methods)
    : null
);
function exact(method: string) {
  if (!priced.value || !pay.value) return;
  const others = paidList.value
    .filter((p) => p.method !== method)
    .reduce((a, p) => plus(a, p.amount.trim() || '0'), '0');
  const left = minus(priced.value.grandTotal, others);
  // #97: as a cashier types it (245000 in VND, 12.50 in USD).
  paid.value = {
    ...paid.value,
    [method]:
      sign(left) > 0
        ? unitsToString(toUnits(left) ?? 0n, currencyDecimals(cur.value))
        : '',
  };
  restOf.value = method;
}

const seller = send.sender('sale', (b: Record<string, unknown>) =>
  api.till.sale(token(), sess.value?.name ?? '', b)
);
async function sell(print: boolean) {
  // #97: never on a stale total: Sale waits for the current pricing.
  if (!sess.value || !till.value || !priced.value || !pay.value) return;
  if (!canSell.value) return;
  saleError.value = '';
  sending.value = true;
  let sold = false;
  try {
    const out = await send.run(
      seller,
      {
        draftedBy: session.name,
        customer: customer.value.trim(),
        coupon: coupon.value.trim() || undefined,
        redeemLoyaltyPoints: points.value.trim() || undefined,
        lines: cartBody(cart.value, till.value.canChangeRate),
        payments: paymentsBody(paidList.value, pay.value.change, till.value.methods),
        cashTendered: cashTendered(paidList.value, till.value.methods),
        expectedGrandTotal: priced.value.grandTotal,
        ...(paper.value.on
          ? {
              paperReceipt: paper.value.number.trim() || undefined,
              soldAt: paper.value.soldAt || undefined,
            }
          : {}),
      },
      'sale'
    );
    lastSale.value = out.sale;
    scanNote.value = '';
    cart.value = [];
    coupon.value = '';
    points.value = '';
    clearPayment();
    paper.value = { on: false, number: '', soldAt: '' };
    customer.value = till.value.customer ?? '';
    sold = true;
    await loadSession();
    if (print) {
      await nextTick();
      void receipt.value?.print();
    }
  } catch (err) {
    saleError.value = handleError(err);
    // The total moved since it was shown (a price, a coupon's use, points):
    // the customer is shown the new one before anything is recorded.
    if (err instanceof ApiError && err.code === 'PRICE_CHANGED') {
      priced.value = null;
      void price('auto');
    }
  } finally {
    sending.value = false;
  }
  // #97 v2 (S3 4): the scan field again, once it's enabled (it is disabled
  // while sending), whether Sale was clicked or F8 pressed.
  if (sold) focusScan();
}

// ------------------------------------------------------------ discard
const discarding = ref<TillSale | null>(null);
const discardReason = ref('');
const discardError = ref('');
const discarder = send.sender(
  'discard',
  (b: { invoice: string } & Record<string, unknown>) =>
    api.till.discard(token(), sess.value?.name ?? '', b.invoice, b)
);
async function discard() {
  const sale = discarding.value;
  if (!sale) return;
  discardError.value = '';
  const reason = discardReason.value.trim();
  if (reason.length < 3) {
    discardError.value = t('till.discard.reasonNeeded');
    return;
  }
  // One dialog at a time: a "Not recorded" block replaces this one.
  discarding.value = null;
  sending.value = true;
  try {
    await send.run(
      discarder,
      { invoice: sale.invoice ?? '', discardedBy: session.name, reason },
      'discard'
    );
    discardReason.value = '';
    await loadSession();
  } catch (err) {
    discarding.value = sale;
    discardError.value = handleError(err);
  } finally {
    sending.value = false;
  }
}

// ------------------------------------------------------------ returns
const returnForm = ref<InstanceType<typeof ReturnForm> | null>(null);
const returnError = ref('');
const returner = send.sender('return', (b: Record<string, unknown>) =>
  api.till.returnSale(token(), sess.value?.name ?? '', b)
);
async function sendReturn(body: Record<string, unknown>) {
  returnError.value = '';
  sending.value = true;
  try {
    const out = await send.run(
      returner,
      { ...body, draftedBy: session.name },
      'return'
    );
    lastSale.value = out.sale;
    returnForm.value?.reset();
    await loadSession();
  } catch (err) {
    returnError.value =
      returnNotFoundText(err, String(body.returnAgainst ?? '')) ??
      handleError(err);
  } finally {
    sending.value = false;
  }
  // Product/UX S3-1 (issue 192): it may say to pay nothing back, and it lands
  // under the form, often below the screen.
  if (returnError.value) {
    await nextTick();
    focusTarget(document.getElementById('till-return-error'));
  }
}

// ------------------------------------------------------------ keys
/**
 * #65 P2: the approver at a cashier's open session: only that cashier sells
 * or takes returns in it (SESSION_CASHIER_ONLY). Close and discard stay.
 */
const cashierOnly = computed(
  () => session.role === 'approver' && !!sess.value?.cashierLogin
);
function onKey(e: KeyboardEvent) {
  if (send.blocked.open || discarding.value || !sess.value || cashierOnly.value)
    return;
  if (e.key === 'F2') {
    e.preventDefault();
    focusScan();
  } else if (e.key === 'F4') {
    e.preventDefault();
    void price();
  } else if (e.key === 'F8' || e.key === 'F9') {
    e.preventDefault();
    void sell(e.key === 'F9');
  }
}
const canSell = computed(
  () =>
    !!priced.value &&
    !stale.value &&
    !pricing.value &&
    !!pay.value &&
    !pay.value.problem &&
    !sending.value
);
/** The done line's words (a sale or a return), for the phone bar too. */
const doneWords = computed(() => {
  const s = lastSale.value;
  if (!s) return '';
  return s.isReturn
    ? t('till.doneReturn', {
        invoice: s.invoice,
        refund: amt(refundOf(s), cur.value),
      })
    : t('till.done', {
        invoice: s.invoice,
        change: amt(s.change ?? '0', cur.value),
      });
});
/** The pay line's words: still to pay, a problem, or the change. */
const payWords = computed(() => {
  const p = pay.value;
  if (!p) return '';
  if (p.problem === 'short') return t('till.pay.due', { amount: amt(p.due, cur.value) });
  if (p.problem === 'nonCashOver') return t('till.pay.nonCashOver');
  if (p.problem === 'amount') return t('till.pay.badAmount');
  return t('till.pay.change', { amount: amt(p.change, cur.value) });
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="till">
    <!-- Task ga5 (Product/UX ga5 S4-1): the two actions stay on one row
         under the title at 390, so the scan field is in the first screen. -->
    <PageHeader :title="t('till.title')">
      <template #actions>
        <Button
          v-if="sess"
          variant="outline"
          size="sm"
          :to="{ name: 'till-close', query: { session: sess.name } }"
          data-test="till-to-close"
          >{{ t('till.toClose') }}</Button
        >
        <Button
          variant="outline"
          size="sm"
          :to="{ name: 'till-sessions' }"
          data-test="till-to-sessions"
          >{{ t('till.toSessions') }}</Button
        >
      </template>
    </PageHeader>
    <OwnerRunLine />
    <!-- Task ga5 (Product/UX ga5 Q5, named gap 5): the wait is the page's
         one stop, with its two actions: the way to settle it and Try
         again. -->
    <Notice
      v-if="pageWait"
      level="stop"
      data-test="till-wait"
      :data-reason="pageWait.reason"
    >
      <p>{{ pageWait.words }}</p>
      <template #action>
        <div class="flex flex-wrap items-center gap-3">
          <router-link
            v-if="
              session.role === 'approver' &&
              closingSession?.status === 'rejected'
            "
            class="link id"
            :to="{
              name: 'till-session',
              params: { name: closingSession.name },
            }"
            data-test="till-wait-session"
            >{{
              t('till.wait.openSession', { session: closingSession.name })
            }}</router-link
          >
          <router-link
            v-else-if="session.role === 'approver' && closingSession?.batch"
            class="link id"
            :to="{ name: 'detail', params: { id: closingSession.batch } }"
            data-test="till-wait-batch"
            >{{
              t(
                closingSession.status === 'approved'
                  ? 'till.wait.postClosing'
                  : 'till.wait.reviewClosing',
                { batch: closingSession.batch }
              )
            }}</router-link
          >
          <Button
            id="till-wait-retry"
            variant="outline"
            size="sm"
            :aria-busy="retrying || undefined"
            :aria-disabled="retrying || undefined"
            :data-loading="retrying || undefined"
            data-test="till-wait-retry"
            @click="tryAgain"
            ><Icon v-if="retrying" name="spinner" />{{
              t('till.wait.retry')
            }}</Button
          >
        </div>
      </template>
    </Notice>
    <!-- A read that failed once the till is shown (its session after a
         sale): the till stays, the failure above it. -->
    <Notice v-if="loadError && tills" level="stop" data-test="till-load-error">
      <p>{{ errorWords(loadError) }}</p>
      <!-- Verifier ga5 v1 S4-1: the stop's way out, as the wait's. -->
      <template #action>
        <Button
          variant="outline"
          size="sm"
          :aria-busy="retrying || undefined"
          data-test="till-load-retry"
          @click="tryAgain"
          >{{ t('till.wait.retry') }}</Button
        >
      </template>
    </Notice>
    <StateBlock
      v-if="!pageWait || tills"
      :state="tillsState"
      :rows="3"
      :error="errorWords(loadError)"
      empty-icon="cash-register"
      @retry="tryAgain"
    >
      <template #empty
        ><span data-test="till-none">{{ t('till.noTill') }}</span></template
      >
      <!-- Task ga5 (verifier ga5 v1 S2-1): the blocks keep 16 px between them inside StateBlock, whose slot has no spacing of its own. -->
      <div class="space-y-4">
        <div v-if="tills && tills.length > 1" class="space-y-1">
          <Label for="till-pick">{{ t('till.pick') }}</Label>
          <Select
            id="till-pick"
            :model-value="tillName ?? ''"
            data-test="till-pick"
            @update:model-value="pickTill"
          >
            <option
              v-for="x in tills"
              :key="x.name ?? ''"
              :value="x.name ?? ''"
            >
              {{ tillLabel(x.name) }}
            </option>
          </Select>
        </div>

        <!-- Open a session: count the drawer. -->
        <Card
          v-if="till && canOpen"
          as="form"
          class="p-4 sm:p-6 space-y-3"
          novalidate
          data-test="till-open"
          @submit.prevent="openTill"
        >
          <h2
            id="till-open-heading"
            tabindex="-1"
            class="font-semibold text-lg"
          >
            {{ t('till.open.title', { till: tillLabel(till.name) }) }}
          </h2>
          <Notice
            v-if="!till.cashAccount"
            level="attention"
            data-test="till-no-cash-account"
            >{{ t('till.refusal.CASH_ACCOUNT_MISSING') }}</Notice
          >
          <p v-else class="text-sm" data-test="till-open-intro">
            {{ openIntro }}
          </p>
          <CountTable
            v-model="openCounts"
            :denominations="till.denominations"
            :currency="till.currency"
            id-prefix="till-open"
            :disabled="sending"
          />
          <dl
            v-if="till.cashAccount && lastClose && openDiff !== null"
            class="text-sm tnum space-y-1"
            data-test="till-open-compare"
          >
            <div class="flex justify-between gap-4">
              <dt>
                {{ t('till.open.leftBy', { session: lastClose.session }) }}
              </dt>
              <dd data-test="till-open-expected">
                {{ amt(lastClose.expected, cur) }}
              </dd>
            </div>
            <div
              v-if="openTyped"
              class="flex justify-between gap-4 font-semibold"
              :class="{ 'text-status-warn-fg': sign(openDiff) !== 0 }"
            >
              <dt>{{ t('till.open.difference') }}</dt>
              <dd data-test="till-open-difference">
                {{ differenceWords(openDiff, (v) => amt(v, cur)) }}
              </dd>
            </div>
          </dl>
          <HelpText v-if="lastClose">{{
            t('till.open.differenceHelp')
          }}</HelpText>
          <Alert v-if="refused" tone="error" data-test="till-refused">{{
            refused
          }}</Alert>
          <Button
            type="submit"
            :loading="sending"
            :disabled="!openReady"
            data-test="till-open-send"
            >{{ t('till.open.send') }}</Button
          >
        </Card>

        <template v-if="till && till.openSession && sess">
          <Notice
            v-if="openedWords"
            level="attention"
            data-test="till-opened-difference"
            >{{ openedWords }}</Notice
          >
          <p class="text-sm text-text-muted" data-test="till-session-line">
            {{
              t('till.sessionLine', {
                session: sess.name,
                at: when(sess.openedAt),
                cashier: sess.cashier,
              })
            }}<CashierMark :login="sess.cashierLogin" />
            ·
            {{
              tn(
                'till.salesCount',
                sessSales.filter((s) => !s.discarded).length
              )
            }}
          </p>
          <Notice
            v-if="cashierOnly"
            level="note"
            data-test="till-cashier-only"
            >{{ t('till.cashierOnly', { name: sess.cashier }) }}</Notice
          >
          <p v-else class="text-xs text-text-muted" data-test="till-keys">
            {{ t('till.keys') }}
          </p>

          <div v-if="!cashierOnly" class="till-grid">
            <!-- Left: scan, the cart. -->
            <Card class="p-4 space-y-3">
              <div class="space-y-1 relative">
                <Label for="till-scan">{{ t('till.scan.label') }}</Label>
                <Input
                  id="till-scan"
                  v-model="scan"
                  autofocus
                  autocomplete="off"
                  role="combobox"
                  aria-autocomplete="list"
                  :aria-expanded="results.length > 0"
                  aria-controls="till-results"
                  :aria-activedescendant="
                    active >= 0 ? `till-result-${active}` : undefined
                  "
                  :disabled="sending"
                  data-test="till-scan"
                  @keydown.enter.prevent="onScanEnter()"
                  @keydown="onScanKey"
                />
                <ul
                  v-show="results.length"
                  id="till-results"
                  role="listbox"
                  class="till-results scroll-reveal"
                  :aria-label="t('till.scan.results')"
                  data-test="till-results"
                >
                  <li
                    v-for="(r, i) in results"
                    :id="`till-result-${i}`"
                    :key="r.item"
                    role="option"
                    :aria-selected="i === active"
                    class="till-result"
                    :class="{ 'till-result-active': i === active }"
                    @mousedown.prevent="add(r)"
                  >
                    <span class="font-medium">{{ r.itemName }}</span>
                    {{ ' ' }}
                    <span class="tnum"
                      >{{ amt(r.rate, cur)
                      }}{{ r.unit ? ` / ${unitLabel(r.unit)}` : '' }}</span
                    >
                    {{ ' ' }}
                    <span
                      v-if="r.available !== null"
                      class="text-xs text-text-muted tnum"
                      >{{
                        t('till.scan.available', {
                          quantity: String(r.available),
                          unit: unitLabel(r.unit),
                        })
                      }}</span
                    >
                  </li>
                </ul>
                <p
                  class="text-sm text-text-muted"
                  role="status"
                  data-test="till-scan-note"
                >
                  {{ scanNote }}
                </p>
              </div>

              <div class="overflow-x-auto">
                <p
                  v-if="!cart.length"
                  class="text-text-muted text-sm"
                  data-test="till-cart-empty"
                >
                  {{ t('till.cart.empty') }}
                </p>
                <table
                  v-else
                  class="tbl tbl-cards-wide till-cart"
                  role="table"
                  data-test="till-cart"
                >
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader">{{ t('till.col.item') }}</th>
                      <th role="columnheader" class="num">
                        {{ t('till.col.quantity') }}
                      </th>
                      <th role="columnheader" class="num">
                        {{ t('till.col.rate') }}
                      </th>
                      <th
                        v-if="till.canEditDiscount"
                        role="columnheader"
                        class="num"
                      >
                        {{ t('till.col.discount') }}
                      </th>
                      <th role="columnheader">
                        <span class="sr-only">{{ t('till.col.actions') }}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    <tr
                      v-for="(l, i) in cart"
                      :key="i"
                      role="row"
                      data-test="till-cart-line"
                    >
                      <td role="cell">
                        <span class="font-medium">{{ l.item.itemName }}</span>
                        <span
                          v-if="l.item.available !== null"
                          class="block text-xs text-text-muted tnum"
                          >{{
                            t('till.scan.available', {
                              quantity: String(l.item.available),
                              unit: unitLabel(l.item.unit),
                            })
                          }}</span
                        >
                        <span
                          v-if="issueAt(i, 'quantity')"
                          class="block text-xs text-status-danger-fg"
                          role="alert"
                          >{{ t(issueAt(i, 'quantity')!.key, issueAt(i, 'quantity')!.params ?? {}) }}</span
                        >
                      </td>
                      <td
                        class="num"
                        role="cell"
                        :data-label="t('till.col.quantity')"
                      >
                        <input
                          v-model="l.quantity"
                          class="ui-input till-qty tnum text-right"
                          data-size="sm"
                          inputmode="decimal"
                          :aria-label="
                            t('till.cart.quantityOf', { item: l.item.itemName })
                          "
                          :aria-invalid="Boolean(issueAt(i, 'quantity'))"
                          data-test="till-qty"
                        />
                      </td>
                      <td
                        class="num"
                        role="cell"
                        :data-label="t('till.col.rate')"
                      >
                        <input
                          v-if="till.canChangeRate"
                          v-model="l.rate"
                          class="ui-input till-qty tnum text-right"
                          data-size="sm"
                          inputmode="decimal"
                          :aria-label="
                            t('till.cart.rateOf', { item: l.item.itemName })
                          "
                          :aria-invalid="Boolean(issueAt(i, 'rate'))"
                        />
                        <span v-else class="tnum">{{ amt(l.rate, cur) }}</span>
                      </td>
                      <td
                        v-if="till.canEditDiscount"
                        class="num"
                        role="cell"
                        :data-label="t('till.col.discount')"
                      >
                        <input
                          v-model="l.discountPercent"
                          class="ui-input till-pct tnum text-right"
                          data-size="sm"
                          inputmode="decimal"
                          :aria-label="
                            t('till.cart.discountOf', { item: l.item.itemName })
                          "
                          :aria-invalid="Boolean(issueAt(i, 'discountPercent'))"
                        />
                      </td>
                      <td role="cell">
                        <Button
                          variant="ghost"
                          size="sm"
                          :aria-label="
                            t('till.cart.remove', { item: l.item.itemName })
                          "
                          data-test="till-remove"
                          @click="removeLine(i)"
                          >×</Button
                        >
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <Alert
                v-if="
                  issues.some((x) => x.line === null || x.field !== 'quantity')
                "
                tone="error"
                data-test="till-issues"
              >
                <ul class="list-disc pl-5">
                  <li
                    v-for="(x, n) in issues.filter(
                      (x) => x.line === null || x.field !== 'quantity'
                    )"
                    :key="n"
                  >
                    {{
                      x.line === null
                        ? ''
                        : `${t('till.cart.line', { n: x.line + 1 })}: `
                    }}{{ t(x.key, x.params ?? {}) }}
                  </li>
                </ul>
              </Alert>
            </Card>

            <!-- Right: customer, total, payment. -->
            <Card class="p-4 space-y-3">
              <div class="grid gap-3 sm:grid-cols-2">
                <div class="space-y-1">
                  <Label for="till-customer">{{ t('till.customer') }}</Label>
                  <Input
                    id="till-customer"
                    v-model="customer"
                    :aria-invalid="customerError ? true : undefined"
                    :aria-describedby="
                      customerError ? 'till-customer-error' : undefined
                    "
                    size="sm"
                    autocomplete="off"
                  />
                </div>
                <div class="space-y-1">
                  <Label for="till-coupon">{{ t('till.coupon') }}</Label>
                  <Input
                    id="till-coupon"
                    v-model="coupon"
                    size="sm"
                    autocomplete="off"
                  />
                </div>
                <!-- Product/UX S4-1 (lead r132): under both fields, the box's
                 full width, so a tool name isn't broken mid-word. -->
                <p
                  v-if="customerError"
                  id="till-customer-error"
                  data-test="till-customer-error"
                  role="alert"
                  class="text-sm text-status-danger-fg sm:col-span-2"
                >
                  {{ customerError }}
                </p>
                <div class="space-y-1">
                  <Label for="till-points">{{ t('till.points') }}</Label>
                  <Input
                    id="till-points"
                    v-model="points"
                    size="sm"
                    inputmode="numeric"
                    autocomplete="off"
                  />
                </div>
              </div>
              <details
                :open="paper.on"
                @toggle="paper.on = ($event.target as HTMLDetailsElement).open"
              >
                <summary class="link cursor-pointer text-sm">
                  {{ t('till.paper.title') }}
                </summary>
                <div class="grid gap-3 sm:grid-cols-2 mt-2">
                  <div class="space-y-1">
                    <Label for="till-paper-number">{{
                      t('till.paper.number')
                    }}</Label>
                    <Input
                      id="till-paper-number"
                      v-model="paper.number"
                      size="sm"
                      autocomplete="off"
                    />
                  </div>
                  <div class="space-y-1">
                    <Label for="till-paper-at">{{
                      t('till.paper.soldAt')
                    }}</Label>
                    <Input
                      id="till-paper-at"
                      v-model="paper.soldAt"
                      size="sm"
                      type="datetime-local"
                    />
                  </div>
                </div>
                <HelpText>{{ t('till.paper.help') }}</HelpText>
              </details>

              <Button
                variant="outline"
                :loading="pricing"
                :disabled="!cart.length || sending"
                data-test="till-price"
                @click="price"
                >{{ t('till.price') }}</Button
              >

              <!-- #97 item 1: shown while the sale has lines; the total is live. -->
              <template v-if="cart.length">
                <p
                  v-if="updating"
                  class="text-sm text-text-muted"
                  role="status"
                  data-test="till-updating"
                >
                  <Icon name="spinner" /> {{ t('till.updating') }}
                </p>
                <!-- #97 v2 (S3 2): why there's no current total. -->
                <p
                  v-else-if="totalWhy"
                  class="text-sm text-status-warn-fg"
                  role="status"
                  data-test="till-total-why"
                >
                  {{ totalWhy }}
                </p>
                <dl
                  v-if="priced"
                  class="text-sm tnum space-y-1"
                  :class="{ 'opacity-60': stale }"
                  data-test="till-priced"
                >
                  <!-- The parts only when they add up to the server's total
                   (pricedAddsUp); the total always. -->
                  <template v-if="pricedAddsUp(priced)">
                    <div
                      class="flex justify-between gap-4"
                      data-test="till-priced-net"
                    >
                      <dt>{{ t('till.receipt.net') }}</dt>
                      <dd>{{ amt(priced.netTotal, cur) }}</dd>
                    </div>
                    <div
                      v-if="pricedPartShown(priced.discountTotal)"
                      class="flex justify-between gap-4"
                      data-test="till-priced-discount"
                    >
                      <dt>{{ t('till.receipt.discount') }}</dt>
                      <dd>− {{ amt(priced.discountTotal, cur) }}</dd>
                    </div>
                    <div
                      v-if="pricedPartShown(priced.taxTotal)"
                      class="flex justify-between gap-4"
                      data-test="till-priced-tax"
                    >
                      <dt>{{ t('till.receipt.tax') }}</dt>
                      <dd>{{ amt(priced.taxTotal, cur) }}</dd>
                    </div>
                    <div
                      v-if="priced.loyalty"
                      class="flex justify-between gap-4"
                      data-test="till-priced-loyalty"
                    >
                      <dt>
                        {{
                          t('till.receipt.loyalty', {
                            points: priced.loyalty.points,
                          })
                        }}
                      </dt>
                      <dd>− {{ amt(priced.loyalty.amount, cur) }}</dd>
                    </div>
                  </template>
                  <div
                    v-else-if="priced.loyalty"
                    class="text-text-muted"
                    data-test="till-priced-points"
                  >
                    {{
                      t('till.receipt.loyalty', {
                        points: priced.loyalty.points,
                      })
                    }}
                  </div>
                  <div
                    class="
                      flex
                      justify-between
                      gap-4
                      text-xl
                      font-semibold
                      border-t border-border
                      pt-1
                    "
                  >
                    <dt>{{ t('till.receipt.total') }}</dt>
                    <dd data-test="till-grand-total">
                      {{ amt(priced.grandTotal, cur) }}
                    </dd>
                  </div>
                </dl>
                <Alert
                  v-if="priced && priced.coupon && !priced.coupon.applied"
                  tone="warn"
                  data-test="till-coupon-refused"
                  >{{
                    t('till.couponNotApplied', {
                      code: priced.coupon.code,
                      message: priced.coupon.message ?? '',
                    })
                  }}</Alert
                >

                <PayFields
                  :methods="shownMethods"
                  :paid="paid"
                  :priced="!!priced"
                  :quick-for="cashMethods[0]?.name ?? null"
                  :quick="quick"
                  :quick-disabled="stale || pricing"
                  :others="otherMethods"
                  :status="pay ? payWords : null"
                  :currency="cur"
                  :can-sell="canSell"
                  :sending="sending"
                  @type="typed"
                  @rest="exact"
                  @quick="quickPay"
                  @other="payOther"
                  @sell="sell"
                  @clear="clearSale"
                />
                <HelpText>{{ t('till.draftsOnly') }}</HelpText>
              </template>
              <Alert
                v-if="saleError"
                tone="error"
                data-test="till-sale-error"
                >{{ saleError }}</Alert
              >
            </Card>
          </div>
          <!-- #97 item 2: on a phone, the total and Sale stay at the bottom
           while the cart scrolls (shown while the till is one column).
           v2 (S3 1): after a sale, its done line (or the error) stays
           here until the next scan. -->
          <PayBar
            v-if="!cashierOnly && (cart.length || lastSale || saleError)"
            :has-cart="cart.length > 0"
            :total="priced ? priced.grandTotal : null"
            :currency="cur"
            :updating="updating"
            :why="totalWhy"
            :status="pay ? payWords : null"
            :sale-error="saleError"
            :done="lastSale ? doneWords : null"
            :can-sell="canSell"
            :sending="sending"
            @sell="sell(false)"
          />

          <Card
            v-if="lastSale && !cashierOnly"
            class="p-4 space-y-3"
            data-test="till-done"
          >
            <Alert tone="ok" data-test="till-done-line">
              <template v-if="lastSale.isReturn">
                {{
                  t('till.doneReturn', {
                    invoice: lastSale.invoice,
                    refund: amt(refundOf(lastSale), cur),
                  })
                }}
                <template v-if="!isZero(lastSale.creditedToAccount)">
                  {{ ' ' }}
                  <span data-test="till-done-credited">{{
                    t('till.doneReturnCredited', {
                      amount: amt(lastSale.creditedToAccount ?? '0', cur),
                    })
                  }}</span>
                </template>
              </template>
              <template v-else>{{
                t('till.done', {
                  invoice: lastSale.invoice,
                  change: amt(lastSale.change ?? '0', cur),
                })
              }}</template>
            </Alert>
            <TillReceipt :receipt="lastSale.receipt" />
            <ReceiptPrint ref="receipt" :receipt="lastSale.receipt" />
            <Button variant="ghost" @click="(lastSale = null), focusScan()">{{
              t('till.next')
            }}</Button>
          </Card>

          <Card class="p-4 space-y-3">
            <h2 class="font-semibold text-lg">{{ t('till.sales.title') }}</h2>
            <SalesList
              :sales="sessSales"
              :currency="sess.currency"
              :open="sess.status === 'open'"
              @discard="
                (s) => (
                  (discarding = s), (discardReason = ''), (discardError = '')
                )
              "
            />
          </Card>

          <Card v-if="!cashierOnly" class="p-4 space-y-3">
            <h2 class="font-semibold text-lg">{{ t('till.return.title') }}</h2>
            <ReturnForm
              ref="returnForm"
              :session="sess.name"
              :currency="sess.currency"
              :methods="till.methods"
              :sending="sending"
              @submit="sendReturn"
            />
            <Alert
              v-if="returnError"
              id="till-return-error"
              tone="error"
              tabindex="-1"
              data-test="till-return-error"
              >{{ returnError }}</Alert
            >
          </Card>
        </template>

        <Dialog
          id="till-discard"
          :open="Boolean(discarding)"
          dismissal="explicit"
          role="alertdialog"
          data-test="till-discard-confirm"
        >
          <template #title>{{
            t('till.discard.title', { invoice: discarding?.invoice ?? '' })
          }}</template>
          <template #description>{{ t('till.discard.body') }}</template>
          <div class="space-y-1">
            <Label for="till-discard-reason">{{
              t('till.discard.reason')
            }}</Label>
            <Textarea
              id="till-discard-reason"
              v-model="discardReason"
              rows="2"
              maxlength="500"
              autofocus
              data-test="till-discard-reason"
            />
            <Alert v-if="discardError" tone="error">{{ discardError }}</Alert>
          </div>
          <template #footer>
            <Button
              variant="outline"
              :disabled="sending"
              @click="discarding = null"
              >{{ t('decide.cancel') }}</Button
            >
            <Button
              variant="destructive"
              :loading="sending"
              data-test="till-discard-send"
              @click="discard"
              >{{ t('till.discard.send') }}</Button
            >
          </template>
        </Dialog>

        <NotRecorded
          :open="send.blocked.open"
          :what="send.blocked.what"
          :trying="send.blocked.trying"
          :detail="send.blocked.detail"
          :request-key="send.blocked.key"
          @retry="send.retry"
        />
      </div>
    </StateBlock>
  </main>
</template>

<style>
.till-grid {
  display: grid;
  /* minmax(0, …): a wide cart scrolls in its card, never the page. */
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
}
/* Product/UX U1 review S3 5: side by side on the content's width (the
   shell's content container), the pay box about 20 rem; stacked under 60
   rem of content (1024 px with the sidebar open). */
@container content (min-width: 60rem) {
  .till-grid {
    grid-template-columns: minmax(0, 1fr) 20rem;
    align-items: start;
  }
}
.till-results {
  position: absolute;
  z-index: 10;
  left: 0;
  right: 0;
  max-height: 16rem;
  overflow-y: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg);
}
.till-result {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.25rem 0.75rem;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
}
.till-result-active,
.till-result:hover {
  background: var(--color-chrome-selected);
}
.till-qty {
  width: 6rem;
}
/* A line discount's percent field. */
.till-pct {
  width: 4.5rem;
}
</style>
