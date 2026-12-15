<script setup lang="ts">
/**
 * #14 price lists and #17 units, read-only, on one page with two tabs
 * (GET /api/view/price-lists, /api/view/units). Each price list opens its
 * rates by item and unit.
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (title,
 * intro, Refresh: the tab shown); Tabs stay the views; each tab's read in
 * StateBlock, the price lists' empty state today's words. No Pager here
 * (Product/UX ga6 S4-3): a company has a few price lists, and a handful of
 * units; a price list's rates keep theirs (PriceListDetail).
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { PriceListsView, UnitsView } from '../lib/catalog';
import { t } from '../lib/session';
import { num } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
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
/** The tab shown's read, for Refresh and StateBlock. */
const shownRead = computed(() => (tab.value === 'units' ? units : lists));
/** StateBlock's state for the price lists. */
const listsState = computed(() => {
  if (lists.error.value) return 'error';
  if (!lists.data.value) return 'loading';
  return lists.data.value.priceLists.length ? 'ready' : 'empty';
});
/** StateBlock's state for the units. */
const unitsState = computed(() => {
  if (units.error.value) return 'error';
  return units.data.value ? 'ready' : 'loading';
});
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="prices-units">
    <PageHeader :title="t('prices.title')" :intro="t('prices.intro')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="shownRead.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="load"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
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
        <StateBlock
          :state="listsState"
          :rows="3"
          :error="errorWords(lists.error.value)"
          retry-focus="block"
          @retry="lists.load"
        >
          <template #empty
            ><span data-test="prices-empty">{{
              t('prices.empty')
            }}</span></template
          >
          <table
            v-if="lists.data.value"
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
        </StateBlock>
      </template>

      <template v-else>
        <StateBlock
          :state="unitsState"
          :rows="3"
          :error="errorWords(units.error.value)"
          retry-focus="block"
          @retry="units.load"
        >
          <div v-if="units.data.value" class="space-y-3">
            <h2 class="font-semibold text-lg">{{ t('units.title') }}</h2>
            <table class="tbl tbl-cards" role="table" data-test="units">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('units.col.unit') }}</th>
                  <th role="columnheader">{{ t('units.col.quantities') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="u in units.data.value.units"
                  :key="u.name"
                  role="row"
                >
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
            <Notice level="note">{{ t('units.how') }}</Notice>
          </div>
        </StateBlock>
      </template>
    </div>
  </main>
</template>
