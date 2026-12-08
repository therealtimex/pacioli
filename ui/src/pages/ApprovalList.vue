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
 * - **Paging:** 100 rows, then Show more by 100.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import { APPROVAL_ACTIONS } from '../lib/view';
import {
  DECIDED_FILTERS,
  INBOX_PAGE,
  inboxPlace,
  inboxQuery,
  inboxRow,
  inboxWhat,
  inboxWho,
  statusWord,
  type DecidedFilter,
  type InboxListRow,
  type InboxTab,
} from '../lib/inbox';
import { t, tn } from '../lib/session';
import { isCashierWho, requesterText } from '../lib/cashierNames';
import { amt, day, when, whenBare } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';
import Card from '../components/ui/Card.vue';
import Button from '../components/ui/Button.vue';
import Select from '../components/ui/Select.vue';
import StatusBadge from '../components/StatusBadge.vue';

const route = useRoute();
const router = useRouter();
const rows = ref<InboxListRow[]>([]);
const total = ref(0);
const waitingCount = ref<number | null>(null);
/** The oldest request waiting, whatever the tab and filter. */
const oldest = ref<string | null>(null);
const loading = ref(false);
const more = ref(false);
const failed = ref('');

const place = computed(() => inboxPlace(route.query.status));
const tab = computed<InboxTab>(() => place.value.tab);
const filter = computed<DecidedFilter>(() => place.value.filter);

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

async function load(append = false) {
  // One Show more at a time: a second would ask for the same rows again.
  if (append && more.value) return;
  const seq = ++latest;
  if (append) more.value = true;
  else loading.value = true;
  failed.value = '';
  try {
    const tk = token();
    const [page, first] = await Promise.all([
      api.listInbox(
        tk,
        inboxQuery(
          tab.value,
          filter.value,
          actionFilter.value,
          append ? rows.value.length : 0,
          INBOX_PAGE
        )
      ),
      // Review the oldest: the oldest waiting request of any action.
      append
        ? null
        : api.listInbox(tk, inboxQuery('waiting', 'decided', 'all', 0, 1)),
    ]);
    if (seq !== latest) return;
    const got = page.requests.map(inboxRow);
    rows.value = append ? [...rows.value, ...got] : got;
    total.value = page.total;
    waitingCount.value = page.waitingCount;
    if (first) oldest.value = first.requests[0]?.id ?? null;
  } catch (err) {
    const message = handleError(err);
    if (seq === latest) failed.value = message;
  } finally {
    if (seq === latest) {
      loading.value = false;
      more.value = false;
    }
  }
}

function go(next: { tab?: InboxTab; filter?: DecidedFilter; action?: string }) {
  const nt = next.tab ?? tab.value;
  const nf = next.filter ?? (next.tab ? 'decided' : filter.value);
  const na = next.action ?? actionFilter.value;
  const status = statusWord(nt, nf);
  void router.replace({
    query: {
      ...(status ? { status } : {}),
      ...(na === 'all' ? {} : { action: na }),
    },
  });
}

onMounted(() => load());
// A new tab or filter starts empty (loading), never under the last one's rows.
watch(
  () => [tab.value, filter.value, actionFilter.value],
  () => {
    rows.value = [];
    total.value = 0;
    void load();
  }
);

const money = (amount: string, currency: string) =>
  `${amt(amount, currency)} ${currency}`;
const what = (r: InboxListRow) => inboxWhat(t, tn, r, money);
const who = (r: InboxListRow) => inboxWho(t, r.overview);
const totalOf = (r: InboxListRow) =>
  r.overview.total
    ? money(r.overview.total.amount, r.overview.total.currency)
    : '';
/**
 * Who decided, by name: "(Human)" after it went (lead's decisions); a
 * Delegate is still said to be one. The name is one unbreakable piece, never
 * broken inside or at its hyphens (Product/UX U1 review S2 2), after the
 * words before it and a space. Every language's key ends with {name}
 * (testInbox pins it).
 */
const decidedBy = (r: InboxListRow) =>
  r.decision
    ? {
        words: t(
          r.decision.approverKind === 'delegate'
            ? 'inbox.decidedByDelegate'
            : 'inbox.decidedBy'
        )
          .replace(/\{name\}\s*$/, '')
          .trimEnd(),
        name: r.decision.approverId,
      }
    : null;
