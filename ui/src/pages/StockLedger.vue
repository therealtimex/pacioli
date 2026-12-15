<script setup lang="ts">
/**
 * r22: the stock ledger (#18, GET /api/view/stock-ledger?toDate&fromDate&
 * item&location): every stock entry to a date (from a date), in valuation
 * order: date, item, location, the quantity in or out, the value it adds,
 * and the item's balance quantity and value at that place after it, each
 * with its document (a link). The dates and filters are in the address.
 * The view's figures only. A filter or date the view refuses is said at
 * its field.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { StockBalanceView, StockLedgerView } from '../lib/stock';
import { refusalFocus, sameQuery, viewFieldIssues } from '../lib/fieldRefusal';
import { t } from '../lib/session';
import { documentTypeName } from '../lib/docTypes';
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
const toDate = computed(() => q('toDate') || today());
const blank = () => ({
  fromDate: q('fromDate'),
  toDate: toDate.value,
  item: q('item'),
  location: q('location'),
});
const form = ref(blank());
watch(
  () => route.query,
  () => (form.value = blank())
);
function apply() {
  const f = form.value;
  const query = {
    ...route.query,
    fromDate: f.fromDate || undefined,
    toDate: f.toDate || undefined,
    item: f.item.trim() || undefined,
    location: f.location.trim() || undefined,
  };
  // Task vf1: a refusal of what the owner applied takes focus to its field.
  refusedFocus.applied(sameQuery(route.query, query));
  void router.replace({ query });
}
const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus(
  {
    fromDate: 'stock-from',
    toDate: 'stock-to',
    item: 'stock-item',
    location: 'stock-location',
  },
  fieldErrors
);
/** A field's refusal, read by name (a message, not a date). */
const issue = (f: string) => fieldErrors.value[f] ?? '';

