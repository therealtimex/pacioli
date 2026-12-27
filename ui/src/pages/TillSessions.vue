<script setup lang="ts">
/**
 * #21, `#/till/sessions` (GET api/view/till-sessions): every
 * till session, newest first: open, closing requested (awaiting approval),
 * approved, posted or rejected; its batch; and, once posted, whether the
 * ledger ties to what was approved (the session's page shows the tie).
 *
 * Task ga5 (G3 area 4, issue 160): the List template. "Back to the till" is
 * an outline action beside Refresh (Product/UX ga5 Q4); Status is the
 * FilterBar's one filter (on change; Clear: all); the sessions load in a
 * StateBlock, 25 a page with their count; the table is cards while the
 * content is under 52 rem (nine columns scrolled from 480 to 1024 with the
 * menu open).
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  TILL_STATUSES,
  tillLabel,
  tillStatusKey,
  type TillSessionRow,
} from '../lib/till';
import { session, t, tn } from '../lib/session';
import { plain } from '../lib/ownerWords';
import { amt, whenBare, zoned } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { focusFirstFilter, useListPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import { tillBadgeVariant } from '../lib/tillBadge';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Label from '../components/ui/Label.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import OwnerRunLine from '../components/till/OwnerRunLine.vue';
import CashierMark from '../components/till/CashierMark.vue';

usePageTitle(() => t('till.sessions.title'));

const route = useRoute();
const router = useRouter();
const status = computed(() =>
  typeof route.query.status === 'string' ? route.query.status : ''
);
const rows = useLoad(
  async () =>
    (
      await api.view<{ sessions: TillSessionRow[] }>(token(), 'till-sessions', {
        status: status.value,
      })
    ).sessions
);
onMounted(rows.load);
watch(status, () => void rows.load());
// A new status starts at page 1 (no `page`).
function setStatus(v: string) {
  const rest = { ...route.query };
  delete rest.page;
  void router.replace({ query: { ...rest, status: v || undefined } });
}
/**
 * Product/UX ga5 ask 2 S3-1: Clear (the FilterBar's, the empty state's)
 * leaves focus on the status filter, as General ledger's does.
 */
