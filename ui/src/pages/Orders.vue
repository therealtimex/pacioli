<script setup lang="ts">
/**
 * #47 sales and purchase orders (GET /api/view/orders, agent-dev's
 * list_orders): by side, and open (confirmed with something left), to
 * deliver, to bill or all. Each order with its party, dates, its state in
 * words and what is left on it. Read-only: an order never posts; the agent
 * drafts the invoices and transfers made from it, which are approved like
 * any other document.
 *
 * Task ga2 (G3 area 2, issue 144): the List template. PageHeader (title,
 * intro, Refresh), the two tabs, then the table in StateBlock, 25 a page
 * with Pager (the page in the address, the side kept; a new tab starts at
 * page 1).
 *
 * Task ls1 (issue 148): the List template's search box, the tab's own row
 * under the tabs, never folded (the page's only filter): part of the
 * number or the party (customer or supplier), read by the server
 * (capitals and accents ignored), kept in the address (`?search=`,
 * lib/listSearch) and by a new tab. A new search starts at page 1 and
 * keeps the rows shown, dimmed, until its answer.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ORDER_FILTERS,
  linesLeft,
  orderShownKey,
  type OrderFilter,
  type OrderListRow,
  type OrderSide,
  type OrdersView,
} from '../lib/orders';
import { t, tn } from '../lib/session';
import { amt, day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { documentTone, orderStateTone } from '../lib/statusTone';
import { focusFirstFilter, useListPage } from '../lib/listPage';
import {
  keepSearch,
  searchEcho,
  searchSaid,
  useListSearch,
} from '../lib/listSearch';
import { errorWords } from '../lib/pageState';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import ListSearchBox from '../components/ListSearchBox.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Notice from '../components/ui/Notice.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';

usePageTitle(() => t('orders.title'));
const route = useRoute();
const router = useRouter();
const side = computed<OrderSide>(() =>
  route.query.side === 'purchase' ? 'purchase' : 'sales'
);
const filter = computed<OrderFilter>(() =>
  ORDER_FILTERS.includes(route.query.show as OrderFilter)
    ? (route.query.show as OrderFilter)
    : 'open'
);
const { search, box, commit, typed } = useListSearch();
const orders = useLoad(
  async () =>
    (
      await api.view<{ orders: OrdersView }>(token(), 'orders', {
        side: side.value,
        filter: filter.value,
        ...(search.value ? { search: search.value } : {}),
        limit: '500',
      })
    ).orders
);
function setQuery(next: { side?: OrderSide; show?: OrderFilter }) {
  const s = next.side ?? side.value;
  const f = next.show ?? filter.value;
  // A new tab keeps the search (task ls1) and starts at page 1.
  void router.replace({
    query: keepSearch(route.query, {
      ...(s === 'purchase' ? { side: 'purchase' } : {}),
      ...(f === 'open' ? {} : { show: f }),
    }),
  });
}
onMounted(orders.load);
watch([side, filter], () => void orders.load());
/**
 * Task ls1 (Product/UX ls1 S2-1): a new search keeps what is shown, dimmed
 * and aria-busy, until its answer; never the skeleton on each pause.
 */
watch(search, () => void orders.load({ keep: true }));
const searching = computed(
  () => orders.loading.value && !!orders.data.value
);
/** Clear search: the search goes; focus back in the box. */
function clearSearch() {
  box.value = '';
  commit();
  focusFirstFilter('orders-search');
}

/**
 * Its state in words while confirmed, else its status; words only (#75,
 * lead r111): a word with no key leaves the cell empty, never raw.
 */
function shown(o: OrderListRow) {
  const k = orderShownKey(o);
  return k ? t(k) : '';
}
/**
 * #76 S4-3: the documents' status colours (lib/statusTone); a confirmed
 * order's progress as on its page (orderStateTone, #76 v2).
 */
const tone = (o: OrderListRow) =>
  o.status === 'confirmed' ? orderStateTone(o.state) : documentTone(o.status);