const ledger = useLoad(async () => {
  fieldErrors.value = {};
  const moveFocus = refusedFocus.take();
  try {
    return (
      await api.view<{ stockLedger: StockLedgerView }>(
        token(),
        'stock-ledger',
        {
          toDate: toDate.value,
          fromDate: q('fromDate') || undefined,
          item: q('item') || undefined,
          location: q('location') || undefined,
        }
      )
    ).stockLedger;
  } catch (err) {
    const issues = viewFieldIssues(err);
    if (!issues) throw err;
    fieldErrors.value = issues;
    if (moveFocus) refusedFocus.focus();
    return null;
  }
});
// The items and places to choose from: the balance at the last date.
const all = useLoad(
  async () =>
    (
      await api.view<{ stockBalance: StockBalanceView }>(
        token(),
        'stock-balance',
        {
          asOf: toDate.value,
        }
      )
    ).stockBalance
);
const items = computed(() => [
  ...new Set((all.data.value?.rows ?? []).map((r) => r.item)),
]);
const locations = computed(() => [
  ...new Set((all.data.value?.rows ?? []).map((r) => r.location)),
]);
const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));
onMounted(() => {
  void ledger.load();
  void all.load();
});
watch(
  () => route.query,
  () => {
    void ledger.load();
    void all.load();
  }
);
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (s: unknown, c?: Record<string, unknown> | null) =>
  documentTypeName(t, s, c);
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="stock-ledger">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('stock.ledger.title') }}</h1>
      <p class="text-text-muted">{{ t('stock.ledger.intro') }}</p>
    </div>
    <form
      class="flex flex-wrap items-end gap-3"
      data-test="stock-form"
      novalidate
      @submit.prevent="apply"
    >
      <div class="space-y-1" data-field="fromDate">
        <Label for="stock-from">{{ t('stock.fromDate') }}</Label>
        <Input
          id="stock-from"
          v-model="form.fromDate"
          type="date"
          size="sm"
          class="tnum"
          :aria-invalid="!!fieldErrors.fromDate"
          data-test="stock-from"
        />
        <FieldError v-if="fieldErrors.fromDate" field="fromDate">{{
          issue('fromDate')
        }}</FieldError>
      </div>
      <div class="space-y-1" data-field="toDate">
        <Label for="stock-to">{{ t('stock.toDate') }}</Label>
        <Input
          id="stock-to"
          v-model="form.toDate"
          type="date"
          size="sm"
          class="tnum"
          :aria-invalid="!!fieldErrors.toDate"
          data-test="stock-to"
        />
        <FieldError v-if="fieldErrors.toDate" field="toDate">{{
          issue('toDate')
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
          issue('item')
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
          issue('location')
        }}</FieldError>
      </div>
      <Button variant="outline" size="sm" type="submit">{{
        t('period.apply')
      }}</Button>
    </form>
    <Alert v-if="ledger.error.value" tone="error">{{
      ledger.error.value
    }}</Alert>
    <Skeleton
      v-if="ledger.loading.value && !ledger.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <template v-if="ledger.data.value">
      <p class="text-sm text-text-muted" data-test="stock-range">
        {{
          ledger.data.value.fromDate
            ? t('stock.ledger.range', {
                from: day(ledger.data.value.fromDate),
                to: day(ledger.data.value.toDate),
                count: ledger.data.value.count,
              })
            : t('stock.ledger.toOnly', {
                to: day(ledger.data.value.toDate),
                count: ledger.data.value.count,
              })
        }}
      </p>
      <EmptyState
        v-if="!ledger.data.value.entries.length"
        data-test="stock-none"
      >
        {{ t('stock.ledger.none') }}
      </EmptyState>
      <Card v-else as="div" class="overflow-x-auto">
        <table
          class="tbl tbl-cards tbl-cards-wide"
          role="table"
          data-test="stock-ledger-table"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('stock.col.date') }}</th>
              <th role="columnheader">{{ t('doc.col.item') }}</th>
              <th role="columnheader">{{ t('stock.col.location') }}</th>
              <th class="num" role="columnheader">
                {{ t('doc.col.quantity') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('stock.col.valueChange') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('stock.col.balanceQuantity') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('stock.col.balanceValue') }}
              </th>
              <th role="columnheader">{{ t('stock.col.document') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="(e, i) in ledger.data.value.entries"
              :key="i"
              role="row"
              :data-ref="e.referenceName"
              data-test="stock-entry"
            >
              <td class="tnum" role="cell">{{ day(e.date) }}</td>
              <td
                class="break-words"
                role="cell"
                :data-label="t('doc.col.item')"
              >
                {{ e.item }}
                <span v-if="e.batch" class="block text-xs text-text-muted">{{
                  e.batch
                }}</span>
              </td>
              <td
                class="break-words"
                role="cell"
                :data-label="t('stock.col.location')"
              >
                {{ e.location }}
              </td>
              <td
                class="num"
                role="cell"
                :data-label="t('doc.col.quantity')"
                data-test="stock-entry-quantity"
              >
                {{ signed(e.quantity) }}
              </td>
              <td
                class="num"
                role="cell"
                :data-label="t('stock.col.valueChange')"
              >
                {{ amt(e.valueChange) }}
              </td>
              <td
                class="num"
                role="cell"
                :data-label="t('stock.col.balanceQuantity')"
              >
                {{ num(e.balanceQuantity) }}
              </td>
              <td
                class="num"
                role="cell"
                :data-label="t('stock.col.balanceValue')"
              >
                {{ amt(e.balanceValue) }}
              </td>
              <td role="cell" :data-label="t('stock.col.document')">
                <router-link
                  class="link mono"
                  :to="{
                    name: 'document',
                    params: {
                      schemaName: e.referenceType,
                      name: e.referenceName,
                    },
                  }"
                  data-test="stock-entry-doc"
                  >{{ e.referenceName }}</router-link
                >
                <span class="block text-xs text-text-muted">{{
                  typeName(e.referenceType)
                }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
    </template>
  </main>
</template>
