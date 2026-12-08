<script setup lang="ts">
/**
 * #47 sales and purchase orders (GET /api/view/orders, agent-dev's
 * list_orders): by side, and open (confirmed with something left), to
 * deliver, to bill or all. Each order with its party, dates, its state in
 * words and what is left on it. Read-only: an order never posts; the agent
 * drafts the invoices and transfers made from it, which are approved like
 * any other document.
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
import { documentTone } from '../lib/statusTone';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Skeleton from '../components/ui/Skeleton.vue';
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
const orders = useLoad(
  async () =>
    (
      await api.view<{ orders: OrdersView }>(token(), 'orders', {
        side: side.value,
        filter: filter.value,
        limit: '500',
      })
    ).orders
);
function setQuery(next: { side?: OrderSide; show?: OrderFilter }) {
  const s = next.side ?? side.value;
  const f = next.show ?? filter.value;
  void router.replace({
    query: {
      ...(s === 'purchase' ? { side: 'purchase' } : {}),
      ...(f === 'open' ? {} : { show: f }),
    },
  });
}
onMounted(orders.load);
watch([side, filter], () => void orders.load());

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
 * order is green once completed, blue while under way.
 */
const tone = (o: OrderListRow) =>
  o.status === 'confirmed' && o.state === 'completed'
    ? 'success'
    : documentTone(o.status);
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="orders">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('orders.title') }}</h1>
      <p class="text-text-muted">{{ t('orders.intro') }}</p>
    </div>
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
    <Alert v-if="orders.error.value" tone="error">{{
      orders.error.value
    }}</Alert>
    <Skeleton
      v-if="orders.loading.value && !orders.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <div
      v-if="orders.data.value"
      id="orders-panel"
      role="tabpanel"
      :aria-labelledby="`orders-filter-${filter}`"
      class="space-y-2"
    >
      <p
        v-if="!orders.data.value.orders.length"
        class="text-text-muted"
        data-test="orders-empty"
      >
        {{ t(`orders.empty.${filter}`) }}
      </p>
      <table
        v-else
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
            <th class="num" role="columnheader">{{ t('orders.col.total') }}</th>
            <th role="columnheader">{{ t('orders.col.left') }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="o in orders.data.value.orders"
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
                    !linesLeft(o.lines).toDeliver && !linesLeft(o.lines).toBill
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
    </div>
  </main>
</template>
