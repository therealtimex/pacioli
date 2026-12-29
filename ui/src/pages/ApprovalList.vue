<script setup lang="ts">
/**
 * The approvals inbox (task 70, #70 S2-1; lead's decisions).
 *
 * - **Waiting for you** opens first, oldest first: what the owner has to
 *   decide. **Decided** is newest first, with one filter (Approved, Not
 *   used, Rejected, Superseded, Self-approved). Old addresses
 *   (`?status=pending`, `?status=self-approved` …) open the right tab
 *   (lib/inbox.ts inboxPlace). The action filter (#53) stays.
 * - **Each row:** what, the total and its currency, who, the dates, then
 *   the agent's note, clamped to two lines and marked as the agent's. All
 *   from the server's `overview` (the signed snapshots).
 * - **The primary action is Review the oldest.** New journal entry and the
 *   new invoices are secondary.
 * - **Paging** (task ga1, lead Q1; Product/UX ga1 4): 25 a page, the
 *   page in the address (`?page=`), so Back lands on it. A new tab or
 *   filter starts at page 1; Refresh keeps the page; a page past the end
 *   shows the last page that has rows.
 * - **Search** (task ls1, issue 148): the List template's box, first in the
 *   FilterBar on both tabs: part of a document's number or party, or the
 *   request's id, matched by the server on what was signed (capitals and
 *   accents ignored). It's in the address (`?search=`, lib/listSearch),
 *   kept by a new tab or filter; a new search starts at page 1.
 *
 * Task 70 v2 (Product/UX on v1, lead's v2 items):
 * - A decided row names the decision ("Approved by …"), not the badge's
 *   word (S2); the filter is by the badge's word (S3 1); "Posted x of y"
 *   only on a posted row, and a superseded one names its replacement (S3 5).
 * - Below 640 px, Review the oldest has a row of its own and the three
 *   New … actions are in one New disclosure (S3 2).
 * - Focus: a new page → the list; Refresh and Try again stay
 *   focusable while loading (aria-busy); See what was decided → the
 *   Decided tab (S3 3).
 * - A till closing with no sales: each type's own total (S3 4).
 * - S4s: a waiting row's badge only when it says more than Pending; a
 *   changed single's refusal line; the drafter named once; each row's link
 *   named by what, total and who; Back keeps the place; rows 56 rem at
 *   most; the error without its code; an age on requests asked before
 *   today.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import { APPROVAL_ACTIONS } from '../lib/view';
import {
  DECIDED_FILTERS,
  decidedByKey,
  filterKey,
  inboxPlace,
  inboxQuery,
  inboxRow,
  inboxWhat,
  inboxKept,
  inboxWho,
  lapsedShortKey,
  noteText,
  replacedBy,
  showsPosted,
  statusWord,
  tillWithoutSales,
  type DecidedFilter,
  type InboxListRow,
  type InboxTab,
} from '../lib/inbox';
import { session, t, tn } from '../lib/session';
import { hasOwnerMenu } from '../lib/nav';
import { isCashierWho, requesterText } from '../lib/cashierNames';
import { amt, day, daysAgo, whenParts } from '../lib/format';
import { focusAfter } from '../lib/focusHeading';
import { api, handleError, token } from '../lib/useApi';
import { PAGE_SIZE, pageCount, pageQuery } from '../lib/paging';
import {
  searchEcho,
  searchSaid,
  useListSearch,
} from '../lib/listSearch';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import ListSearchBox from '../components/ListSearchBox.vue';
import Label from '../components/ui/Label.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';
import Card from '../components/ui/Card.vue';
import Button from '../components/ui/Button.vue';
import Select from '../components/ui/Select.vue';
import StatusBadge from '../components/StatusBadge.vue';
import PaymentMoney from '../components/PaymentMoney.vue';

const route = useRoute();
const router = useRouter();
const { search, box, commit, typed } = useListSearch();
const rows = ref<InboxListRow[]>([]);
const total = ref(0);
const waitingCount = ref<number | null>(null);
/** The oldest request waiting, whatever the tab and filter. */
const oldest = ref<string | null>(null);
// Loading from the start: the list is asked for at mount.
const loading = ref(true);
const failed = ref('');
/**
 * Task ls1 (Product/UX ls1 S2-1): a read for a new search keeps what is
 * shown (the rows, or nothing found), dimmed and aria-busy, never the
 * skeleton on each pause while someone types.
 */
