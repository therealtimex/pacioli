<script setup lang="ts">
/**
 * issue 105 piece 105-7 (task f105; plan-105 §7; Product/UX words-105-7):
 * a private foundation's page for a fiscal year. Three reads, each shown
 * on its own (one failing leaves the others):
 * - `GET /api/view/form-990pf-distribution?fiscalYear` (105-5);
 * - `GET /api/view/investment-values?fiscalYear` (105-3a);
 * - `GET /api/view/grants`, and `?name=` for a grant's history (105-2c).
 *
 * The owner records a month's values in place (FoundationValuesForm) and
 * the preparer's figures (FoundationFiguresCard), both on the approver
 * surface; nothing else is written here. A viewer reads the page, with its
 * own words for a grant whose commitment was rejected. The year picker
 * offers the years the company was a foundation (its type history).
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  foundationFromAfter,
  foundationYears,
  FIRST_990PF_YEAR,
  isFoundation,
} from '../lib/foundation';
import type {
  DistributionView,
  GrantDetail,
  GrantsView,
  ValuesView,
} from '../lib/foundation';
import { today } from '../lib/format';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { typesFor } from '../lib/typeHistory';
import { api, handleError, token } from '../lib/useApi';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import FoundationFiguresCard from '../components/FoundationFiguresCard.vue';
import FoundationSheet from '../components/FoundationSheet.vue';
import FoundationValuesForm from '../components/FoundationValuesForm.vue';

usePageTitle(() => t('foundation.title'));
const route = useRoute();
const router = useRouter();

const thisYear = computed(() => Number(today().slice(0, 4)));
const year = computed(() => {
  const v = route.query.year;
  return typeof v === 'string' && /^\d{4}$/.test(v)
    ? v
    : String(thisYear.value);
});
const types = computed(() => typesFor(session.company?.id));
const foundationYearsList = computed(() =>
  foundationYears(
    types.value,
    thisYear.value,
    isFoundation(session.companyView)
  )
);
const years = computed(() => {
  const out = [...foundationYearsList.value];
  if (!out.includes(year.value)) out.unshift(year.value);
  return out;
});
/** A year from a link the company wasn't a foundation in: from when, and the way out. */
const notThisYear = computed(() => {
  if (!types.value || foundationYearsList.value.includes(year.value)) return '';
  const from = foundationFromAfter(types.value, year.value);
  return from
    ? t('foundation.notThisYear', {
        year: year.value,
        date: from,
        firstYear: String(Math.max(FIRST_990PF_YEAR, Number(from.slice(0, 4)))),
      })
    : '';
});
function setYear(v: string) {
  void router.replace({
    query: {
      ...route.query,
      year: v === String(thisYear.value) ? undefined : v,
    },
  });
}

const owner = computed(() => isOwnerSignIn());
const viewer = computed(() => session.role === 'viewer');

const loading = ref(false);
const distribution = ref<DistributionView | null>(null);
const distributionError = ref('');
const values = ref<ValuesView | null>(null);
const valuesError = ref('');
const grants = ref<GrantsView | null>(null);
const grantsError = ref('');

async function attempt<T>(
  read: () => Promise<T>,
  ok: (v: T) => void,
  fail: (words: string) => void
) {
  try {
    ok(await read());
    fail('');
  } catch (err) {
    fail(handleError(err));
  }
}

async function load() {
  loading.value = true;
  const fiscalYear = year.value;
  await Promise.all([
    attempt(
      () =>
        api.view<{ distribution: DistributionView }>(
          token(),
          'form-990pf-distribution',
          { fiscalYear }
        ),
      (v) => (distribution.value = v.distribution),
      (e) => {
        distributionError.value = e;
        if (e) distribution.value = null;
      }
    ),
    attempt(
      () =>
        api.view<{ investmentValues: ValuesView }>(
          token(),
          'investment-values',
          { fiscalYear }
        ),
      (v) => (values.value = v.investmentValues),
      (e) => {
        valuesError.value = e;
        if (e) values.value = null;
      }
    ),
    attempt(
      () => api.view<{ grants: GrantsView }>(token(), 'grants', {}),
      (v) => (grants.value = v.grants),
      (e) => {
        grantsError.value = e;
        if (e) grants.value = null;
      }
    ),
  ]);
  loading.value = false;
}
watch(year, () => void load(), { immediate: true });

