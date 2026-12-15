<script setup lang="ts">
/**
 * #14 one price list (GET /api/view/price-lists/:name): its rates by item
 * and unit.
 *
 * Task ga6 (G3 area 7, issue 163): the Document template's header on a
 * List body. The title is the list's name from the address, so it shows
 * while loading; its status is Enabled or Disabled once read; its "for"
 * line is the intro; back goes where it was opened from, else to Prices &
 * units. The rates in StateBlock (an old link: not found), 25 a page with
 * Pager: a price list can hold thousands.
 */
import { computed, onMounted, watch } from 'vue';
import type { PriceListView } from '../lib/catalog';
import { t, tn } from '../lib/session';
import { amt } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { useBackLink } from '../lib/backLink';
import { useListPage } from '../lib/listPage';
import { errorWords, recordState } from '../lib/pageState';
import Badge from '../components/ui/Badge.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const props = defineProps<{ name: string }>();
const list = useLoad(
  async () =>
    (
      await api.view<{ priceList: PriceListView }>(
        token(),
        `price-lists/${encodeURIComponent(props.name)}`
      )
    ).priceList
);
onMounted(list.load);
watch(
  () => props.name,
  () => void list.load()
);
const { back } = useBackLink(() => ({
  to: { name: 'prices' },
  label: t('prices.title'),
}));
/** The list: not found (an old link), a failure, loading, or read. */
const state = computed(() =>
  recordState(Boolean(list.data.value), list.error.value)
);
const { page, shown, total } = useListPage(
  () => list.data.value?.prices ?? [],
  '#price-list-rates'
);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="price-list">
    <PageHeader
      :title="list.data.value?.name ?? name"
      :intro="list.data.value ? t(`prices.for.${list.data.value.for}`) : ''"
      :back="back"
    >
      <template v-if="list.data.value" #status>
        <Badge
          :variant="list.data.value.enabled ? 'success' : 'outline'"
          data-test="price-list-status"
          >{{
            t(list.data.value.enabled ? 'prices.enabled' : 'prices.disabled')
          }}</Badge
        >
      </template>
    </PageHeader>
    <StateBlock
      :state="state"
      :rows="4"
      :error="errorWords(list.error.value)"
      @retry="list.load"
    >
      <template #empty
        ><span data-test="not-found">{{ t('page.notFound') }}</span></template
      >
      <EmptyState
        v-if="!total"
        icon="folder-open"
        data-test="price-list-no-rates"
        >{{ t('prices.noRates') }}</EmptyState
      >
      <template v-else>
        <table
          id="price-list-rates"
          class="tbl tbl-cards"
          role="table"
          data-test="price-list-rates"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('doc.col.item') }}</th>
              <th role="columnheader">{{ t('units.col.unit') }}</th>
              <th class="num" role="columnheader">
                {{ t('doc.col.rate2') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr v-for="(p, i) in shown" :key="i" role="row">
              <td class="break-words" role="cell">{{ p.item }}</td>
              <td role="cell" :data-label="t('units.col.unit')">
                {{ p.unit }}
              </td>
              <td class="num" role="cell" :data-label="t('doc.col.rate2')">
                {{ amt(p.rate) }}
              </td>
            </tr>
          </tbody>
        </table>
        <Pager :total="total" :page="page" class="mt-4">
          <template #count>{{ tn('prices.rateCount', total) }}</template>
        </Pager>
      </template>
    </StateBlock>
  </main>
</template>
