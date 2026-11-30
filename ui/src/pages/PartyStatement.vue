<script setup lang="ts">
/**
 * r30 (#45): a customer's or supplier's statement (GET
 * /api/view/party-statement): the opening balance, each document with a
 * running balance (linked), the closing balance, and the ageing as at the
 * period's last day. The party, the period (this month by default) and, for
 * a party in both roles only, the side are in the address. "Download CSV"
 * is the view's own CSV (there is no printed statement yet: no second
 * renderer). The page checks the statement's own sums and says plainly if
 * the ageing doesn't add up (it always should).
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  BUCKETS,
  lineKindKey,
  statementProblems,
  thisMonth,
  type PartyStatementView,
  type Side,
} from '../lib/statement';
import { periodFrom } from '../lib/views';
import type { ContactsView } from '../lib/reports';
import { csvFileName } from '../lib/statements';
import { viewFieldIssues } from '../lib/stock';
import { documentTypeName } from '../lib/docTypes';
import { t, tn } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';
import CsvButton from '../components/CsvButton.vue';
import PeriodPicker from '../components/PeriodPicker.vue';

const route = useRoute();
const router = useRouter();
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string).trim() : '';
const party = computed(() => q('party'));
const period = computed(() => periodFrom(route.query, thisMonth(today())));
usePageTitle(() =>
  party.value
    ? t('statement.titleOf', { party: party.value })
    : t('statement.title')
);

const partyInput = ref(party.value);
watch(party, (p) => (partyInput.value = p));
function setParty() {
  void router.replace({
    query: {
      ...route.query,
      party: partyInput.value.trim() || undefined,
      side: undefined,
    },
  });
}

/** The party's role (the contacts view): the side switch is for "Both" only. */
const role = useLoad(async () =>
  party.value
    ? (
        await api.view<{ contacts: ContactsView }>(token(), 'contacts', {
          party: party.value,
        })
      ).contacts.party?.role ?? null
    : null
);
const both = computed(() => role.data.value === 'Both');
const side = computed<Side | undefined>(() =>
  both.value
    ? q('side') === 'payable'
      ? 'payable'
      : 'receivable'
    : undefined
);
function setSide(v: string) {
  void router.replace({ query: { ...route.query, side: v } });
}

const fieldErrors = ref<Record<string, string>>({});
const query = () => ({
  party: party.value,
  from: period.value.from,
  to: period.value.to,
  side: side.value,
});
const st = useLoad(async () => {
  fieldErrors.value = {};
  if (!party.value || role.loading.value) return null;
  try {
    return (
      await api.view<{ partyStatement: PartyStatementView }>(
        token(),
        'party-statement',
        query()
      )
    ).partyStatement;
  } catch (err) {
    const issues = viewFieldIssues(err);
    if (!issues) throw err;
    fieldErrors.value = issues;
    return null;
  }
});
async function loadAll() {
  await role.load();
  await st.load();
}
onMounted(loadAll);
watch(
  () => route.query,
  () => void loadAll()
);

const problems = computed(() =>
  st.data.value ? statementProblems(st.data.value) : []
);
const cur = computed(() => st.data.value?.currency ?? null);
/** A line's kind in words, else its document's type in words. */
const kindWords = (l: { kind: string; schemaName: string }) => {
  const k = lineKindKey(l.kind);
  return k ? t(k) : documentTypeName(t, l.schemaName);
};
const docTo = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});
const csv = async () =>
  (
    await api.view<{ partyStatement: PartyStatementView }>(
      token(),
      'party-statement',
      { ...query(), format: 'csv' }
    )
  ).partyStatement.csv;
</script>

