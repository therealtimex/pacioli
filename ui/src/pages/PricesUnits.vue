<script setup lang="ts">
/**
 * #14 price lists and #17 units, read-only, on one page with two tabs
 * (GET /api/view/price-lists, /api/view/units). Each price list opens its
 * rates by item and unit.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { PriceListsView, UnitsView } from '../lib/catalog';
import { t } from '../lib/session';
import { num } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';

const route = useRoute();
const router = useRouter();
const tab = computed<'prices' | 'units'>(() =>
  route.query.tab === 'units' ? 'units' : 'prices'
);
const lists = useLoad(
  async () =>
    (
      await api.view<{ priceLists: PriceListsView }>(token(), 'price-lists', {
        includeDisabled: 'true',
      })
    ).priceLists
);
const units = useLoad(
  async () => (await api.view<{ units: UnitsView }>(token(), 'units')).units
);
function load() {
  void (tab.value === 'units' ? units.load() : lists.load());
}
function setTab(v: 'prices' | 'units') {
  void router.replace({ query: v === 'prices' ? {} : { tab: v } });
}
onMounted(load);
watch(tab, load);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="prices-units">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('prices.title') }}</h1>
      <p class="text-text-muted">{{ t('prices.intro') }}</p>
    </div>
    <Tabs
      :model-value="tab"
      :items="[
        {
          value: 'prices',
          label: t('prices.tab.prices'),
          attrs: { 'data-tab': 'prices' },
        },
        {
          value: 'units',
          label: t('prices.tab.units'),
          attrs: { 'data-tab': 'units' },
        },
      ]"
      :label="t('prices.title')"
      id-base="prices-tab"
      controls="prices-panel"
      @update:model-value="(v) => setTab(v as 'prices' | 'units')"
    />

    <div
      id="prices-panel"
      role="tabpanel"
      :aria-labelledby="`prices-tab-${tab}`"
      class="space-y-3"
    >
      <template v-if="tab === 'prices'">
        <Alert v-if="lists.error.value" tone="error">{{
          lists.error.value
        }}</Alert>
        <Skeleton
          v-if="lists.loading.value && !lists.data.value"
          :label="t('app.loading')"
          :lines="3"
        />
        <template v-if="lists.data.value">
          <p v-if="!lists.data.value.priceLists.length" class="text-text-muted">
            {{ t('prices.empty') }}
          </p>
          <table
            v-else
            class="tbl tbl-cards"
            role="table"
            data-test="price-lists"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('prices.col.list') }}</th>
                <th role="columnheader">{{ t('prices.col.for') }}</th>
                <th class="num" role="columnheader">
                  {{ t('prices.col.rates') }}
                </th>
                <th role="columnheader">{{ t('prices.col.state') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="l in lists.data.value.priceLists"
                :key="l.name"
                role="row"
                :data-list="l.name"
              >
                <td class="break-words" role="cell">
                  <router-link
                    :to="{ name: 'price-list', params: { name: l.name } }"
                    class="link"
                    >{{ l.name }}</router-link
                  >
                </td>
                <td role="cell" :data-label="t('prices.col.for')">
                  {{ t(`prices.for.${l.for}`) }}
                </td>
                <td class="num" role="cell" :data-label="t('prices.col.rates')">
                  {{ l.prices }}
                </td>
                <td role="cell" :data-label="t('prices.col.state')">
                  <Badge :variant="l.enabled ? 'success' : 'outline'">{{
                    t(l.enabled ? 'prices.enabled' : 'prices.disabled')
                  }}</Badge>
                </td>
              </tr>
            </tbody>
          </table>
        </template>
      </template>

      <template v-else>
        <Alert v-if="units.error.value" tone="error">{{
          units.error.value
        }}</Alert>
        <Skeleton
          v-if="units.loading.value && !units.data.value"
          :label="t('app.loading')"
          :lines="3"
        />
        <template v-if="units.data.value">
          <h2 class="font-semibold text-lg">{{ t('units.title') }}</h2>
          <table class="tbl tbl-cards" role="table" data-test="units">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('units.col.unit') }}</th>
                <th role="columnheader">{{ t('units.col.quantities') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr v-for="u in units.data.value.units" :key="u.name" role="row">
                <td role="cell">{{ u.name }}</td>
                <td role="cell" :data-label="t('units.col.quantities')">
                  {{ t(u.whole ? 'units.whole' : 'units.fractions') }}
                </td>
              </tr>
            </tbody>
          </table>

          <h2 class="font-semibold text-lg">{{ t('units.conversions') }}</h2>
          <p
            v-if="!units.data.value.conversions.length"
            class="text-text-muted"
          >
            {{ t('units.noConversions') }}
          </p>
          <table
            v-else
            class="tbl tbl-cards tbl-cards-wide"
            role="table"
            data-test="conversions"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('doc.col.item') }}</th>
                <th role="columnheader">{{ t('units.col.conversion') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="c in units.data.value.conversions"
                :key="`${c.item}/${c.unit}`"
                role="row"
              >
                <td class="break-words" role="cell">{{ c.item }}</td>
                <td role="cell" :data-label="t('units.col.conversion')">
                  {{
                    t('units.factor', {
                      unit: c.unit,
                      factor: num(c.factor),
                      stockUnit: c.stockUnit,
                    })
                  }}
                </td>
              </tr>
            </tbody>
          </table>
          <p class="text-sm text-text-muted">{{ t('units.how') }}</p>
        </template>
      </template>
    </div>
  </main>
</template>