/**
 * The time asked in the company's zone (#84), as `when` says it, in two
 * pieces each kept whole: the date and time, then the zone's words ("(Ho Chi
 * Minh)", vi "(giờ Hồ Chí Minh)"), so a line breaks only between them. Every
 * language's time.zoned starts with "{time} " (testInbox pins it).
 */
const askedAt = (iso: string) => {
  const time = whenBare(iso);
  const whole = when(iso);
  return {
    time,
    zone: time && whole.startsWith(time) ? whole.slice(time.length).trim() : '',
  };
};
/** "Asked" before the time asked; every language's key ends with {when}. */
const askedWords = computed(() =>
  t('inbox.askedAt')
    .replace(/\{when\}\s*$/, '')
    .trimEnd()
);
/** A decided batch: how many of its documents posted. */
const postedOf = (r: InboxListRow) =>
  r.kind === 'batch' && r.status === 'approved' && r.documents > 0
    ? t('inbox.posted', { posted: r.posted, documents: r.documents })
    : '';

const tabs = computed(() => [
  {
    value: 'waiting',
    label:
      waitingCount.value === null
        ? t('inbox.tab.waiting')
        : t('inbox.tab.waitingCount', { count: waitingCount.value }),
    attrs: { 'data-tab': 'waiting' },
  },
  {
    value: 'decided',
    label: t('inbox.tab.decided'),
    attrs: { 'data-tab': 'decided' },
  },
]);
const filterWord = (f: DecidedFilter) =>
  f === 'decided'
    ? t('inbox.filter.all')
    : f === 'self-approved'
    ? t('filter.selfApproved')
    : t(`filter.${f}`);
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4">
    <div class="flex flex-wrap items-center gap-3 justify-between">
      <h1 class="text-2xl font-semibold">{{ t('list.title') }}</h1>
      <div class="flex flex-wrap gap-2" data-test="new-links">
        <Button
          v-if="oldest"
          :to="{ name: 'detail', params: { id: oldest } }"
          data-test="review-oldest"
        >
          {{ t('inbox.reviewOldest') }}
        </Button>
        <Button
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
        <Button
          variant="ghost"
          :disabled="loading"
          data-test="refresh"
          @click="load()"
        >
          {{ t('list.refresh') }}
        </Button>
      </div>
    </div>

    <Tabs
      :model-value="tab"
      :items="tabs"
      :label="t('list.title')"
      id-base="inbox"
      controls="approvals-panel"
      data-test="tabs"
      @update:model-value="(v) => go({ tab: v as InboxTab })"
    />

    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div v-if="tab === 'decided'" class="flex items-center gap-2">
        <label for="list-decided" class="text-sm text-text-muted">{{
          t('inbox.filter.label')
        }}</label>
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
      <div class="flex items-center gap-2">
        <label for="list-action" class="text-sm text-text-muted">{{
          t('list.actionFilter')
        }}</label>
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
    </div>

    <div
      id="approvals-panel"
      role="tabpanel"
      :aria-labelledby="`inbox-${tab}`"
      class="space-y-3"
    >
      <Alert v-if="failed" tone="error" data-test="load-error">
        <p>{{ t('inbox.loadError') }}</p>
        <p class="text-sm mt-1 break-words">{{ failed }}</p>
        <Button
          variant="outline"
          size="sm"
          class="mt-2"
          data-test="retry"
          @click="load()"
          >{{ t('inbox.retry') }}</Button
        >
      </Alert>
      <Skeleton
        v-if="loading && !rows.length"
        :label="t('app.loading')"
        :lines="4"
      />
      <EmptyState
        v-else-if="!loading && !failed && !rows.length"
        :icon="tab === 'waiting' ? 'check-circle' : 'folder-open'"
        data-test="empty"
      >
        {{
          tab === 'waiting'
            ? actionFilter === 'all'
              ? t('inbox.empty.waiting')
              : t('inbox.empty.waitingAction')
            : filter === 'decided' && actionFilter === 'all'
            ? t('inbox.empty.decided')
            : t('inbox.empty.decidedFilter')
        }}
        <template v-if="tab === 'waiting'" #description>
          <RouterLink
            :to="{ name: 'list', query: { status: 'decided' } }"
            class="link"
            data-test="to-decided"
            >{{ t('inbox.toDecided') }}</RouterLink
          >
        </template>
      </EmptyState>

      <ul v-if="rows.length" class="space-y-2" data-test="list">
        <li v-for="r in rows" :key="r.id" :data-id="r.id" data-test="row">
          <Card
            :as="RouterLink"
            :to="{ name: 'detail', params: { id: r.id } }"
            class="inbox-row block p-3 sm:p-4 hover:bg-hover"
            :class="
              r.status === 'pending' && !r.supersededBy ? 'inbox-waits' : ''
            "
          >
            <div
              class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1"
            >
              <p class="font-semibold min-w-0 break-words" data-test="row-what">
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
                class="font-semibold tabular-nums whitespace-nowrap"
                data-test="row-total"
              >
                {{ totalOf(r) }}
              </p>
            </div>
            <p class="text-sm text-text-muted mt-1 break-words">
              <span v-if="who(r)" data-test="row-who">{{ who(r) }} · </span>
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
              <span data-test="row-asked"
                >{{ askedWords }}
                <span class="whitespace-nowrap" data-test="row-asked-at">{{
                  askedAt(r.requestedAt).time
                }}</span
                ><template v-if="askedAt(r.requestedAt).zone"
                  >{{ ' '
                  }}<span class="whitespace-nowrap" data-test="row-zone">{{
                    askedAt(r.requestedAt).zone
                  }}</span></template
                ></span
              >
              · <span class="id whitespace-nowrap">{{ r.id }}</span>
              <span v-if="r.draftedBy" data-test="row-drafted-in-ui">
                · {{ requesterText(r.draftedBy) }} ({{
                  t(
                    isCashierWho(r.draftedBy)
                      ? 'own.draftedAtTill'
                      : 'own.draftedInUi'
                  )
                }})</span
              >
            </p>
            <div class="flex flex-wrap items-center gap-2 mt-2">
              <StatusBadge
                :status="r.status"
                :effective-status="r.effectiveStatus"
              />
              <span
                v-if="decidedBy(r)"
                class="text-sm text-text-muted"
                data-test="row-decided-by"
                >{{ decidedBy(r)!.words }}
                <span class="whitespace-nowrap" data-test="row-decider">{{
                  decidedBy(r)!.name
                }}</span></span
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
            </div>
            <p
              v-for="f in r.flags"
              :key="f"
              class="text-sm font-semibold text-status-danger-fg mt-1"
              data-test="row-flag"
            >
              ⚠ {{ t(f) }}
            </p>
            <p
              v-if="r.notCurrent"
              class="text-sm font-semibold text-status-danger-fg mt-1"
              data-test="row-not-current"
            >
              ⚠ {{ t('batch.notCurrent', { count: r.notCurrent }) }}
            </p>
            <p
              v-if="r.lapsed"
              class="text-sm font-semibold text-status-danger-fg mt-1"
              data-test="row-lapsed"
            >
              ⚠ {{ t('lapsed.short') }}
            </p>
            <!-- A person's draft (#11, #65): their note, not the agent's. -->
            <p
              v-if="r.reason"
              class="text-sm mt-2 inbox-note"
              :class="r.draftedBy ? 'text-text-muted' : 'inbox-agent'"
              data-test="row-note"
            >
              <span v-if="!r.draftedBy" class="font-semibold not-italic">{{
                t('inbox.agentNote')
              }}</span>
              {{ r.reason }}
            </p>
          </Card>
        </li>
      </ul>
      <div
        v-if="rows.length"
        class="flex flex-wrap items-center gap-3 text-sm text-text-muted"
      >
        <span data-test="shown">{{
          t('inbox.shown', { shown: rows.length, total })
        }}</span>
        <Button
          v-if="rows.length < total"
          variant="outline"
          size="sm"
          :disabled="more"
          data-test="show-more"
          @click="load(true)"
          >{{ t('inbox.showMore') }}</Button
        >
      </div>
    </div>
  </main>
</template>

<style>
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
