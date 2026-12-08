<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import {
  actionOf,
  APPROVAL_ACTIONS,
  listRows,
  rowsForFilter,
  type ListRow,
} from '../lib/view';
import { t } from '../lib/session';
import { isCashierWho, requesterText } from '../lib/cashierNames';
import { documentTypeName } from '../lib/docTypes';
import { dateRange, when, whenBare, zoned } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';
import Card from '../components/ui/Card.vue';
import Button from '../components/ui/Button.vue';
import Select from '../components/ui/Select.vue';
import DeciderLabel from '../components/DeciderLabel.vue';
import StatusBadge from '../components/StatusBadge.vue';

/** A cell's words, each kept whole: "2026-11-27 – 2026-11-28" breaks at
 *  its spaces only. */
const pieces = (text: string) => text.split(' ').filter(Boolean);

// #11: "self-approved" lists every posting its drafter approved, for review.
// r39: "unused" (approved, never used: it authorises nothing), apart from
// "approved".
const FILTERS = [
  'all',
  'pending',
  'approved',
  'unused',
  'rejected',
  'superseded',
  'self-approved',
] as const;
type Filter = typeof FILTERS[number];

const route = useRoute();
const router = useRouter();
const rows = ref<ListRow[]>([]);
const loading = ref(false);
const error = ref('');

const filter = computed<Filter>(() => {
  const q = route.query.status;
  return FILTERS.includes(q as Filter) ? (q as Filter) : 'all';
});

// Only the latest request's answer is shown (as in lib/useLoad.ts): an
// earlier filter's answer that arrives late is dropped, so a tab never shows
// another tab's rows (#11: "Self-approved" lists self-approvals only).
let latest = 0;

async function load() {
  const seq = ++latest;
  loading.value = true;
  error.value = '';
  try {
    // #11: the core lists self-approvals (?selfApproved=1), any status.
    const self = filter.value === 'self-approved' ? true : undefined;
    const status =
      filter.value === 'all' || self
        ? undefined
        : filter.value === 'unused'
        ? 'approved'
        : filter.value;
    const tk = token();
    // Batches have no "superseded" status.
    const [b, a] = await Promise.all([
      status === 'superseded'
        ? Promise.resolve({ batches: [] })
        : api.listBatches(tk, status, self),
      api.listApprovals(tk, status, self),
    ]);
    if (seq === latest)
      rows.value = rowsForFilter(
        listRows(b.batches, a.approvals),
        filter.value
      );
  } catch (err) {
    const message = handleError(err);
    if (seq === latest) error.value = message;
  } finally {
    if (seq === latest) loading.value = false;
  }
}

function setFilter(f: Filter) {
  void router.replace({
    query: {
      ...(f === 'all' ? {} : { status: f }),
      ...(actionFilter.value === 'all' ? {} : { action: actionFilter.value }),
    },
  });
}

// #53: a filter by action (post, cancel, confirm an order), kept in the
// address beside the status; the list already holds every action.
const ACTION_FILTERS = ['all', ...APPROVAL_ACTIONS] as const;
type ActionFilter = typeof ACTION_FILTERS[number];
const actionFilter = computed<ActionFilter>(() => {
  const q = route.query.action;
  return ACTION_FILTERS.includes(q as ActionFilter)
    ? (q as ActionFilter)
    : 'all';
});
function setAction(a: string) {
  void router.replace({
    query: { ...route.query, action: a === 'all' ? undefined : a },
  });
}
const shown = computed(() =>
  actionFilter.value === 'all'
    ? rows.value
    : rows.value.filter((r) => actionOf(r) === actionFilter.value)
);

function what(r: ListRow) {
  return r.what.map((w) => (w.name ? `${typeName(w.schemaName, w.content)} ${w.name}` : `${typeName(w.schemaName)} × ${w.count}`)).join(', ');
}

