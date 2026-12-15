<script setup lang="ts">
/**
 * r22: the stock balance (#18, GET /api/view/stock-balance?asOf&item&
 * location): quantity and value of each item at each location as at a
 * date, the total, and the valuation method. The date and the filters are
 * in the address. The view's figures only. A filter or date the view
 * refuses is said at its field.
 *
 * Task ga7 (G3 area 8, issue 164): the Report template. PageHeader; one
 * FilterBar that is one form (As at, Item, Location, Apply), as General
 * ledger (Product/UX ga3 Q3); the valuation method as a note under it;
 * StateBlock for loading, failed and empty; the whole table, its total of
 * every row (no Pager).
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { valuationKey, type StockBalanceView } from '../lib/stock';
import { refusalFocus, sameQuery, viewFieldIssues } from '../lib/fieldRefusal';
import { t } from '../lib/session';
import { amt, day, isIsoDate, num, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import { focusFirstFilter } from '../lib/listPage';
import { reportState } from '../lib/reportPage';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import DateField from '../components/ui/DateField.vue';
import FieldError from '../components/ui/FieldError.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const route = useRoute();
const router = useRouter();
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string) : '';
const asOf = computed(() => q('asOf') || today());
const form = ref({ asOf: asOf.value, item: q('item'), location: q('location') });
watch(
  () => route.query,
  () => (form.value = { asOf: asOf.value, item: q('item'), location: q('location') })
);
function apply() {
  const f = form.value;
  const query = {
    ...route.query,
    asOf: f.asOf || undefined,
    item: f.item.trim() || undefined,
    location: f.location.trim() || undefined,
  };
  // Task vf1: a refusal of what the owner applied takes focus to its field.
  refusedFocus.applied(sameQuery(route.query, query));
  void router.replace({ query });
}
/** Clear: today, every item and place, at once. */
function clear() {
  void router.replace({ query: {} });
  focusFirstFilter('stock-as-of');
}
/** The filters set: an item, a place, a date other than today. */
const active = computed(
  () =>
    (q('asOf') && q('asOf') !== today() ? 1 : 0) +
    (q('item') ? 1 : 0) +
    (q('location') ? 1 : 0)
);
/** The view's refusals, by field, in the owner's words (task vf1). */
const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus(
  { asOf: 'stock-as-of', item: 'stock-item', location: 'stock-location' },
  fieldErrors
);

const balance = useLoad(async () => {
  fieldErrors.value = {};
  const moveFocus = refusedFocus.take();
  try {
    return (
      await api.view<{ stockBalance: StockBalanceView }>(
        token(),
        'stock-balance',
        {
          asOf: asOf.value,
          item: q('item') || undefined,
          location: q('location') || undefined,
        }
      )
    ).stockBalance;
  } catch (err) {
    const issues = viewFieldIssues(err);
    if (!issues) throw err;
    fieldErrors.value = issues;
    if (moveFocus) refusedFocus.focus();
    return null;
  }
});
// The items and places to choose from: the unfiltered balance at the date.
const all = useLoad(async () =>
  (
    await api.view<{ stockBalance: StockBalanceView }>(token(), 'stock-balance', {
      asOf: asOf.value,
    })
  ).stockBalance
);
const items = computed(() => [...new Set((all.data.value?.rows ?? []).map((r) => r.item))]);
const locations = computed(() => [
  ...new Set((all.data.value?.rows ?? []).map((r) => r.location)),
]);
const refused = computed(() => Object.keys(fieldErrors.value).length > 0);
const block = computed(() =>
  reportState(
    { data: balance.data.value, error: balance.error.value },
    !balance.data.value?.rows.length
  )
);
const method = computed(() => {
  const m = balance.data.value?.valuationMethod ?? '';
  const k = valuationKey(m);
  return k ? t(k) : m;
});
onMounted(() => {
  void balance.load();
  void all.load();
});
watch(
  () => route.query,
  () => {
    void balance.load();
    void all.load();
  }
);
/**
 * Task ga7: a date that isn't a whole date is said by its DateField (the
 * form it wants, Product/UX w1212 S2-1: one message), as soon as it is
 * fully typed; the view's refusal of it is then not said again. Shorter
 * (2026-6-30), DateField says nothing until it is left, so the page does.
 */
