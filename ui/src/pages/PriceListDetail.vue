<script setup lang="ts">
/** #14 one price list (GET /api/view/price-lists/:name): its rates by item and unit. */
import { onMounted, watch } from 'vue';
import type { PriceListView } from '../lib/catalog';
import { t } from '../lib/session';
import { amt } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Skeleton from '../components/ui/Skeleton.vue';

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
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="price-list">
    <router-link :to="{ name: 'prices' }" class="link">{{
      t('prices.back')
    }}</router-link>
    <Alert v-if="list.error.value" tone="error">{{ list.error.value }}</Alert>
    <Skeleton
      v-if="list.loading.value && !list.data.value"
      :label="t('app.loading')"
      :lines="3"
    />
    <template v-if="list.data.value">
      <header class="flex flex-wrap items-center gap-3">
        <h1 class="text-2xl font-semibold break-words">
          {{ list.data.value.name }}
        </h1>
        <Badge :variant="list.data.value.enabled ? 'success' : 'outline'">{{
          t(list.data.value.enabled ? 'prices.enabled' : 'prices.disabled')
        }}</Badge>
      </header>
      <p class="text-text-muted">
        {{ t(`prices.for.${list.data.value.for}`) }}
      </p>
      <p v-if="!list.data.value.prices.length" class="text-text-muted">
        {{ t('prices.noRates') }}
      </p>
      <table
        v-else
        class="tbl tbl-cards"
        role="table"
        data-test="price-list-rates"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('doc.col.item') }}</th>
            <th role="columnheader">{{ t('units.col.unit') }}</th>
            <th class="num" role="columnheader">{{ t('doc.col.rate2') }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr v-for="(p, i) in list.data.value.prices" :key="i" role="row">
            <td class="break-words" role="cell">{{ p.item }}</td>
            <td role="cell" :data-label="t('units.col.unit')">{{ p.unit }}</td>
            <td class="num" role="cell" :data-label="t('doc.col.rate2')">
              {{ amt(p.rate) }}
            </td>
          </tr>
        </tbody>
      </table>
    </template>
  </main>
</template>