const searching = ref(false);

const place = computed(() => inboxPlace(route.query.status));
const tab = computed<InboxTab>(() => place.value.tab);
const filter = computed<DecidedFilter>(() => place.value.filter);
/**
 * The page the address asks for (`?page=`): a whole number, else 1. Past
 * the end is found once the server says how many there are (load).
 */
const page = computed(() => {
  const raw = Array.isArray(route.query.page)
    ? route.query.page[0]
    : route.query.page;
  return typeof raw === 'string' && /^[1-9]\d{0,8}$/.test(raw)
    ? Number(raw)
    : 1;
});
/** StateBlock's state: rows shown win; else failed, loading or empty. */
const block = computed(() =>
  rows.value.length
    ? 'ready'
    : failed.value
    ? 'error'
    : loading.value && !searching.value
    ? 'loading'
    : 'empty'
);

/** Product/UX ls1 S2-1: the search status line's words (searchSaid). */
const said = computed(() =>
  searchSaid(
    search.value,
    block.value === 'empty' && !loading.value,
    (text) => t('search.empty', { text })
  )
);

// #53: a filter by action (post, cancel, confirm an order), kept in the
// address beside the status.
const ACTION_FILTERS = ['all', ...APPROVAL_ACTIONS] as const;
type ActionFilter = typeof ACTION_FILTERS[number];
const actionFilter = computed<ActionFilter>(() => {
  const q = route.query.action;
  return ACTION_FILTERS.includes(q as ActionFilter)
    ? (q as ActionFilter)
    : 'all';
});

// Only the latest request's answer is shown (as in lib/useLoad.ts): an
// earlier tab's answer that arrives late is dropped, so a tab never shows
// another tab's rows (#11).
let latest = 0;

// S4 (Back keeps the place): lib/inbox.ts inboxKept, kept across visits.
const kept = inboxKept;
/**
 * Task 70 v3 (Product/UX S3 1 on v2): the list's own address, kept while
 * the list is shown. At unmount the route is already the request's, so it
 * can't be read then.
 */
const listRoutePath = route.path;
let listAddress = route.fullPath;
watch(
  () => route.fullPath,
  (p) => {
    if (route.path === listRoutePath) listAddress = p;
  }
);
/** What Back needs: the address, the rows shown, and the place. */
function keep() {
  if (route.path !== listRoutePath) return;
  kept.path = listAddress;
  kept.count = rows.value.length;
}
function onScroll() {
  if (typeof window !== 'undefined') kept.y = window.scrollY ?? 0;
}
async function load() {
  const seq = ++latest;
  loading.value = true;
  // S3 3: the error and its Try again stay until the answer, so the focused
  // button isn't removed under the person.
  try {
    const tk = token();
    const at = page.value;
    const [got, first] = await Promise.all([
      api.listInbox(
        tk,
        inboxQuery(
          tab.value,
          filter.value,
          actionFilter.value,
          (at - 1) * PAGE_SIZE,
          PAGE_SIZE,
          search.value
        )
      ),
      // Review the oldest: the oldest waiting request of any action.
      api.listInbox(tk, inboxQuery('waiting', 'decided', 'all', 0, 1)),
    ]);
    if (seq !== latest) return;
    total.value = got.total;
    waitingCount.value = got.waitingCount;
    oldest.value = first.requests[0]?.id ?? null;
    // Product/UX ga1 4: a page past the end (decisions emptied it, an old
    // link) shows the last page that has rows, never "nothing waits".
    const last = pageCount(got.total, PAGE_SIZE);
    if (!got.requests.length && got.total > 0 && at > last) {
      void router.replace({ query: pageQuery(route.query, last) });
      return;
    }
    rows.value = got.requests.map(inboxRow);
    failed.value = '';
    keep();
  } catch (err) {
    // S4: the words only, not the code before them ("UNAVAILABLE: …").
    const message = handleError(err).replace(/^[A-Z][A-Z0-9_]*:\s*/, '');
    if (seq === latest) failed.value = message;
  } finally {
    if (seq === latest) loading.value = false;
  }
}

