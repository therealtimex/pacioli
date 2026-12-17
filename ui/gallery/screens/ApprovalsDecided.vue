<script setup lang="ts">
/**
 * G3 S10a, the first Screen: the approvals list, decided and (issue 77)
 * waiting, as G3 puts it together, from the real parts on master:
 *
 * - PageHeader: the title, Review the oldest and Refresh;
 * - Tabs: Waiting for you, Decided;
 * - FilterBar: a search, Show and Action, behind a Filters button when the
 *   content is narrow; Clear filters while one is set;
 * - the rows as the list draws them (Card, StatusBadge); a waiting one has
 *   the warning edge, when it was asked and the agent's note, and says when
 *   it changed since (approving will be refused);
 * - Pager: "86 decided", 25 a page, the page in the address (?page=);
 * - StateBlock: loading, nothing decided, nothing found, and a failure
 *   with Try again (it loads again, then says so).
 *
 * The shell around it is the entry's (ui/gallery/screenShell.ts). Sample
 * data only; the real page reads GET /api/approvals.
 */
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import Button from '../../src/components/ui/Button.vue';
import Card from '../../src/components/ui/Card.vue';
import FilterBar from '../../src/components/ui/FilterBar.vue';
import Input from '../../src/components/ui/Input.vue';
import Label from '../../src/components/ui/Label.vue';
import PageHeader from '../../src/components/ui/PageHeader.vue';
import Pager from '../../src/components/ui/Pager.vue';
import Select from '../../src/components/ui/Select.vue';
import StateBlock from '../../src/components/ui/StateBlock.vue';
import Tabs from '../../src/components/ui/Tabs.vue';
import Badge from '../../src/components/ui/Badge.vue';
import StatusBadge from '../../src/components/StatusBadge.vue';
import { amt, day, num, when } from '../../src/lib/format';
import { pageOf, pageQuery, pageRows, PAGE_SIZE } from '../../src/lib/paging';
import { session, t, tn } from '../../src/lib/session';
import type { DecidedRequest, WaitingRequest } from '../sample/decided';

const props = withDefaults(
  defineProps<{
    rows: DecidedRequest[];
    /** The list drawn, still loading, failed, or nothing decided yet. */
    state?: 'ready' | 'loading' | 'error' | 'empty';
    /** The requests that wait, oldest first (the Waiting tab). */
    waiting?: WaitingRequest[];
    /** The tab open first. */
    tab?: 'waiting' | 'decided';
  }>(),
  { state: 'ready', waiting: () => [], tab: 'decided' }
);

const route = useRoute();
const router = useRouter();
const now = ref(props.state);
const tab = ref<string>(props.tab);
const isWaiting = computed(() => tab.value === 'waiting');
const search = ref('');
const show = ref<'all' | DecidedRequest['status']>('all');
const action = ref<'all' | DecidedRequest['action']>('all');

/** How many filters are set (FilterBar's count, and Clear filters). */
const active = computed(
  () =>
    [
      search.value.trim() !== '',
      !isWaiting.value && show.value !== 'all',
      action.value !== 'all',
    ].filter(Boolean).length
);
/** The search and the action, which both tabs have. */
const matches = (r: DecidedRequest | WaitingRequest) => {
  const q = search.value.trim().toLowerCase();
  return (
    (!q || [r.doc, r.party, r.id].some((x) => x.toLowerCase().includes(q))) &&
    (action.value === 'all' || r.action === action.value)
  );
};
const waits = computed(() => props.waiting.filter(matches));
const decided = computed(() =>
  now.value === 'empty'
    ? []
    : props.rows.filter(
        (r) => matches(r) && (show.value === 'all' || r.status === show.value)
      )
);
const found = computed(() => (isWaiting.value ? waits.value : decided.value));
const page = computed(() => pageOf(route.query.page, found.value.length));
const shown = computed(() => pageRows(decided.value, page.value, PAGE_SIZE));
const block = computed(() =>
  now.value === 'loading' || now.value === 'error'
    ? now.value
    : found.value.length
    ? 'ready'
    : 'empty'
);
const currency = computed(() => session.company?.currency ?? '');

