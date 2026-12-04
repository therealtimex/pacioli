<script setup lang="ts">
/**
 * Balance sheet (#3) as at a date: assets, liabilities, equity with the
 * profit brought forward and the profit for the period as rows of their
 * own, the totals, and whether it balances (said as plainly as an
 * unbalanced batch). An optional comparison column. A table from 640 px;
 * labelled cards below.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { bsRows, csvFileName, type BalanceSheet } from '../lib/statements';
import { t } from '../lib/session';
import { amt, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import CsvButton from '../components/CsvButton.vue';

const route = useRoute();
const router = useRouter();
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12', 'pl-16'];
const COMPARE = ['none', 'previousPeriodEnd', 'sameDateLastYear', 'date'] as const;
const period = usePeriod();
const q = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '');
const asAt = computed(() => q('date') || (period.value.to < today() ? period.value.to : today()));
const compare = computed(() =>
  (COMPARE as readonly string[]).includes(q('compare')) ? q('compare') : 'none'
);

// The form's own copy, applied to the route on submit.
const form = ref({ date: asAt.value, periodStart: q('periodStart'), compare: compare.value, compareDate: q('compareDate') });
watch([asAt, compare, () => route.query], () => {
  form.value = { date: asAt.value, periodStart: q('periodStart'), compare: compare.value, compareDate: q('compareDate') };
});
function apply() {
  const f = form.value;
  void router.replace({
    query: {
      ...route.query,
      date: f.date,
      periodStart: f.periodStart || undefined,
      compare: f.compare === 'none' ? undefined : f.compare,
      compareDate: f.compare === 'date' ? f.compareDate || undefined : undefined,
    },
  });
}

const params = (format?: string) => ({
  date: asAt.value,
  periodStart: q('periodStart') || undefined,
  compare: compare.value === 'none' || compare.value === 'date' ? undefined : compare.value,
  compareDate: compare.value === 'date' ? q('compareDate') || undefined : undefined,
  format,
});
const bs = useLoad(
  async () => (await api.view<{ balanceSheet: BalanceSheet }>(token(), 'balance-sheet', params())).balanceSheet
);
const rows = computed(() => (bs.data.value ? bsRows(bs.data.value) : []));
const hasCompare = computed(() => Boolean(bs.data.value?.comparative));
async function csv() {
  return (await api.view<{ balanceSheet: BalanceSheet }>(token(), 'balance-sheet', params('csv'))).balanceSheet.csv;
}
onMounted(bs.load);
watch([asAt, compare, () => route.query.periodStart, () => route.query.compareDate], () => void bs.load());
</script>

<template>
  <main
    class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="balance-sheet"
  >
    <h1 class="text-2xl font-semibold">{{ t('bs.title') }}</h1>
    <form
      class="flex flex-wrap items-end gap-3"
      data-test="bs-form"
      @submit.prevent="apply"
    >
      <div class="space-y-1">
        <Label for="bs-date">{{ t('bs.date') }}</Label>
        <Input
          id="bs-date"
          v-model="form.date"
          type="date"
          size="sm"
          class="tnum"
          data-test="bs-date"
        />
      </div>
      <div class="space-y-1">
        <Label for="bs-start">{{ t('bs.periodStart') }}</Label>
        <Input
          id="bs-start"
          v-model="form.periodStart"
          type="date"
          size="sm"
          class="tnum"
          data-test="bs-start"
        />
      </div>
      <div class="space-y-1">
        <Label for="bs-compare">{{ t('bs.compare') }}</Label>
        <Select id="bs-compare" v-model="form.compare" data-test="bs-compare">
          <option v-for="c in COMPARE" :key="c" :value="c">
            {{ t(`bs.compare.${c}`) }}
          </option>
        </Select>
      </div>
      <div v-if="form.compare === 'date'" class="space-y-1">
        <Label for="bs-compare-date">{{ t('bs.compareDate') }}</Label>
        <Input
          id="bs-compare-date"
          v-model="form.compareDate"
          type="date"
          size="sm"
          class="tnum"
          data-test="bs-compare-date"
        />
      </div>
      <Button variant="outline" size="sm" type="submit">{{
        t('period.apply')
      }}</Button>
      <CsvButton
        :fetch-csv="csv"
        :file-name="
          csvFileName(
            'balance-sheet',
            asAt,
            compare === 'none'
              ? null
              : compare === 'date'
              ? q('compareDate')
              : compare
          )
        "
      />
    </form>
    <Alert v-if="bs.error.value" tone="error">{{ bs.error.value }}</Alert>
    <Skeleton
      v-if="bs.loading.value && !bs.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <template v-if="bs.data.value">
      <!-- Whether it balances: plain, as an unbalanced batch is. -->
      <Alert v-if="bs.data.value.balanced" tone="ok" data-test="bs-balanced">
        {{
          t('bs.balanced', {
            assets: amt(bs.data.value.totalAsset),
            both: amt(bs.data.value.totalLiabilityAndEquity),
          })
        }}
      </Alert>
      <Alert v-else tone="error" data-test="bs-unbalanced">
        <strong
          >⚠
          {{
            t('bs.unbalanced', {
              assets: amt(bs.data.value.totalAsset),
              both: amt(bs.data.value.totalLiabilityAndEquity),
            })
          }}</strong
        >
      </Alert>
      <Alert
        v-if="bs.data.value.comparative && !bs.data.value.comparative.balanced"
        tone="error"
        data-test="bs-compare-unbalanced"
      >
        <strong
          >⚠
          {{
            t('bs.compareUnbalanced', { date: bs.data.value.comparative.date })
          }}</strong
        >
      </Alert>
      <p class="text-sm text-text-muted" data-test="bs-dates">
        {{
          t('bs.asAt', {
            date: bs.data.value.date,
            start: bs.data.value.periodStart,
          })
        }}
        <template v-if="bs.data.value.comparative">
          · {{ t('bs.compareAsAt', { date: bs.data.value.comparative.date }) }}
        </template>
      </p>
      <Card as="div" class="overflow-x-auto">
        <table
          class="tbl tbl-statement tbl-cards tbl-cards-wide"
          role="table"
          data-test="bs-table"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('pl.account') }}</th>
              <th class="num" role="columnheader">
                {{ t('bs.balance', { date: bs.data.value.date }) }}
              </th>
              <th
                v-if="hasCompare"
                class="num text-text-muted"
                role="columnheader"
              >
                {{
                  t('bs.balance', {
                    date: bs.data.value.comparative?.date ?? '',
                  })
                }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="(r, i) in rows"
              :key="i"
              role="row"
              :class="{
                'font-semibold': r.isGroup,
                'bg-surface-subtle':
                  r.kind === 'section' ||
                  r.kind === 'total' ||
                  r.kind === 'grand',
                'font-bold': r.kind === 'grand',
              }"
              :data-kind="r.kind"
              data-test="bs-row"
            >
              <td role="cell">
                <span
                  class="inline-block"
                  :class="INDENT[Math.min(r.level, INDENT.length - 1)]"
                  >{{ r.labelKey ? t(r.label) : r.label }}</span
                >
              </td>
              <td
                class="num"
                :class="{ 'cell-none': r.kind === 'section' }"
                role="cell"
                :data-label="t('bs.balance', { date: bs.data.value.date })"
              >
                {{ r.kind === 'section' ? '' : amt(r.balance) }}
              </td>
              <td
                v-if="hasCompare"
                class="num"
                :class="{
                  'cell-none': r.kind === 'section' || r.comparative === '',
                }"
                role="cell"
                :data-label="
                  t('bs.balance', {
                    date: bs.data.value.comparative?.date ?? '',
                  })
                "
              >
                {{
                  r.kind === 'section' || r.comparative === ''
                    ? ''
                    : amt(r.comparative)
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
    </template>
  </main>
</template>