function go(next: {
  tab?: InboxTab;
  filter?: DecidedFilter;
  action?: string;
  search?: string;
}) {
  const nt = next.tab ?? tab.value;
  const nf = next.filter ?? (next.tab ? 'decided' : filter.value);
  const na = next.action ?? actionFilter.value;
  // Task ls1: a new tab or filter keeps the search.
  const ns = next.search ?? search.value;
  const status = statusWord(nt, nf);
  void router.replace({
    query: {
      ...(status ? { status } : {}),
      ...(na === 'all' ? {} : { action: na }),
      ...(ns ? { search: ns } : {}),
    },
  });
}

/** The row link's id, for focus and its accessible name's pieces. */
const rowLinkId = (id: string) => `inbox-row-${id}`;

/** S3 3: Try again keeps focus where it can: on the list once it loads. */
async function retry() {
  await load();
  if (!failed.value) void focusAfter('#approvals-panel');
}

onMounted(async () => {
  const back =
    typeof window !== 'undefined' &&
    Boolean(
      (window.history?.state as { forward?: unknown } | null | undefined)
        ?.forward
    );
  // Task ga1: the page is in the address, so Back asks for the same page;
  // only the place on it is kept.
  const y = back && kept.path === listAddress ? kept.y : 0;
  kept.y = 0;
  await load();
  if (y) {
    await nextTick();
    if (typeof window !== 'undefined') window.scrollTo?.(0, y);
  }
  if (typeof window !== 'undefined')
    window.addEventListener?.('scroll', onScroll, { passive: true });
});
onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    onScroll();
    window.removeEventListener?.('scroll', onScroll);
  }
  if (typeof document !== 'undefined')
    document.removeEventListener?.('pointerdown', newOutside);
});
/** S3 3: See what was decided goes to the Decided tab, focused. */
function toDecided() {
  go({ tab: 'decided' });
  void focusAfter('#inbox-decided');
}
/** S3 2: below 1200 px (v3), the New … actions in one disclosure. */
const newOpen = ref(false);
function onNewKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !newOpen.value) return;
  e.stopPropagation();
  newOpen.value = false;
  void focusAfter('#inbox-new-toggle');
}
function onNewFocusOut(e: FocusEvent) {
  const to = e.relatedTarget as Node | null;
  const box = e.currentTarget as Element | null;
  if (newOpen.value && to && box && !box.contains(to)) newOpen.value = false;
}
/**
 * Task 70 v3 (Product/UX S3 2 on v2): a pointerdown outside closes it, as
 * Companies' Actions does (a tapped button takes no focus in iPhone
 * Safari, so focusout alone never fires). Focus stays where the tap put it.
 */
function newOutside(e: Event) {
  if (!newOpen.value || typeof document === 'undefined') return;
  const box = document.querySelector('[data-test="new-box"]');
  const target = e.target as Node | null;
  if (box && target && !box.contains(target)) newOpen.value = false;
}
watch(newOpen, (open) => {
  if (typeof document === 'undefined') return;
  if (open) document.addEventListener?.('pointerdown', newOutside);
  else document.removeEventListener?.('pointerdown', newOutside);
});
// A new tab, filter or page starts empty (loading), never under the last
// one's rows. A new page (Pager) moves focus to the list.
watch(
  () =>
    [
      tab.value,
      filter.value,
      actionFilter.value,
      search.value,
      page.value,
    ] as const,
  async (now, before) => {
    // v3 (S3 1): opening a request changes the route while the list is
    // still mounted; that isn't a new tab or filter.
    if (route.path !== listRoutePath) return;
    const onlyPage = now.slice(0, 4).every((v, i) => v === before[i]);
    // Task ls1: only the search changed: keep what is shown, dimmed.
    const onlySearch =
      now.slice(0, 3).every((v, i) => v === before[i]) && now[3] !== before[3];
    if (onlySearch) {
      searching.value = true;
      try {
        await load();
      } finally {
        searching.value = false;
      }
      return;
    }
    rows.value = [];
    await load();
    if (onlyPage && rows.value.length) void focusAfter('#approvals-panel');
  }
);
/** FilterBar: how many filters are set, and Clear filters. */
const activeFilters = computed(
  () =>
    (tab.value === 'decided' && filter.value !== 'decided' ? 1 : 0) +
    (actionFilter.value !== 'all' ? 1 : 0) +
    (search.value ? 1 : 0)
);
async function clearFilters() {
  box.value = '';
  go({ filter: 'decided', action: 'all', search: '' });
  // Product/UX ga1 S4-1: Clear filters removes itself; focus goes to the
  // first filter, or to the Filters button when the fields are folded.
  await nextTick();
  if (typeof document === 'undefined') return;
  const first =
    document.getElementById?.('list-search') ??
    document.getElementById?.('list-decided') ??
    document.getElementById?.('list-action');
  if (first?.offsetParent) first.focus();
  else
    document
      .querySelector?.<HTMLElement>('[data-test="filters-toggle"]')
      ?.focus();
}