// A new filter starts the list again at its first page.
watch([search, show, action, tab], () => {
  if (route.query.page)
    void router.replace({ query: pageQuery(route.query, 1) });
});
function clear() {
  search.value = '';
  show.value = 'all';
  action.value = 'all';
}
/** Refresh and Try again: it loads again (here, for a moment). */
function load() {
  now.value = 'loading';
  setTimeout(() => (now.value = 'ready'), 800);
}
</script>

<template>
  <main
    class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4"
    :data-currency="currency"
    data-screen="approvals-decided"
  >
    <PageHeader :title="t('list.title')">
      <template #actions>
        <Button
          v-if="waiting.length"
          :to="{ name: 'detail', params: { id: waiting[0].id } }"
          data-test="review-oldest"
          >{{ t('inbox.reviewOldest') }}</Button
        >
        <Button
          variant="ghost"
          :aria-busy="now === 'loading' ? 'true' : undefined"
          data-test="refresh"
          @click="now === 'loading' || load()"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>

    <Tabs
      v-model="tab"
      :items="[
        {
          value: 'waiting',
          label: waiting.length
            ? t('inbox.tab.waitingCount', { count: waiting.length })
            : t('inbox.tab.waiting'),
        },
        { value: 'decided', label: t('inbox.tab.decided') },
      ]"
      :label="t('list.title')"
      id-base="s-apr"
      controls="s-apr-panel"
    />

    <div
      id="s-apr-panel"
      role="tabpanel"
      :aria-labelledby="`s-apr-${tab}`"
      class="space-y-3"
    >
      <FilterBar :active="active" id-base="s-apr-filters" @clear="clear">
        <div class="space-y-1">
          <Label for="s-apr-search">Document, party or request</Label>
          <Input
            id="s-apr-search"
            v-model="search"
            type="search"
            size="sm"
            data-test="filter-search"
          />
        </div>
        <div v-if="!isWaiting" class="space-y-1">
          <Label for="s-apr-show">{{ t('inbox.filter.label') }}</Label>
          <Select id="s-apr-show" v-model="show" size="sm">
            <option value="all">{{ t('inbox.filter.all') }}</option>
            <option value="approved">{{ t('status.approved') }}</option>
            <option value="rejected">{{ t('status.rejected') }}</option>
          </Select>
        </div>
        <div class="space-y-1">
          <Label for="s-apr-action">{{ t('list.actionFilter') }}</Label>
          <Select id="s-apr-action" v-model="action" size="sm">
            <option value="all">{{ t('list.action.all') }}</option>
            <option value="submit">{{ t('list.action.submit') }}</option>
            <option value="cancel">{{ t('list.action.cancel') }}</option>
          </Select>
        </div>
      </FilterBar>

      <StateBlock
        :state="block"
        :rows="6"
        :error="t('inbox.loadError')"
        :empty-icon="isWaiting && !active ? 'check-circle' : 'folder-open'"
        retry-focus="block"
        @retry="load"
      >
        <template #empty>{{
          isWaiting
            ? active
              ? 'Nothing waiting matches this search or filter.'
              : t('inbox.empty.waiting')
            : active
            ? t('inbox.empty.decidedFilter')
            : t('inbox.empty.decided')
        }}</template>
        <template #empty-description>
          <template v-if="active"
            >Another search or filter may find it.</template
          >
          <a
            v-else-if="isWaiting"
            href="#"
            class="link"
            data-test="to-decided"
            @click.prevent="tab = 'decided'"
            >{{ t('inbox.toDecided') }}</a
          >
          <template v-else
            >What you approve or reject shows here, newest first.</template
          >
        </template>
        <template v-if="active" #empty-action>
          <Button variant="outline" size="sm" @click="clear">{{
            t('gl.clear')
          }}</Button>
        </template>
        <ul
          v-if="isWaiting"
          class="space-y-2 max-w-4xl"
          data-test="waiting-list"
        >
          <li v-for="r in waits" :key="r.id" data-test="row">
            <Card
              :as="RouterLink"
              :to="{ name: 'detail', params: { id: r.id } }"
              class="s-apr-waits block p-3 sm:p-4 hover:bg-hover"
            >
              <div
                class="
                  flex flex-wrap
                  items-start
                  justify-between
                  gap-x-4 gap-y-1
                "
              >
                <p class="font-semibold min-w-0 break-words">
                  {{ r.docType }} {{ r.doc }}
                  <Badge
                    v-if="r.action === 'cancel'"
                    variant="danger"
                    class="ml-1"
                    >{{ t('action.cancel') }}</Badge
                  >
                </p>
                <p class="font-semibold tnum whitespace-nowrap">
                  {{ amt(r.total, currency) }} {{ currency }}
                </p>
              </div>
              <p class="text-sm text-text-muted mt-1 break-words">
                {{ r.party }} ·
                <span class="whitespace-nowrap">{{ day(r.date) }}</span> ·
                {{ t('inbox.askedAt', { when: when(r.askedAt) }) }} ·
                <template v-if="r.daysAgo"
                  ><span class="whitespace-nowrap">{{
                    tn('inbox.daysAgo', r.daysAgo)
                  }}</span>
                  · </template
                ><span class="id whitespace-nowrap">{{ r.id }}</span>
              </p>
              <p
                v-if="r.changed"
                class="text-sm font-semibold text-status-danger-fg mt-1"
                data-test="row-not-current"
              >
                ⚠ {{ t('inbox.changedSingle') }}
              </p>
              <p v-if="r.note" class="s-apr-agent text-sm mt-2">
                <span class="font-semibold not-italic">{{
                  t('inbox.agentNote')
                }}</span>
                {{ r.note }}
              </p>
            </Card>
          </li>
        </ul>
        <ul v-else class="space-y-2 max-w-4xl" data-test="list">
          <li v-for="r in shown" :key="r.id" data-test="row">
            <Card
              :as="RouterLink"
              :to="{ name: 'detail', params: { id: r.id } }"
              class="block p-3 sm:p-4 hover:bg-hover"
            >
              <div
                class="
                  flex flex-wrap
                  items-start
                  justify-between
                  gap-x-4 gap-y-1
                "
              >
                <p class="font-semibold min-w-0 break-words">
                  {{ r.docType }} {{ r.doc }}
                </p>
                <p class="font-semibold tnum whitespace-nowrap">
                  {{ amt(r.total, currency) }} {{ currency }}
                </p>
              </div>
              <p class="text-sm text-text-muted mt-1 break-words">
                <template v-if="r.party">{{ r.party }} · </template
                ><span class="whitespace-nowrap">{{ day(r.date) }}</span> ·
                <span class="id whitespace-nowrap">{{ r.id }}</span>
              </p>
              <div class="flex flex-wrap items-center gap-2 mt-2">
                <StatusBadge :status="r.status" />
                <span class="text-sm text-text-muted">{{
                  t(
                    r.status === 'approved'
                      ? 'inbox.approvedBy'
                      : 'inbox.rejectedBy',
                    { name: r.decidedBy }
                  )
                }}</span>
              </div>
            </Card>
          </li>
        </ul>
        <Pager :total="found.length" class="mt-4">
          <template #count>{{
            isWaiting
              ? tn('inbox.pager.waiting', found.length)
              : `${num(found.length)} decided`
          }}</template>
        </Pager>
      </StateBlock>
    </div>
  </main>
</template>

<style>
/* As the list's own (pages/ApprovalList.vue): what waits has the warning
   edge, and the agent's note its own colour. */
.s-apr-waits {
  border-left: 3px solid var(--color-status-warn-border);
}
.s-apr-agent {
  border-left: 2px solid var(--color-role-agent-border);
  padding-left: 0.5rem;
  font-style: italic;
  color: var(--color-role-agent-fg);
  overflow-wrap: anywhere;
}
</style>