<template>
  <main
    class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="party-statement"
  >
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold break-words">
        {{ party ? t('statement.titleOf', { party }) : t('statement.title') }}
      </h1>
      <p class="text-text-muted">{{ t('statement.intro') }}</p>
    </div>

    <form
      class="flex flex-wrap items-end gap-3"
      data-test="statement-party-form"
      novalidate
      @submit.prevent="setParty"
    >
      <div class="space-y-1" data-field="party">
        <Label for="statement-party">{{ t('statement.party') }}</Label>
        <Input
          id="statement-party"
          v-model="partyInput"
          size="sm"
          :aria-invalid="!!fieldErrors.party"
          data-test="statement-party"
        />
        <FieldError v-if="fieldErrors.party" field="party">{{
          fieldErrors.party
        }}</FieldError>
      </div>
      <Button variant="outline" size="sm" type="submit">{{
        t('statement.show')
      }}</Button>
    </form>
    <PeriodPicker :from="period.from" :to="period.to" />
    <FieldError v-if="fieldErrors.from || fieldErrors.to" field="period">{{
      fieldErrors.from || fieldErrors.to
    }}</FieldError>

    <Tabs
      v-if="both"
      :model-value="side ?? 'receivable'"
      :items="[
        {
          value: 'receivable',
          label: t('statement.side.receivable'),
          attrs: { 'data-side': 'receivable' },
        },
        {
          value: 'payable',
          label: t('statement.side.payable'),
          attrs: { 'data-side': 'payable' },
        },
      ]"
      :label="t('statement.side.label')"
      id-base="statement-side"
      controls="statement-panel"
      data-test="statement-side"
      @update:model-value="setSide"
    />

    <p v-if="!party" class="text-text-muted" data-test="statement-ask">
      {{ t('statement.ask') }}
    </p>
    <Alert v-if="role.error.value || st.error.value" tone="error">{{
      role.error.value || st.error.value
    }}</Alert>
    <Skeleton
      v-if="party && st.loading.value && !st.data.value"
      :label="t('app.loading')"
      :lines="4"
    />

    <div
      v-if="st.data.value"
      id="statement-panel"
      :role="both ? 'tabpanel' : undefined"
      :aria-labelledby="both ? `statement-side-${side}` : undefined"
      class="space-y-4"
    >
      <Alert v-if="problems.length" tone="error" data-test="statement-problems">
        <p class="font-semibold">{{ t('statement.problem.title') }}</p>
        <ul class="list-disc pl-5">
          <li v-for="p in problems" :key="p">{{ t(p) }}</li>
        </ul>
      </Alert>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm text-text-muted" data-test="statement-period">
          {{
            t(`statement.sideLine.${st.data.value.side}`, {
              from: day(st.data.value.fromDate),
              to: day(st.data.value.toDate),
            })
          }}
        </p>
        <CsvButton
          :fetch-csv="csv"
          :file-name="
            csvFileName(
              'statement',
              st.data.value.party,
              st.data.value.fromDate,
              st.data.value.toDate
            )
          "
        />
      </div>

      <Card as="div" class="overflow-x-auto">
        <table
          class="tbl tbl-cards tbl-cards-md"
          role="table"
          data-test="statement-lines"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('statement.col.date') }}</th>
              <th role="columnheader">{{ t('statement.col.document') }}</th>
              <th role="columnheader">{{ t('statement.col.kind') }}</th>
              <th class="num" role="columnheader">
                {{ t('statement.col.amount') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('statement.col.balance') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              role="row"
              class="text-text-muted"
              data-test="statement-opening"
            >
              <td role="cell" class="tnum whitespace-nowrap">
                {{ day(st.data.value.fromDate) }}
              </td>
              <td role="cell">{{ t('statement.opening') }}</td>
              <td role="cell" class="cell-none"></td>
              <td role="cell" class="cell-none"></td>
              <td
                role="cell"
                class="num"
                :data-label="t('statement.col.balance')"
              >
                {{ amt(st.data.value.opening, cur) }}
              </td>
            </tr>
            <tr
              v-for="(l, i) in st.data.value.lines ?? []"
              :key="i"
              role="row"
              :data-document="l.name"
              data-test="statement-line"
            >
              <td role="cell" class="tnum whitespace-nowrap">
                {{ day(l.date) }}
              </td>
              <td role="cell" :data-label="t('statement.col.document')">
                <router-link
                  :to="docTo(l.schemaName, l.name)"
                  class="link id whitespace-nowrap"
                  >{{ l.name }}</router-link
                >
                <span v-if="l.against" class="block text-xs text-text-muted">{{
                  t('statement.against', { document: l.against })
                }}</span>
              </td>
              <td role="cell" :data-label="t('statement.col.kind')">
                {{ kindWords(l) }}
                <span
                  v-if="l.foreign"
                  class="block text-xs text-text-muted tnum"
                  data-test="statement-foreign"
                  >{{ amt(l.foreign.amount, l.foreign.currency) }}</span
                >
              </td>
              <td
                role="cell"
                class="num"
                :data-label="t('statement.col.amount')"
              >
                {{ amt(l.amount, cur) }}
              </td>
              <td
                role="cell"
                class="num"
                :data-label="t('statement.col.balance')"
              >
                {{ amt(l.balance, cur) }}
              </td>
            </tr>
            <tr
              role="row"
              class="font-semibold bg-surface-subtle"
              data-test="statement-closing"
            >
              <td role="cell" class="tnum whitespace-nowrap">
                {{ day(st.data.value.toDate) }}
              </td>
              <td role="cell">{{ t('statement.closing') }}</td>
              <td role="cell" class="cell-none"></td>
              <td role="cell" class="cell-none"></td>
              <td
                role="cell"
                class="num"
                :data-label="t('statement.col.balance')"
              >
                {{ amt(st.data.value.closing, cur) }}
              </td>
            </tr>
          </tbody>
        </table>
        <p
          v-if="!(st.data.value.lines ?? []).length"
          class="p-3 text-sm text-text-muted"
          data-test="statement-none"
        >
          {{ t('statement.none') }}
        </p>
      </Card>

      <section class="space-y-2" data-test="statement-ageing">
        <h2 class="text-lg font-semibold">
          {{ t('statement.ageing', { date: day(st.data.value.ageing.asOf) }) }}
        </h2>
        <Card as="div" class="overflow-x-auto">
          <table
            class="tbl tbl-cards tbl-cards-md"
            role="table"
            data-test="statement-buckets"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th
                  v-for="b in BUCKETS"
                  :key="b"
                  class="num"
                  role="columnheader"
                >
                  {{ t(`statement.bucket.${b}`) }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('statement.bucket.onAccount') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('statement.bucket.total') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr role="row">
                <td
                  v-for="b in BUCKETS"
                  :key="b"
                  class="num"
                  role="cell"
                  :data-bucket="b"
                  :data-label="t(`statement.bucket.${b}`)"
                >
                  {{ amt(st.data.value.ageing.buckets[b], cur) }}
                </td>
                <td
                  class="num"
                  role="cell"
                  data-bucket="onAccount"
                  :data-label="t('statement.bucket.onAccount')"
                >
                  {{ amt(st.data.value.ageing.onAccount, cur) }}
                </td>
                <td
                  class="num font-semibold"
                  role="cell"
                  data-bucket="total"
                  :data-label="t('statement.bucket.total')"
                >
                  {{ amt(st.data.value.ageing.total, cur) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <p
          v-if="st.data.value.ageing.items.length"
          class="text-sm text-text-muted"
        >
          {{ t('statement.ageingHelp') }}
        </p>
        <ul class="text-sm space-y-1" data-test="statement-aged-items">
          <li
            v-for="it in st.data.value.ageing.items"
            :key="it.schemaName + it.name"
            class="flex flex-wrap gap-x-2"
            data-test="statement-aged-item"
          >
            <router-link
              :to="docTo(it.schemaName, it.name)"
              class="link id whitespace-nowrap"
              >{{ it.name }}</router-link
            >
            <span class="text-text-muted">{{
              it.bucket === 'onAccount'
                ? t('statement.bucket.onAccount')
                : tn('statement.daysOverdue', it.daysOverdue)
            }}</span>
            <span class="tnum">{{ amt(it.outstanding, cur) }}</span>
          </li>
        </ul>
      </section>
    </div>
  </main>
</template>