const money = (amount: string, currency: string) =>
  `${amt(amount, currency)} ${currency}`;
const what = (r: InboxListRow) => inboxWhat(t, tn, r, money, amt);
const who = (r: InboxListRow) => inboxWho(t, r.overview);
/** S3 4: a till closing with no sales has each type's own total instead. */
const totalOf = (r: InboxListRow) =>
  r.overview.total && !tillWithoutSales(r)
    ? money(r.overview.total.amount, r.overview.total.currency)
    : '';
/**
 * Who decided, by the decision (task 70 v2, Product/UX S2): "Approved by",
 * "Rejected by", a Delegate said to be one; never "(Human)". The name is one
 * unbreakable piece, never broken inside or at its hyphens (Product/UX U1
 * review S2 2), after the words before it and a space. Every language's key
 * ends with {name} (testInbox pins it).
 */
const decidedBy = (r: InboxListRow) =>
  r.decision
    ? {
        words: t(decidedByKey(r.decision))
          .replace(/\{name\}\s*$/, '')
          .trimEnd(),
        // v3 (Product/UX S4 on v2): a Delegate is "the Delegate", never its
        // raw id (the list has no policy name).
        name:
          r.decision.approverKind === 'delegate' ? '' : r.decision.approverId,
      }
    : null;
/** S4: an age on a request asked before today ("2 days ago"). */
const ageOf = (r: InboxListRow) => {
  const n = daysAgo(r.requestedAt);
  return n ? tn('inbox.daysAgo', n) : '';
};
/** S4: a waiting row's badge only when it says more than Pending. */
const badgeShown = (r: InboxListRow) => r.shown !== 'pending';
/** S4: a changed single, waiting, gets the batch's refusal line too. */
const changedSingle = (r: InboxListRow) =>
  r.kind === 'single' &&
  r.status === 'pending' &&
  // Issue 354: out of date for a known cause: it's refused too.
  (r.shown === 'stale' || (r.shown === 'outOfDate' && !!r.staleCause));
/** S4: an owner's till closing is "at the till", not "drafted in the UI". */
const draftedWords = (r: InboxListRow) =>
  r.overview.kind === 'tillSession' || isCashierWho(r.draftedBy)
    ? isCashierWho(r.draftedBy)
      ? t('own.draftedAtTill')
      : t('inbox.atTill')
    : t('own.draftedInUi');
/** "Asked" before the time asked; every language's key ends with {when}. */
const askedWords = computed(() =>
  t('inbox.askedAt')
    .replace(/\{when\}\s*$/, '')
    .trimEnd()
);
/** S3 5: a batch that posted (all or part): how many of its documents. */
const postedOf = (r: InboxListRow) =>
  showsPosted(r)
    ? t('inbox.posted', { posted: r.posted, documents: r.documents })
    : '';

