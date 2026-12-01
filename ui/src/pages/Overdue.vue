<script setup lang="ts">
/**
 * r30 (#45): open documents past due as at a date, by party (GET
 * /api/view/overdue?asOf&minDaysOverdue&side): each party's documents with
 * days overdue and outstanding, its total, and the list's total. Customers
 * or suppliers; at least N days overdue. Each party links to its
 * statement; each document to its page. In the address; a value the view
 * refuses is said at its field. Read-only: sending a reminder is outside
 * Pacioli.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  overdueTotal,
  thisMonth,
  type OverdueView,
  type Side,
} from '../lib/statement';
import { viewFieldIssues } from '../lib/stock';
import { t, tn } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';

usePageTitle(() => t('overdue.title'));
const route = useRoute();
const router = useRouter();
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string).trim() : '';
const asOf = computed(() => q('asOf') || today());
const side = computed<Side>(() =>
  q('side') === 'payable' ? 'payable' : 'receivable'
);
const minDays = computed(() => q('min') || '1');
const form = ref({ asOf: asOf.value, min: minDays.value });
watch(
  () => route.query,
  () => (form.value = { asOf: asOf.value, min: minDays.value })
);
function apply() {
  void router.replace({
    query: {
      ...route.query,
      asOf: form.value.asOf || undefined,
      min: form.value.min && form.value.min !== '1' ? form.value.min : undefined,
    },
  });
}
function setSide(v: string) {
  void router.replace({
    query: { ...route.query, side: v === 'payable' ? 'payable' : undefined },
  });
}

const fieldErrors = ref<Record<string, string>>({});
const list = useLoad(async () => {
  fieldErrors.value = {};
  try {
    return (
      await api.view<{ overdue: OverdueView }>(token(), 'overdue', {
        asOf: asOf.value,
        minDaysOverdue: minDays.value,
        side: side.value,
      })
    ).overdue;
  } catch (err) {
    const issues = viewFieldIssues(err);
    if (!issues) throw err;
    fieldErrors.value = issues;
    return null;
  }
});
onMounted(list.load);
watch(
  () => route.query,
  () => void list.load()
);
const total = computed(() =>
  list.data.value ? overdueTotal(list.data.value) : '0.00'
);
/** A party's statement for the month of the list's date. */
const statementTo = (party: string) => {
  const m = thisMonth(asOf.value);
  return {
    name: 'party-statement',
    query: {
      party,
      from: m.from,
      to: asOf.value,
      ...(side.value === 'payable' ? { side: 'payable' } : {}),
    },
  };
};
const docTo = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="overdue">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('overdue.title') }}</h1>
      <p class="text-text-muted">{{ t('overdue.intro') }}</p>
    </div>
    <Tabs
      :model-value="side"
      :items="[
        {
          value: 'receivable',
          label: t('overdue.side.receivable'),
          attrs: { 'data-side': 'receivable' },
        },
        {
          value: 'payable',
          label: t('overdue.side.payable'),
          attrs: { 'data-side': 'payable' },
        },
      ]"
      :label="t('overdue.side.label')"
      id-base="overdue-side"
      controls="overdue-panel"
      data-test="overdue-side"
      @update:model-value="setSide"
    />
    <div
      id="overdue-panel"
      role="tabpanel"
      :aria-labelledby="`overdue-side-${side}`"
      class="space-y-4"
    >
      <form
        class="flex flex-wrap items-end gap-3"
        data-test="overdue-form"
        novalidate
        @submit.prevent="apply"
      >
        <div class="space-y-1" data-field="asOf">
          <Label for="overdue-as-of">{{ t('assets.asOf') }}</Label>
          <Input
            id="overdue-as-of"
            v-model="form.asOf"
            type="date"
            size="sm"
            class="tnum"
            :aria-invalid="!!fieldErrors.asOf"
            data-test="overdue-as-of"
          />
          <FieldError v-if="fieldErrors.asOf" field="asOf">{{
            fieldErrors.asOf
          }}</FieldError>
        </div>
        <div class="space-y-1" data-field="minDaysOverdue">
          <Label for="overdue-min">{{ t('overdue.minDays') }}</Label>
          <Input
            id="overdue-min"
            v-model="form.min"
            type="number"
            inputmode="numeric"
            min="1"
            size="sm"
            class="tnum w-24"
            :aria-invalid="!!fieldErrors.minDaysOverdue"
            data-test="overdue-min"
          />
          <FieldError
            v-if="fieldErrors.minDaysOverdue"
            field="minDaysOverdue"
            >{{ fieldErrors.minDaysOverdue }}</FieldError
          >
        </div>
        <Button variant="outline" size="sm" type="submit">{{
          t('period.apply')
        }}</Button>
      </form>
      <p class="text-sm text-text-muted">{{ t('overdue.dueHelp') }}</p>

      <Alert v-if="list.error.value" tone="error">{{ list.error.value }}</Alert>
      <Skeleton
        v-if="list.loading.value && !list.data.value"
        :label="t('app.loading')"
        :lines="4"
      />
      <template v-if="list.data.value">
        <EmptyState
          v-if="!list.data.value.parties.length"
          data-test="overdue-none"
        >
          {{
            tn(
              `overdue.none.${list.data.value.side}`,
              list.data.value.minDaysOverdue,
              {
                date: day(list.data.value.asOf),
              }
            )
          }}
        </EmptyState>
        <template v-else>
          <p class="font-semibold" data-test="overdue-summary">
            {{
              tn(
                `overdue.summary.${list.data.value.side}`,
                list.data.value.count,
                {
                  total: amt(total),
                  date: day(list.data.value.asOf),
                }
              )
            }}
          </p>
          <Card
            v-for="p in list.data.value.parties"
            :key="p.party"
            class="p-4 space-y-2"
            :data-party="p.party"
            data-test="overdue-party"
          >
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <h2 class="font-semibold break-words">
                <router-link
                  :to="statementTo(p.party)"
                  class="link"
                  data-test="overdue-statement"
                  >{{ p.party }}</router-link
                >
              </h2>
              <span
                class="tnum font-semibold"
                data-test="overdue-party-total"
                >{{ amt(p.total) }}</span
              >
            </div>
            <div class="overflow-x-auto">
              <table class="tbl tbl-cards" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('overdue.col.document') }}</th>
                    <th role="columnheader">{{ t('overdue.col.date') }}</th>
                    <th role="columnheader">{{ t('overdue.col.due') }}</th>
                    <th class="num" role="columnheader">
                      {{ t('overdue.col.days') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('overdue.col.outstanding') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="it in p.items"
                    :key="it.schemaName + it.name"
                    role="row"
                    :data-document="it.name"
                    data-test="overdue-item"
                  >
                    <td role="cell">
                      <router-link
                        :to="docTo(it.schemaName, it.name)"
                        class="link id whitespace-nowrap"
                        >{{ it.name }}</router-link
                      >
                    </td>
                    <td
                      role="cell"
                      class="tnum whitespace-nowrap"
                      :data-label="t('overdue.col.date')"
                    >
                      {{ day(it.date) }}
                    </td>
                    <!-- r50 (#45 tools): what the days are counted from. -->
                    <td
                      role="cell"
                      class="tnum whitespace-nowrap"
                      :data-label="t('overdue.col.due')"
                      data-test="overdue-due"
                    >
                      {{ day(it.dueDate) }}
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('overdue.col.days')"
                      data-test="overdue-days"
                    >
                      {{ it.daysOverdue }}
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('overdue.col.outstanding')"
                    >
                      {{ amt(it.outstanding) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </template>
      </template>
    </div>
  </main>
</template>
