<script setup lang="ts">
/**
 * r22: the stock balance (#18, GET /api/view/stock-balance?asOf&item&
 * location): quantity and value of each item at each location as at a
 * date, the total, and the valuation method. The date and the filters are
 * in the address. The view's figures only. A filter or date the view
 * refuses is said at its field.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { valuationKey, type StockBalanceView } from '../lib/stock';
import { refusalFocus, sameQuery, viewFieldIssues } from '../lib/fieldRefusal';
import { t } from '../lib/session';
import { amt, day, num, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';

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
</script>

<template>
  <main
    class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="stock-balance"
  >
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('stock.balance.title') }}</h1>
      <p class="text-text-muted">{{ t('stock.balance.intro') }}</p>
    </div>
    <form
      class="flex flex-wrap items-end gap-3"
      data-test="stock-form"
      novalidate
      @submit.prevent="apply"
    >
      <div class="space-y-1" data-field="asOf">
        <Label for="stock-as-of">{{ t('assets.asOf') }}</Label>
        <Input
          id="stock-as-of"
          v-model="form.asOf"
          type="date"
          size="sm"
          class="tnum"
          :aria-invalid="!!fieldErrors.asOf"
          data-test="stock-as-of"
        />
        <FieldError v-if="fieldErrors.asOf" field="asOf">{{
          fieldErrors.asOf
        }}</FieldError>
      </div>
      <div class="space-y-1" data-field="item">
        <Label for="stock-item">{{ t('doc.col.item') }}</Label>
        <Input
          id="stock-item"
          v-model="form.item"
          size="sm"
          list="stock-items"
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
      <Button variant="outline" size="sm" type="submit">{{
        t('period.apply')
      }}</Button>
    </form>
    <Alert v-if="balance.error.value" tone="error">{{
      balance.error.value
    }}</Alert>
    <Skeleton
      v-if="balance.loading.value && !balance.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <template v-if="balance.data.value">
      <p class="text-sm text-text-muted" data-test="stock-method">
        {{
          t('stock.asAtMethod', { date: day(balance.data.value.asOf), method })
        }}
      </p>
      <EmptyState v-if="!balance.data.value.rows.length" data-test="stock-none">
        {{ t('stock.balance.none', { date: day(balance.data.value.asOf) }) }}
      </EmptyState>
      <Card v-else as="div" class="overflow-x-auto">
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
          :to="{ name: 'stock-tie', query: { asOf: balance.data.value.asOf } }"
          data-test="stock-to-tie"
          >{{ t('stock.toTie') }}</router-link
        >
      </p>
    </template>
  </main>
</template>