function clearStatus() {
  setStatus('');
  focusFirstFilter('till-status');
}
const block = computed(() => {
  if (rows.error.value) return 'error';
  if (!rows.data.value) return 'loading';
  return rows.data.value.length ? 'ready' : 'empty';
});
const { page, shown, total } = useListPage(
  () => rows.data.value ?? [],
  '[data-test="till-sessions-table"]'
);
const refresh = () =>
  rows.loading.value ? undefined : rows.load({ keep: true });
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="till-sessions">
    <!-- #65 P2: a cashier gets their own sessions only (the server's). -->
    <PageHeader :title="t('till.sessions.title')">
      <template #intro
        ><span data-test="till-sessions-intro">{{
          t(
            session.role === 'cashier'
              ? 'till.sessions.introCashier'
              : plain('till.sessions.intro')
          )
        }}</span></template
      >
      <template #actions>
        <Button variant="outline" :to="{ name: 'till' }" data-test="to-till">{{
          t('till.toTill')
        }}</Button>
        <Button
          variant="ghost"
          :aria-busy="rows.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <OwnerRunLine />
    <FilterBar
      :active="status ? 1 : 0"
      id-base="till-sessions-filters"
      @clear="clearStatus"
    >
      <div class="space-y-1">
        <Label for="till-status">{{ t('till.sessions.status') }}</Label>
        <Select
          id="till-status"
          :model-value="status"
          size="sm"
          data-test="till-status"
          @update:model-value="setStatus"
        >
          <option value="">{{ t('till.sessions.all') }}</option>
          <option v-for="s in TILL_STATUSES" :key="s" :value="s">
            {{ t(`till.status.${s}`) }}
          </option>
        </Select>
      </div>
    </FilterBar>
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(rows.error.value)"
      retry-focus="block"
      @retry="rows.load"
    >
      <template #empty
        ><span data-test="till-sessions-none">{{
          status ? t('till.sessions.noneFiltered') : t('till.sessions.none')
        }}</span></template
      >
      <template v-if="status" #empty-action>
        <Button variant="outline" size="sm" @click="clearStatus">{{
          t('gl.clear')
        }}</Button>
      </template>
      <Card as="div" class="overflow-x-auto">
        <table
          class="tbl tbl-cards tbl-cards-content"
          role="table"
          data-test="till-sessions-table"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('till.col.session') }}</th>
              <th role="columnheader">{{ t('till.col.till') }}</th>
              <th role="columnheader">{{ t('till.col.cashier') }}</th>
              <th role="columnheader">{{ zoned(t('till.col.opened')) }}</th>
              <th role="columnheader">{{ zoned(t('till.col.closed')) }}</th>
              <th class="num" role="columnheader">{{ t('till.col.sales') }}</th>
              <th class="num" role="columnheader">{{ t('till.col.total') }}</th>
              <th role="columnheader">{{ t('till.col.status') }}</th>
              <th role="columnheader">{{ t('till.col.tie') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="r in shown"
              :key="r.name"
              role="row"
              :data-session="r.name"
              data-test="till-session-row"
            >
              <td role="cell">
                <router-link
                  class="link id whitespace-nowrap"
                  :to="{ name: 'till-session', params: { name: r.name } }"
                  >{{ r.name }}</router-link
                >
              </td>
              <td role="cell" :data-label="t('till.col.till')">
                {{ tillLabel(r.till) }}
              </td>
              <td
                role="cell"
                :data-label="t('till.col.cashier')"
                data-test="till-session-cashier"
              >
                {{ r.cashier }}<CashierMark :login="r.cashierLogin" />
              </td>
              <td
                class="tnum"
                role="cell"
                :data-label="zoned(t('till.col.opened'))"
              >
                {{ whenBare(r.openedAt) }}
              </td>
              <td
                class="tnum"
                role="cell"
                :data-label="zoned(t('till.col.closed'))"
              >
                {{ whenBare(r.closedAt) }}
              </td>
              <td class="num" role="cell" :data-label="t('till.col.sales')">
                {{ r.sales }}
              </td>
              <td class="num" role="cell" :data-label="t('till.col.total')">
                {{ amt(r.total, r.currency) }}
              </td>
              <td role="cell" :data-label="t('till.col.status')">
                <Badge :variant="tillBadgeVariant(r.status)">{{
                  t(
                    r.needsRequest
                      ? 'status.unverifiable'
                      : tillStatusKey(r.status) ?? r.status
                  )
                }}</Badge>
                {{ ' ' }}
                <!-- A cashier doesn't open approvals: the id only. -->
                <span
                  v-if="r.batch && session.role === 'cashier'"
                  class="id ml-1 text-sm whitespace-nowrap"
                  data-test="till-session-batch"
                  >{{ r.batch }}</span
                >
                <router-link
                  v-else-if="r.batch"
                  class="link id ml-1 text-sm whitespace-nowrap"
                  :to="{ name: 'detail', params: { id: r.batch } }"
                  data-test="till-session-batch"
                  >{{ r.batch }}</router-link
                >
              </td>
              <td
                role="cell"
                :data-label="t('till.col.tie')"
                data-test="till-session-tie"
              >
                <span v-if="r.ties === null" class="text-text-muted">{{
                  t('till.tie.notYet')
                }}</span>
                <span v-else-if="r.ties" class="text-status-success-fg"
                  >✓ {{ t('till.tie.ties') }}</span
                >
                <span v-else class="text-status-danger-fg font-semibold"
                  >⚠ {{ t('till.tie.differs') }}</span
                >
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      <Pager :total="total" :page="page" class="mt-4">
        <template #count>{{ tn('till.sessions.count', total) }}</template>
      </Pager>
    </StateBlock>
  </main>
</template>