/** A grant's history, read when first opened. */
const open = ref<string[]>([]);
const details = ref<Record<string, GrantDetail | string>>({});
async function toggleHistory(grant: string) {
  if (open.value.includes(grant)) {
    open.value = open.value.filter((g) => g !== grant);
    return;
  }
  open.value = [...open.value, grant];
  if (details.value[grant]) return;
  try {
    const out = await api.view<{ grant: GrantDetail }>(token(), 'grants', {
      name: grant,
    });
    details.value = { ...details.value, [grant]: out.grant };
  } catch (err) {
    details.value = { ...details.value, [grant]: handleError(err) };
  }
}

/** The month whose form is open (and whether it changes values), and what was just recorded. */
const recording = ref('');
const changing = ref(false);
const saved = ref<{ asOf: string; n: number } | null>(null);
async function focusOn(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
function onRecord(asOf: string, change: boolean) {
  recording.value = asOf;
  changing.value = change;
  saved.value = null;
}
async function onSaved(n: number) {
  saved.value = { asOf: recording.value, n };
  recording.value = '';
  await load();
  await focusOn('foundation-values-saved');
}
async function onCancel() {
  const asOf = recording.value;
  recording.value = '';
  await focusOn(`foundation-record-${asOf}`);
}
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="foundation">
    <div
      class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"
    >
      <div class="space-y-1">
        <h1 class="text-2xl font-semibold">{{ t('foundation.title') }}</h1>
        <p class="text-sm text-[var(--color-text-muted)]">
          {{ t('foundation.intro') }}
        </p>
      </div>
      <div class="space-y-1 sm:w-40">
        <Label for="foundation-year">{{ t('foundation.year') }}</Label>
        <Select
          id="foundation-year"
          :model-value="year"
          data-test="foundation-year"
          @update:model-value="setYear(String($event))"
        >
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </Select>
      </div>
    </div>
    <Alert tone="warn" data-test="foundation-preview">{{
      t('scheduleC.preview')
    }}</Alert>
    <Alert
      v-if="notThisYear"
      tone="info"
      data-test="foundation-not-this-year"
      >{{ notThisYear }}</Alert
    >
    <Alert
      v-if="saved"
      id="foundation-values-saved"
      tone="ok"
      tabindex="-1"
      data-test="foundation-values-saved"
      >{{ tn('foundation.values.saved', saved.n, { date: saved.asOf }) }}</Alert
    >
    <Skeleton
      v-if="loading && !distribution && !values && !grants"
      :lines="4"
      :label="t('app.loading')"
    />
    <FoundationSheet
      v-else
      :distribution="distribution"
      :distribution-error="distributionError"
      :values="values"
      :values-error="valuesError"
      :grants="grants"
      :grants-error="grantsError"
      :owner="owner"
      :viewer="viewer"
      :grants-only="!!notThisYear"
      :me="session.name"
      :recording="recording"
      :open="open"
      :details="details"
      @record="onRecord"
      @history="toggleHistory"
    >
      <template #figures>
        <FoundationFiguresCard
          v-if="distribution"
          :key="distribution.fiscalYear"
          :distribution="distribution"
          :owner="owner"
          :me="session.name"
          @saved="load"
        />
      </template>
      <template #month-form="{ month }">
        <FoundationValuesForm
          :month="month"
          :change="changing"
          @saved="onSaved"
          @cancel="onCancel"
        />
      </template>
    </FoundationSheet>
  </main>
</template>