const tabs = computed(() => [
  {
    value: 'waiting',
    label:
      waitingCount.value === null
        ? t(session.role === 'viewer' ? 'inbox.tab.waitingAll' : 'inbox.tab.waiting')
        : // #95 r139 (S4 1): a viewer decides nothing: nothing waits for them.
        session.role === 'viewer'
        ? t('inbox.tab.waitingAllCount', { count: waitingCount.value })
        : t('inbox.tab.waitingCount', { count: waitingCount.value }),
    attrs: { 'data-tab': 'waiting' },
  },
  {
    value: 'decided',
    label: t('inbox.tab.decided'),
    attrs: { 'data-tab': 'decided' },
  },
]);
const filterWord = (f: DecidedFilter) => t(filterKey(f));
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4">
    <!-- Task ga1 (G3 area 1, issue 131): the List template. -->
    <PageHeader :title="t('list.title')">
      <template #actions>
        <!-- S3 2: below 640 px Review the oldest has a row of its own, and the
           New … actions are in one New disclosure (ordinary links inside,
           no menu role, as Companies' Actions); from 640 px they're in the
           row as before. -->
        <div class="inbox-actions flex flex-wrap gap-2" data-test="new-links">
          <Button
            v-if="oldest"
            :to="{ name: 'detail', params: { id: oldest } }"
            class="inbox-oldest"
            data-test="review-oldest"
          >
            {{ t('inbox.reviewOldest') }}
          </Button>
          <!-- #95: a viewer drafts nothing: no New at all. -->
          <div
            v-if="session.role !== 'viewer' && !session.device"
            class="inbox-new"
            data-test="new-box"
            @keydown="onNewKey"
            @focusout="onNewFocusOut"
          >
            <Button
              id="inbox-new-toggle"
              variant="outline"
              class="inbox-new-toggle"
              :aria-expanded="newOpen ? 'true' : 'false'"
              aria-controls="inbox-new-panel"
              data-test="new-toggle"
              @click="newOpen = !newOpen"
              >{{ t('inbox.new') }}</Button
            >
            <div
              id="inbox-new-panel"
              class="inbox-new-panel"
              :class="newOpen ? 'inbox-new-open' : 'inbox-new-closed'"
              data-test="new-panel"
            >
              <!-- Task vn12: an owner has no account numbers to fill it in
                   with; it's on their accountant's page. -->
              <Button
                v-if="!hasOwnerMenu()"
                variant="outline"
                :to="{ name: 'new-journal-entry' }"
                data-test="new-je-link"
              >
                {{ t('new.journalEntry') }}
              </Button>
              <Button
                variant="outline"
                :to="{ name: 'new-sales-invoice' }"
                data-test="new-sales-link"
              >
                {{ t('new.salesInvoice') }}
              </Button>
              <Button
                variant="outline"
                :to="{ name: 'new-purchase-invoice' }"
                data-test="new-purchase-link"
              >
                {{ t('new.purchaseInvoice') }}
              </Button>
            </div>
          </div>
          <!-- S3 3: never disabled while it loads, so it keeps the focus. -->
          <Button
            variant="ghost"
            :aria-busy="loading ? 'true' : undefined"
            data-test="refresh"
            @click="loading || load()"
          >
            {{ t('list.refresh') }}
          </Button>
        </div>
      </template>
    </PageHeader>

    <Tabs
      :model-value="tab"
      :items="tabs"
      :label="t('list.title')"
      id-base="inbox"
      controls="approvals-panel"
      data-test="tabs"
      @update:model-value="(v) => go({ tab: v as InboxTab })"
    />

    <FilterBar
      :active="activeFilters"
      id-base="inbox-filters"
      @clear="clearFilters"
    >
      <ListSearchBox
        id="list-search"
        :label="t('search.approvals.label')"
        :model-value="box"
        @update:model-value="
          (v) => {
            box = v;
            typed();
          }
        "
        @submit="commit"
      />
      <div v-if="tab === 'decided'" class="space-y-1">
        <Label for="list-decided">{{ t('inbox.filter.label') }}</Label>
        <Select
          id="list-decided"
          :model-value="filter"
          size="sm"
          data-test="decided-filter"
          @update:model-value="(v) => go({ filter: String(v) as DecidedFilter })"
        >
          <option v-for="f in DECIDED_FILTERS" :key="f" :value="f">
            {{ filterWord(f) }}
          </option>
        </Select>
      </div>
      <div class="space-y-1">
        <Label for="list-action">{{ t('list.actionFilter') }}</Label>
        <Select
          id="list-action"
          :model-value="actionFilter"
          size="sm"
          data-test="action-filter"
          @update:model-value="(v) => go({ action: String(v) })"
        >
          <option v-for="a in ACTION_FILTERS" :key="a" :value="a">
            {{ t(`list.action.${a}`) }}
          </option>
        </Select>
      </div>
    </FilterBar>
    <!-- Product/UX ls1 S2-1: says "nothing matches" to a screen reader;
         always here, outside the busy wrapper. -->
    <p class="sr-only" role="status" data-test="search-said">{{ said }}</p>

    <div
      id="approvals-panel"
      tabindex="-1"
      role="tabpanel"
      :aria-labelledby="`inbox-${tab}`"
      class="space-y-3"
    >
      <!-- A refresh that failed keeps the rows shown and says so. -->
      <Alert v-if="failed && rows.length" tone="error" data-test="load-error">
        <p>{{ t('inbox.loadError') }}</p>
        <p class="text-sm mt-1 break-words">{{ failed }}</p>
        <Button
          variant="outline"
          size="sm"
          class="mt-2"
          :aria-busy="loading ? 'true' : undefined"
          data-test="retry"
          @click="loading || retry()"
          >{{ t('inbox.retry') }}</Button
        >
      </Alert>
      <!-- Task ls1 (Product/UX ls1 S2-1): dimmed and busy while a search
           reads, the rows kept. -->
      <div
        class="transition-opacity"
        :class="searching ? 'opacity-60' : ''"
        :aria-busy="searching ? 'true' : undefined"
        data-test="search-reading"
      >
        <StateBlock
          :state="block"
          :rows="6"
          :error="`${t('inbox.loadError')} ${failed}`"
          :empty-icon="
            tab === 'waiting' && !search ? 'check-circle' : 'folder-open'
          "
          retry-focus="none"
          @retry="loading || retry()"
        >
          <template #empty
            ><span data-test="empty">{{
              search
                ? t('search.empty', { text: searchEcho(search) })
                : tab === 'waiting'
                ? actionFilter === 'all'
                  ? t('inbox.empty.waiting')
                  : t('inbox.empty.waitingAction')
                : filter === 'decided' && actionFilter === 'all'
                ? t('inbox.empty.decided')
                : t('inbox.empty.decidedFilter')
            }}</span></template
          >
          <template v-if="search" #empty-action>
            <Button
              variant="outline"
              size="sm"
              data-test="search-clear"
              @click="clearFilters"
              >{{ t('gl.clear') }}</Button
            >
          </template>
          <template v-if="search || tab === 'waiting'" #empty-description>
            <template v-if="search">{{ t('search.emptyHelp') }}</template>
            <RouterLink
              v-else
              :to="{
                name: 'list',
                query: {
                  status: 'decided',
                  ...(actionFilter === 'all' ? {} : { action: actionFilter }),
                },
              }"
              class="link"
              data-test="to-decided"
              @click.prevent="toDecided"
              >{{ t('inbox.toDecided') }}</RouterLink
            >
          </template>

          <!-- S4: rows 56 rem at most, so a total stays near what it's for. -->
          <ul v-if="rows.length" class="space-y-2 max-w-4xl" data-test="list">
            <li v-for="r in rows" :key="r.id" :data-id="r.id" data-test="row">
              <!-- S4: the link is named by what, the total and who, not the
               whole card with its note. -->
              <Card
                :id="rowLinkId(r.id)"
                :as="RouterLink"
                :to="{ name: 'detail', params: { id: r.id } }"
                :aria-labelledby="`${rowLinkId(r.id)}-what ${rowLinkId(
                  r.id
                )}-total ${rowLinkId(r.id)}-who`"
                class="inbox-row block p-3 sm:p-4 hover:bg-hover"
                :class="
                  r.status === 'pending' && !r.supersededBy ? 'inbox-waits' : ''
                "
              >
                <div
                  class="
                    flex flex-wrap
                    items-start
                    justify-between
                    gap-x-4 gap-y-1
                  "
                >
                  <p
                    :id="`${rowLinkId(r.id)}-what`"
                    class="font-semibold min-w-0 break-words"
                    data-test="row-what"
                  >
                    <span
                      v-if="r.overview.kind === 'tillSession'"
                      class="text-text-muted font-medium"
                      >{{ t('inbox.tillSession') }} ·
                    </span>
                    {{ what(r) }}
                    <Badge
                      v-if="r.action === 'cancel'"
                      variant="danger"
                      class="ml-1"
                      data-test="row-cancel"
                      >{{ t('action.cancel') }}</Badge
                    >
                    <Badge
                      v-else-if="r.action === 'confirm'"
                      variant="info"
                      class="ml-1"
                      data-test="row-confirm"
                      >{{ t('action.confirm') }}</Badge
                    >
                  </p>
                  <p
                    v-if="totalOf(r)"
                    :id="`${rowLinkId(r.id)}-total`"
                    class="font-semibold tabular-nums"
                    :class="r.overview.payment ? '' : 'whitespace-nowrap'"
                    data-test="row-total"
                  >
                    <PaymentMoney
                      v-if="r.overview.payment"
                      :payment="r.overview.payment"
                      :currency="r.overview.total?.currency ?? null"
                    /><template v-else>{{ totalOf(r) }}</template>
                  </p>
                </div>
                <p class="text-sm text-text-muted mt-1 break-words">
                  <span
                    v-if="who(r)"
                    :id="`${rowLinkId(r.id)}-who`"
                    data-test="row-who"
                    >{{ who(r) }} ·
                  </span>
                  <!-- Each date and the time asked are kept whole (Product/UX
                   U1 review S2 2); the words around them and a range's dash
                   wrap, so nothing is wider than a phone. -->
                  <span v-if="r.dateFrom" data-test="row-dates"
                    ><span class="whitespace-nowrap" data-test="row-day">{{
                      day(r.dateFrom)
                    }}</span
                    ><template v-if="r.dateTo && r.dateTo !== r.dateFrom">
                      –
                      <span class="whitespace-nowrap" data-test="row-day">{{
                        day(r.dateTo)
                      }}</span></template
                    >
                    ·
                  </span>
                  <!-- ui r185 (the bookkeeper's v0.4.16 check): the space
                   before the zone ends the time's own text node ("06:54 "),
                   so the accessibility tree keeps it; a text node of a lone
                   space was read as "06:54(Ho Chi Minh)". The break between
                   them stays: row-asked wraps. -->
                  <span data-test="row-asked"
                    >{{ askedWords }}
                    <span class="whitespace-nowrap" data-test="row-asked-at"
                      >{{ whenParts(r.requestedAt).time }}{{ ' ' }}</span
                    ><span
                      v-if="whenParts(r.requestedAt).zone"
                      class="whitespace-nowrap"
                      data-test="row-zone"
                      >{{ whenParts(r.requestedAt).zone }}</span
                    ><!-- v3 (Product/UX S4 on v2): the age after the time, in
                     every language. --><template v-if="ageOf(r)">
                      ·
                      <span class="whitespace-nowrap" data-test="row-age">{{
                        ageOf(r)
                      }}</span></template
                    ></span
                  >
                  · <span class="id whitespace-nowrap">{{ r.id }}</span>
                  <span v-if="r.draftedBy" data-test="row-drafted-in-ui">
                    · {{ requesterText(r.draftedBy) }},
                    {{ draftedWords(r) }}</span
                  >
                </p>
                <div class="flex flex-wrap items-center gap-2 mt-2">
                  <StatusBadge
                    v-if="badgeShown(r)"
                    :status="r.status"
                    :effective-status="r.effectiveStatus"
                    :asked-again-as="r.askedAgainAs"
                    :out-of-date="r.outOfDate"
                    :cant-post="r.cantPost"
                    :overruled="r.overruled"
                    :wont-post="r.wontPost"
                    :withdrawn="r.withdrawn"
                    :budget="r.overview.kind === 'budget'"
                    :customs="r.overview.kind === 'customs'"
                  />
                  <span
                    v-if="decidedBy(r)"
                    class="text-sm text-text-muted"
                    data-test="row-decided-by"
                    ><span>{{ decidedBy(r)!.words }}</span
                    ><template v-if="decidedBy(r)!.name"
                      >{{ ' '
                      }}<span
                        class="whitespace-nowrap"
                        data-test="row-decider"
                        >{{ decidedBy(r)!.name }}</span
                      ></template
                    ></span
                  >
                  <Badge
                    v-if="r.selfApproved"
                    variant="outline"
                    data-test="row-self-approved"
                    >{{ t('decision.selfBadge') }}</Badge
                  >
                  <span
                    v-if="postedOf(r)"
                    class="text-sm text-text-muted"
                    data-test="row-posted"
                    >{{ postedOf(r) }}</span
                  >
                  <span
                    v-if="replacedBy(r)"
                    class="text-sm text-text-muted"
                    data-test="row-replaced"
                    >{{ t('inbox.replacedBy', { id: replacedBy(r)! }) }}</span
                  >
                </div>
                <p
                  v-for="f in r.flags"
                  :key="f"
                  :class="[
                    'text-sm font-semibold mt-1',
                    f === 'flag.rejectedBefore'
                      ? 'text-status-warn-fg'
                      : 'text-status-danger-fg',
                  ]"
                  data-test="row-flag"
                >
                  ⚠ {{ t(f) }}
                </p>
                <p
                  v-if="r.notCurrent || changedSingle(r)"
                  class="text-sm font-semibold text-status-danger-fg mt-1"
                  data-test="row-not-current"
                >
                  ⚠
                  {{
                    changedSingle(r)
                      ? t(
                          r.staleCause
                            ? 'inbox.notCovered'
                            : 'inbox.changedSingle'
                        )
                      : t('batch.notCurrent', { count: r.notCurrent })
                  }}
                </p>
                <p
                  v-if="r.notCovered"
                  class="text-sm font-semibold text-status-danger-fg mt-1"
                  data-test="row-not-covered"
                >
                  ⚠ {{ t('batch.notCovered', { count: r.notCovered }) }}
                </p>
                <p
                  v-if="r.hasRefused"
                  class="text-sm font-semibold text-status-danger-fg mt-1"
                  data-test="row-has-refused"
                >
                  ⚠ {{ t('batch.hasRefused') }}
                </p>
                <p
                  v-if="r.closesStale"
                  class="text-sm font-semibold text-status-danger-fg mt-1"
                  data-test="row-closes-stale"
                >
                  ⚠
                  {{
                    r.kind === 'single'
                      ? t('signedPosting.closingTitle')
                      : t('batch.closesStale', { count: r.closesStale })
                  }}
                </p>
                <p
                  v-if="r.lapsed"
                  class="text-sm font-semibold text-status-danger-fg mt-1"
                  data-test="row-lapsed"
                >
                  ⚠ {{ t(lapsedShortKey(r.lapseCode)) }}
                </p>
                <!-- A person's draft (#11, #65): their note, not the agent's. -->
                <p
                  v-if="noteText(r.reason, r.draftedBy)"
                  class="text-sm mt-2 inbox-note"
                  :class="r.draftedBy ? 'text-text-muted' : 'inbox-agent'"
                  data-test="row-note"
                >
                  <span v-if="!r.draftedBy" class="font-semibold not-italic">{{
                    t('inbox.agentNote')
                  }}</span>
                  {{ noteText(r.reason, r.draftedBy) }}
                </p>
              </Card>
            </li>
          </ul>
          <!-- Task ga1 (lead Q1, Product/UX ga1 4): 25 a page, the page in
             the address, so Back lands on it. -->
          <Pager :total="total" :page="page" class="mt-4">
            <template #count
              ><span data-test="shown">{{
                tn(
                  tab === 'waiting'
                    ? 'inbox.pager.waiting'
                    : 'inbox.pager.decided',
                  total
                )
              }}</span></template
            >
          </Pager>
        </StateBlock>
      </div>
    </div>
  </main>
</template>

<style>
/* S3 2: below 640 px, Review the oldest on a row of its own. v3
   (Product/UX S4 on v2): the New disclosure until the five actions fit on
   one row (1200 px); its panel under its button. */
@media (max-width: 639px) {
  .inbox-actions .inbox-oldest {
    flex-basis: 100%;
  }
}
.inbox-new {
  position: relative;
}
.inbox-actions .inbox-new-closed {
  display: none;
}
@media (min-width: 1200px) {
  .inbox-actions .inbox-new,
  .inbox-actions .inbox-new-panel {
    display: contents;
  }
  .inbox-actions .inbox-new-toggle {
    display: none;
  }
}
@media (max-width: 1199px) {
  .inbox-new-open {
    position: absolute;
    z-index: 10;
    left: 0;
    top: 100%;
    margin-top: 0.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.5rem;
    min-width: 14rem;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 0.5rem;
  }
}
/* A request that waits: the warning edge (S4-3 colours), not a fill. */
.inbox-waits {
  border-left: 3px solid var(--color-status-warn-border);
}
/* The agent's note: its own role colour, two lines at most (lead's
   decisions); the request page has it whole. */
.inbox-note {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.inbox-agent {
  border-left: 2px solid var(--color-role-agent-border);
  padding-left: 0.5rem;
  font-style: italic;
  color: var(--color-role-agent-fg);
}
</style>