const dateSaysIt = (v: string) => v.length >= 10 && !isIsoDate(v);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="stock-balance">
    <PageHeader
      :title="t('stock.balance.title')"
      :intro="t('stock.balance.intro')"
    />
    <!-- Product/UX ga3 Q3: one form; Enter or Apply applies every field. -->
    <form data-test="stock-form" novalidate @submit.prevent="apply">
      <FilterBar
        :active="active"
        id-base="stock-filters"
        :expanded="block === 'empty' || refused"
        @clear="clear"
      >
        <div class="space-y-1" data-field="asOf">
          <Label for="stock-as-of">{{ t('assets.asOf') }}</Label>
          <DateField
            id="stock-as-of"
            v-model="form.asOf"
            size="sm"
            :aria-invalid="fieldErrors.asOf ? 'true' : undefined"
            data-test="stock-as-of"
          />
          <FieldError
            v-if="fieldErrors.asOf && !dateSaysIt(asOf)"
            field="asOf"
            >{{ fieldErrors.asOf }}</FieldError
          >
        </div>
        <div class="space-y-1" data-field="item">
          <Label for="stock-item">{{ t('doc.col.item') }}</Label>
          <Input
            id="stock-item"
            v-model="form.item"
            size="sm"
            list="stock-items"
            autocomplete="off"
            :aria-invalid="!!fieldErrors.item"
            data-test="stock-item"
          />
          <datalist id="stock-items">
            <option v-for="i in items" :key="i" :value="i" />
          </datalist>
          <FieldError v-if="fieldErrors.item" field="item">{{
            fieldErrors.item
          }}</FieldError>
        </div>
        <div class="space-y-1" data-field="location">
          <Label for="stock-location">{{ t('stock.col.location') }}</Label>
          <Input
            id="stock-location"
            v-model="form.location"
            size="sm"
            list="stock-locations"
            autocomplete="off"
            :aria-invalid="!!fieldErrors.location"
            data-test="stock-location"
          />
          <datalist id="stock-locations">
            <option v-for="l in locations" :key="l" :value="l" />
          </datalist>
          <FieldError v-if="fieldErrors.location" field="location">{{
            fieldErrors.location
          }}</FieldError>
        </div>
        <Button
          variant="outline"
          size="sm"
          type="submit"
          data-test="stock-apply"
          >{{ t('period.apply') }}</Button
        >
      </FilterBar>
    </form>
    <Notice v-if="balance.data.value" level="note" data-test="stock-method">{{
      t('stock.asAtMethod', { date: day(balance.data.value.asOf), method })
    }}</Notice>
    <StateBlock
      v-if="!refused"
      :state="block"
      :rows="4"
      :error="errorWords(balance.error.value)"
      retry-focus="block"
      @retry="balance.load"
    >
      <template #empty>
        <span data-test="stock-none">{{
          t('stock.balance.none', {
            date: day(balance.data.value?.asOf ?? asOf),
          })
        }}</span>
      </template>
      <template v-if="active" #empty-action>
        <Button
          variant="outline"
          data-test="stock-empty-clear"
          @click="clear"
          >{{ t('gl.clear') }}</Button
        >
      </template>
      <template v-if="balance.data.value">
        <Card as="div" class="overflow-x-auto">
          <table
            class="tbl tbl-cards"
            role="table"
            data-test="stock-balance-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('doc.col.item') }}</th>
                <th role="columnheader">{{ t('stock.col.location') }}</th>
                <th class="num" role="columnheader">
                  {{ t('doc.col.quantity') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('stock.col.value') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="(r, i) in balance.data.value.rows"
                :key="i"
                role="row"
                :data-item="r.item"
                :data-location="r.location"
                data-test="stock-row"
              >
                <td class="break-words" role="cell">
                  {{ r.item }}
                  <router-link
                    v-if="r.batch"
                    class="block text-xs link"
                    :to="{
                      name: 'stock-trace',
                      query: { batch: r.batch, asOf: balance.data.value.asOf },
                    }"
                    data-test="stock-batch"
                    >{{ r.batch }}</router-link
                  >
                </td>
                <td
                  class="break-words"
                  role="cell"
                  :data-label="t('stock.col.location')"
                >
                  {{ r.location }}
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('doc.col.quantity')"
                  data-test="stock-quantity"
                >
                  {{ num(r.quantity) }}
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('stock.col.value')"
                  data-test="stock-value"
                >
                  {{ amt(r.value) }}
                </td>
              </tr>
              <tr
                role="row"
                class="font-semibold bg-surface-subtle"
                data-test="stock-total"
              >
                <td role="cell">{{ t('stock.total') }}</td>
                <td role="cell" class="cell-none"></td>
                <td role="cell" class="cell-none"></td>
                <td role="cell" class="num" :data-label="t('stock.col.value')">
                  {{ amt(balance.data.value.total) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <p class="text-sm">
          <router-link
            class="link"
            :to="{
              name: 'stock-tie',
              query: { asOf: balance.data.value.asOf },
            }"
            data-test="stock-to-tie"
            >{{ t('stock.toTie') }}</router-link
          >
        </p>
      </template>
    </StateBlock>
  </main>
</template>