/** Task ga2: 25 a page; a new page moves focus to the list. */
const { page, shown: onPage, total } = useListPage(
  () => orders.data.value?.orders ?? [],
  '#orders-panel'
);
/** Issue 332: the view counts them all and gives at most 500. */
const all = computed(() => orders.data.value?.count ?? total.value);
/** StateBlock's state: a failure, still loading, nothing here, or rows. */
const block = computed(() => {
  if (orders.error.value) return 'error';
  if (!orders.data.value) return 'loading';
  return orders.data.value.orders.length ? 'ready' : 'empty';
});
/** Product/UX ls1 S2-1: the search status line's words (searchSaid). */
const said = computed(() =>
  searchSaid(
    search.value,
    block.value === 'empty' && !orders.loading.value,
    (text) => t('search.empty', { text })
  )
);
/** Refresh: read again, keeping the rows shown until the answer. */
const refresh = () =>
  orders.loading.value ? undefined : orders.load({ keep: true });
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="orders">
    <PageHeader :title="t('orders.title')" :intro="t('orders.intro')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="orders.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <Tabs
      :model-value="side"
      :items="[
        {
          value: 'sales',
          label: t('orders.side.sales'),
          attrs: { 'data-side': 'sales' },
        },
        {
          value: 'purchase',
          label: t('orders.side.purchase'),
          attrs: { 'data-side': 'purchase' },
        },
      ]"
      :label="t('orders.side.label')"
      id-base="orders-side"
      controls="orders-panel"
      @update:model-value="(s) => setQuery({ side: s as OrderSide })"
    />
    <Tabs
      :model-value="filter"
      :items="
        ORDER_FILTERS.map((f) => ({
          value: f,
          label: t(`orders.filter.${f}`),
          attrs: { 'data-filter': f },
        }))
      "
      :label="t('orders.filter.label')"
      id-base="orders-filter"
      controls="orders-panel"
      @update:model-value="(f) => setQuery({ show: f as OrderFilter })"
    />
    <div
      id="orders-panel"
      role="tabpanel"
      :aria-labelledby="`orders-filter-${filter}`"
      class="space-y-3"
    >
      <!-- Task ls1 (Product/UX ls1 Q1, S3-1): the search is the tab's own
           row, under the tabs, never folded behind Filters: the page's
           only filter. Clear beside it while it's set (as Contacts). -->
      <div class="flex flex-wrap items-end gap-x-2 gap-y-1">
        <ListSearchBox
          id="orders-search"
          :label="t('search.orders.label')"
          :model-value="box"
          @update:model-value="
            (v) => {
              box = v;
              typed();
            }
          "
          @submit="commit"
        />
        <Button
          v-if="search"
          variant="link"
          size="sm"
          type="button"
          data-test="search-clear-row"
          @click="clearSearch"
          >{{ t('search.clear') }}</Button
        >
      </div>
      <!-- Product/UX ls1 S2-1: says "nothing matches" to a screen reader;
           always here, outside the busy wrapper below. -->
      <p class="sr-only" role="status" data-test="search-said">{{ said }}</p>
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
          :rows="4"
          :error="errorWords(orders.error.value)"
          retry-focus="block"
          @retry="orders.load"
        >
          <template #empty
            ><span data-test="orders-empty">{{
              search
                ? t('search.empty', { text: searchEcho(search) })
                : t(`orders.empty.${filter}`)
            }}</span></template
          >
          <template v-if="search" #empty-description>{{
            t('search.emptyHelp')
          }}</template>
          <template v-if="search" #empty-action>
            <Button
              variant="outline"
              size="sm"
              data-test="search-clear"
              @click="clearSearch"
              >{{ t('search.clear') }}</Button
            >
          </template>
          <table
            class="tbl tbl-cards tbl-cards-md"
            role="table"
            data-test="orders-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('orders.col.order') }}</th>
                <th role="columnheader">{{ t('ledger.col.date') }}</th>
                <th role="columnheader">
                  {{
                    side === 'purchase'
                      ? t('orders.col.supplier')
                      : t('orders.col.customer')
                  }}
                </th>
                <th role="columnheader">{{ t('orders.col.expected') }}</th>
                <th role="columnheader">{{ t('orders.col.state') }}</th>
                <th class="num" role="columnheader">
                  {{ t('orders.col.total') }}
                </th>
                <th role="columnheader">{{ t('orders.col.left') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="o in onPage"
                :key="o.name"
                role="row"
                :data-order="o.name"
                data-test="order-row"
              >
                <td class="whitespace-nowrap" role="cell">
                  <router-link
                    :to="{ name: 'order', params: { name: o.name } }"
                    class="link id"
                    data-test="order-link"
                    >{{ o.name }}</router-link
                  >
                </td>
                <td
                  class="whitespace-nowrap"
                  role="cell"
                  :data-label="t('ledger.col.date')"
                >
                  {{ day(o.date) }}
                </td>
                <td
                  class="break-words"
                  role="cell"
                  :data-label="
                    side === 'purchase'
                      ? t('orders.col.supplier')
                      : t('orders.col.customer')
                  "
                >
                  {{ o.party }}
                </td>
                <td
                  class="whitespace-nowrap"
                  role="cell"
                  :data-label="t('orders.col.expected')"
                >
                  {{ o.expectedDate ? day(o.expectedDate) : '—' }}
                </td>
                <td
                  role="cell"
                  :class="{ 'cell-none': !shown(o) }"
                  :data-label="t('orders.col.state')"
                >
                  <Badge
                    v-if="shown(o)"
                    :variant="tone(o)"
                    data-test="order-state"
                    >{{ shown(o) }}</Badge
                  >
                </td>
                <td class="num" role="cell" :data-label="t('orders.col.total')">
                  {{ amt(o.grandTotal) }}
                  <span v-if="o.currency" class="text-text-muted text-xs">{{
                    o.currency
                  }}</span>
                </td>
                <td
                  role="cell"
                  :data-label="t('orders.col.left')"
                  data-test="order-left"
                >
                  <template v-if="o.status === 'confirmed'">
                    <span v-if="linesLeft(o.lines).toDeliver" class="block">{{
                      tn(
                        side === 'purchase'
                          ? 'orders.left.toReceive'
                          : 'orders.left.toDeliver',
                        linesLeft(o.lines).toDeliver
                      )
                    }}</span>
                    {{ ' ' }}
                    <span v-if="linesLeft(o.lines).toBill" class="block">{{
                      tn('orders.left.toBill', linesLeft(o.lines).toBill)
                    }}</span>
                    <span
                      v-if="
                        !linesLeft(o.lines).toDeliver &&
                        !linesLeft(o.lines).toBill
                      "
                      class="text-text-muted"
                      >{{ t('orders.left.none') }}</span
                    >
                  </template>
                  <span v-else class="text-text-muted">—</span>
                </td>
              </tr>
            </tbody>
          </table>
          <Pager :total="total" :page="page" class="mt-4">
            <template #count>{{ tn('orders.count', all) }}</template>
          </Pager>
          <Notice
            v-if="all > total"
            level="note"
            class="mt-2"
            data-test="orders-cut"
            >{{ t('list.cut', { shown: total, count: all }) }}</Notice
          >
        </StateBlock>
      </div>
    </div>
  </main>
</template>