onMounted(load);
// A new tab starts empty (loading), never under the last tab's rows.
watch(filter, () => {
  rows.value = [];
  void load();
});
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4">
    <div class="flex flex-wrap items-center gap-3 justify-between">
      <h1 class="text-2xl font-semibold">{{ t('list.title') }}</h1>
      <div class="flex flex-wrap gap-2" data-test="new-links">
        <Button :to="{ name: 'new-journal-entry' }" data-test="new-je-link">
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
        <Button variant="outline" :disabled="loading" @click="load">
          {{ t('list.refresh') }}
        </Button>
      </div>
    </div>

    <Tabs
      :model-value="filter"
      :items="
        FILTERS.map((f) => ({
          value: f,
          label: t(
            f === 'self-approved' ? 'filter.selfApproved' : `filter.${f}`
          ),
          attrs: { 'data-filter': f },
        }))
      "
      :label="t('list.filter')"
      id-base="filter"
      controls="approvals-panel"
      data-test="filters"
      @update:model-value="(f) => setFilter(f as Filter)"
    />

    <div class="flex flex-wrap items-center gap-2">
      <label for="list-action" class="text-sm text-text-muted">{{
        t('list.actionFilter')
      }}</label>
      <Select
        id="list-action"
        :model-value="actionFilter"
        size="sm"
        data-test="action-filter"
        @update:model-value="(v) => setAction(String(v))"
      >
        <option v-for="a in ACTION_FILTERS" :key="a" :value="a">
          {{ t(`list.action.${a}`) }}
        </option>
      </Select>
    </div>

    <div
      id="approvals-panel"
      role="tabpanel"
      :aria-labelledby="`filter-${filter}`"
      class="space-y-4"
    >
      <Alert v-if="error" tone="error">{{ error }}</Alert>
      <Skeleton
        v-if="loading && !shown.length"
        :label="t('app.loading')"
        :lines="3"
      />
      <EmptyState
        v-else-if="!loading && !error && !shown.length"
        :icon="filter === 'pending' ? 'check-circle' : 'folder-open'"
        data-test="empty"
      >
        {{ filter === 'pending' ? t('list.emptyPending') : t('list.empty') }}
      </EmptyState>

      <!-- A table when the content is wide enough for its eight columns,
           else cards: on the content's width, not the window's (Product/UX
           U1 review S2 2: 1024 px with the sidebar open is cards). -->
      <Card v-if="shown.length" as="div" class="list-wide overflow-x-auto">
        <table class="tbl" data-test="list">
          <thead>
            <tr>
              <th>{{ t('list.col.id') }}</th>
              <th>{{ t('list.col.status') }}</th>
              <th>{{ t('list.col.kind') }}</th>
              <th class="num">{{ t('list.col.documents') }}</th>
              <th>{{ t('list.col.dates') }}</th>
              <th>{{ t('list.col.requestedBy') }}</th>
              <th>{{ zoned(t('list.col.requestedAt')) }}</th>
              <th>{{ t('list.col.reason') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in shown"
              :key="r.id"
              class="cursor-pointer hover:bg-hover"
              :class="r.status === 'pending' ? 'bg-status-warn-surface' : ''"
              :data-id="r.id"
              @click="router.push({ name: 'detail', params: { id: r.id } })"
            >
              <td class="whitespace-nowrap">
                <router-link
                  :to="{ name: 'detail', params: { id: r.id } }"
                  class="font-semibold link id"
                  @click.stop
                >
                  {{ r.id }}
                </router-link>
              </td>
              <td>
                <StatusBadge
                  :status="r.status"
                  :effective-status="r.effectiveStatus"
                  :asked-again-as="r.askedAgainAs"
                />
                <span v-if="r.decision" class="block mt-1">
                  <DeciderLabel :decision="r.decision" />
                  <Badge
                    v-if="r.selfApproved"
                    variant="outline"
                    class="mt-1"
                    data-test="row-self-approved"
                    >{{ t('decision.selfBadge') }}</Badge
                  >
                </span>
                <span
                  v-for="f in r.flags"
                  :key="f"
                  class="block mt-1 text-xs font-semibold text-status-danger-fg"
                  data-test="row-flag"
                  >⚠ {{ t(f) }}</span
                >
                <span
                  v-if="r.notCurrent"
                  class="
                    block
                    mt-1
                    text-xs
                    font-semibold
                    text-status-danger-fg
                    max-w-xs
                  "
                  data-test="row-not-current"
                  >⚠ {{ t('batch.notCurrent', { count: r.notCurrent }) }}</span
                >
                <span
                  v-if="r.lapsed"
                  class="
                    block
                    mt-1
                    text-xs
                    font-semibold
                    text-status-danger-fg
                    max-w-xs
                  "
                  data-test="row-lapsed"
                  >⚠ {{ t('lapsed.short') }}</span
                >
              </td>
              <td>
                <span class="font-medium">{{ t(`kind.${r.kind}`) }}</span>
                {{ ' ' }}
                <Badge
                  v-if="r.action === 'cancel'"
                  variant="danger"
                  class="ml-1"
                  >{{ t('action.cancel') }}</Badge
                >
                <Badge
                  v-else-if="r.action === 'confirm'"
                  variant="info"
                  class="ml-1"
                  data-test="row-confirm"
                  >{{ t('action.confirm') }}</Badge
                >
                <!-- Product/UX's U1 recheck 3 (lead r106): the documents
                     wrap between words, never inside a number ("JV-1004"). -->
                <span class="block text-xs text-text-muted"
                  ><template v-for="(w, i) in pieces(what(r))" :key="i"
                    ><template v-if="i">{{ ' ' }}</template
                    ><span class="whitespace-nowrap">{{ w }}</span></template
                  ></span
                >
              </td>
              <td class="num">{{ r.documents }}</td>
              <!-- Product/UX U1 review S2 2: a range and a time wrap at
                   their spaces, never inside a date (not at its hyphens),
                   so the eight columns fit 66 rem of content. -->
              <td>
                <template
                  v-for="(w, i) in pieces(dateRange(r.dateFrom, r.dateTo))"
                  :key="i"
                  ><template v-if="i">{{ ' ' }}</template
                  ><span class="whitespace-nowrap">{{ w }}</span></template
                >
              </td>
              <td>
                <template
                  v-for="(w, i) in pieces(requesterText(r.requestedBy))"
                  :key="i"
                  ><template v-if="i">{{ ' ' }}</template
                  ><span class="whitespace-nowrap">{{ w }}</span></template
                >
                <span
                  v-if="r.draftedBy"
                  class="block text-xs text-text-muted"
                  data-test="row-drafted-in-ui"
                  >{{
                    t(
                      isCashierWho(r.draftedBy)
                        ? 'own.draftedAtTill'
                        : 'own.draftedInUi'
                    )
                  }}</span
                >
              </td>
              <td>
                <template
                  v-for="(w, i) in pieces(whenBare(r.requestedAt))"
                  :key="i"
                  ><template v-if="i">{{ ' ' }}</template
                  ><span class="whitespace-nowrap">{{ w }}</span></template
                >
              </td>
              <td class="max-w-xs break-words">{{ r.reason }}</td>
            </tr>
          </tbody>
        </table>
      </Card>

      <ul
        v-if="shown.length"
        class="list-narrow space-y-2"
        data-test="list-cards"
      >
        <li v-for="r in shown" :key="r.id">
          <Card
            :as="RouterLink"
            :to="{ name: 'detail', params: { id: r.id } }"
            class="block p-3 space-y-1"
            :class="r.status === 'pending' ? 'border-status-warn-border' : ''"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-semibold id">{{ r.id }}</span>
              <StatusBadge
                :status="r.status"
                :effective-status="r.effectiveStatus"
                :asked-again-as="r.askedAgainAs"
              />
            </div>
            <p v-if="r.decision" class="flex flex-wrap gap-1">
              <DeciderLabel :decision="r.decision" />
              <Badge
                v-if="r.selfApproved"
                variant="outline"
                data-test="card-self-approved"
                >{{ t('decision.selfBadge') }}</Badge
              >
            </p>
            <p
              v-for="f in r.flags"
              :key="f"
              class="text-sm font-semibold text-status-danger-fg"
            >
              ⚠ {{ t(f) }}
            </p>
            <p
              v-if="r.notCurrent"
              class="text-sm font-semibold text-status-danger-fg"
              data-test="card-not-current"
            >
              ⚠ {{ t('batch.notCurrent', { count: r.notCurrent }) }}
            </p>
            <p
              v-if="r.lapsed"
              class="text-sm font-semibold text-status-danger-fg"
              data-test="card-lapsed"
            >
              ⚠ {{ t('lapsed.short') }}
            </p>
            <p>
              <span class="font-medium">{{ t(`kind.${r.kind}`) }}</span>
              {{ ' ' }}
              <Badge
                v-if="r.action === 'cancel'"
                variant="danger"
                class="ml-1"
                >{{ t('action.cancel') }}</Badge
              >
              <Badge
                v-else-if="r.action === 'confirm'"
                variant="info"
                class="ml-1"
                data-test="card-confirm"
                >{{ t('action.confirm') }}</Badge
              >
              · {{ what(r) }}
            </p>
            <p class="text-sm text-text-muted">
              {{ dateRange(r.dateFrom, r.dateTo) }} ·
              {{ requesterText(r.requestedBy)
              }}<template v-if="r.draftedBy">
                ({{
                  t(
                    isCashierWho(r.draftedBy)
                      ? 'own.draftedAtTill'
                      : 'own.draftedInUi'
                  )
                }})</template
              >
              ·
              {{ when(r.requestedAt) }}
            </p>
            <p class="text-sm text-text-muted break-words">{{ r.reason }}</p>
          </Card>
        </li>
      </ul>
      <p v-if="shown.length" class="text-sm text-text-muted">
        {{ t('list.count', { count: shown.length }) }}
      </p>
    </div>
  </main>
</template>

<style>
/* The table from 66 rem of content (1312 px with the sidebar open); under
   that, the cards. Every word and id is kept whole (Product/UX's U1 recheck
   3, S2 2), so the table can't shrink to fit: 66 rem holds the scenario's
   requesters ("verifier-invariants") and a long Delegate id in both themes
   (dark, Plus Jakarta Sans, is the wider). Verifier-2 r80: at 60 rem the
   table scrolled in its box in dark. Without the shell's content container
   (a page drawn alone) the cards show. */
.list-wide {
  display: none;
}
@container content (min-width: 66rem) {
  .list-wide {
    display: block;
  }
  .list-narrow {
    display: none;
  }
}
</style>
