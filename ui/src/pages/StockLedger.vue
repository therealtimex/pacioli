<script setup lang="ts">
/**
 * r22: the stock ledger (#18, GET /api/view/stock-ledger?toDate&fromDate&
 * item&location): every stock entry to a date (from a date), in valuation
 * order: date, item, location, the quantity in or out, the value it adds,
 * and the item's balance quantity and value at that place after it, each
 * with its document (a link). The dates and filters are in the address.
 * The view's figures only. A filter or date the view refuses is said at
 * its field.
 *
 * Task ga7 (G3 area 8, issue 164): the Report template, a ledger.
 * PageHeader; one FilterBar that is one form (From, To, Item, Location,
 * Apply); a new filter starts at page 1. Pager 50 (`?page=`, the view
 * gives every entry), with the range sentence as its count. No brought or
 * carried forward: the balance is per item and place, on each line.
 * StateBlock for loading, failed and empty. Cards while the content is
 * under 52 rem (eight columns; the base sweep had it off the side at 640).
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { StockBalanceView, StockLedgerView } from '../lib/stock';
import { refusalFocus, sameQuery, viewFieldIssues } from '../lib/fieldRefusal';
import { t } from '../lib/session';
import { plain } from '../lib/ownerWords';
import { documentTypeName } from '../lib/docTypes';
import { amt, day, isIsoDate, num, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import { focusFirstFilter, useListPage, withoutPage } from '../lib/listPage';
import { LEDGER_PAGE_SIZE, reportState } from '../lib/reportPage';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import DateField from '../components/ui/DateField.vue';
import FieldError from '../components/ui/FieldError.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';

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
  // A new filter starts at page 1.
  const query = {
    ...withoutPage(route.query),
    fromDate: f.fromDate || undefined,
    toDate: f.toDate || undefined,
    item: f.item.trim() || undefined,
    location: f.location.trim() || undefined,
  };
  // Task vf1: a refusal of what the owner applied takes focus to its field.
  refusedFocus.applied(sameQuery(route.query, query));
  void router.replace({ query });
}
/** Clear: to today, from the start, every item and place, at once. */
function clear() {
  void router.replace({ query: {} });
  focusFirstFilter('stock-from');
}
/** The filters set: a from date, a to date other than today, an item, a place. */
const active = computed(
  () =>
    (q('fromDate') ? 1 : 0) +
    (q('toDate') && q('toDate') !== today() ? 1 : 0) +
    (q('item') ? 1 : 0) +
    (q('location') ? 1 : 0)
);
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
const refused = computed(() => Object.keys(fieldErrors.value).length > 0);
const block = computed(() =>
  reportState(
    { data: ledger.data.value, error: ledger.error.value },
    !ledger.data.value?.entries.length
  )
);
const { page, shown, total } = useListPage(
  () => ledger.data.value?.entries ?? [],
  '#stock-ledger-box',
  LEDGER_PAGE_SIZE
);
/** An entry's place in the whole ledger, for its key. */
const offset = computed(() => (page.value - 1) * LEDGER_PAGE_SIZE);
const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));
onMounted(() => {
  void ledger.load();
  void all.load();
});
// A new page is the list's own (useListPage): only a new filter, date,
// item or place reads again (verifier ga7 v2 must 1).
watch(
  () => JSON.stringify(withoutPage(route.query)),
  () => {
    void ledger.load();
    void all.load();
  }
);
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (s: unknown, c?: Record<string, unknown> | null) =>
  documentTypeName(t, s, c);
/**
 * Task ga7: a date that isn't a whole date is said by its DateField (the
 * form it wants, Product/UX w1212 S2-1: one message), as soon as it is
 * fully typed; the view's refusal of it is then not said again. Shorter
 * (2026-6-30), DateField says nothing until it is left, so the page does.
 */
const dateSaysIt = (v: string) => v.length >= 10 && !isIsoDate(v);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="stock-ledger">
    <PageHeader
      :title="t(plain('stock.ledger.title'))"
      :intro="t(plain('stock.ledger.intro'))"
    />
    <!-- Product/UX ga3 Q3: one form; Enter or Apply applies every field. -->
    <form data-test="stock-form" novalidate @submit.prevent="apply">
      <FilterBar
        :active="active"
        id-base="stock-filters"
        :expanded="block === 'empty' || refused"
        @clear="clear"
      >
        <div class="space-y-1" data-field="fromDate">
          <Label for="stock-from">{{ t('stock.fromDate') }}</Label>
          <DateField
            id="stock-from"
            v-model="form.fromDate"
            size="sm"
            optional
            :aria-invalid="fieldErrors.fromDate ? 'true' : undefined"
            data-test="stock-from"
          />
          <FieldError
            v-if="fieldErrors.fromDate && !dateSaysIt(q('fromDate'))"
            field="fromDate"
            >{{ issue('fromDate') }}</FieldError
          >
        </div>
        <div class="space-y-1" data-field="toDate">
          <Label for="stock-to">{{ t('stock.toDate') }}</Label>
          <DateField
            id="stock-to"
            v-model="form.toDate"
            size="sm"
            :aria-invalid="fieldErrors.toDate ? 'true' : undefined"
            data-test="stock-to"
          />
          <FieldError
            v-if="fieldErrors.toDate && !dateSaysIt(toDate)"
            field="toDate"
            >{{ issue('toDate') }}</FieldError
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
            autocomplete="off"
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
        <Button
          variant="outline"
          size="sm"
          type="submit"
          data-test="stock-apply"
          >{{ t('period.apply') }}</Button
        >
      </FilterBar>
    </form>
    <StateBlock
      v-if="!refused"
      :state="block"
      :rows="8"
      :error="errorWords(ledger.error.value)"
      retry-focus="block"
      @retry="ledger.load"
    >
      <template #empty>
        <span data-test="stock-none">{{ t('stock.ledger.none') }}</span>
      </template>
      <template v-if="active" #empty-action>
        <Button
          variant="outline"
          data-test="stock-empty-clear"
          @click="clear"
          >{{ t('gl.clear') }}</Button
        >
      </template>
      <div
        v-if="ledger.data.value"
        id="stock-ledger-box"
        class="space-y-3"
        tabindex="-1"
      >
        <Card as="div" class="overflow-x-auto">
          <table
            class="tbl tbl-cards tbl-cards-wide tbl-cards-content"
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
                v-for="(e, i) in shown"
                :key="offset + i"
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
                  <span
                    v-if="e.what === 'discountInStock'"
                    class="block text-xs text-text-muted"
                    data-test="stock-entry-what"
                    >{{ t('stock.entry.discountInStock') }}</span
                  >
                  <span
                    v-else-if="e.what === 'notedInStock'"
                    class="block text-xs text-text-muted"
                    data-test="stock-entry-what"
                    >{{ t('stock.entry.notedInStock') }}</span
                  >
                  <span
                    v-else-if="e.what === 'otherLineInStock'"
                    class="block text-xs text-text-muted"
                    data-test="stock-entry-what"
                    >{{ t('stock.entry.otherLineInStock') }}</span
                  >
                  <span
                    v-else-if="e.what === 'averageInStock'"
                    class="block text-xs text-text-muted"
                    data-test="stock-entry-what"
                    >{{ t('stock.entry.averageInStock') }}</span
                  >
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Pager :total="total" :page="page" :page-size="LEDGER_PAGE_SIZE">
          <template #count>
            <span data-test="stock-range">{{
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
            }}</span>
          </template>
        </Pager>
      </div>
    </StateBlock>
  </main>
</template>
