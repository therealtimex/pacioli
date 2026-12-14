<script setup lang="ts">
/**
 * Trial balance for a period, plain or TT133; every account (a TT133 group
 * too) opens its ledger.
 *
 * Task ga3 (G3 area 3, issue 146): the Report template (docs/design.md,
 * Page templates): PageHeader (back to Reports; the view has no CSV), the
 * statement's bar with the period, the Plain / TT133 tabs as its views; a
 * trial balance that doesn't balance is the page's one stop; the table in
 * StateBlock, a period with nothing posted said in words. Six figure
 * columns: a table at every width that scrolls in its box below 640 px,
 * its account column staying in view (`tbl-statement tbl-sticky`).
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { trialBalanceRows, type PlainTrialBalance, type Tt133TrialBalance } from '../lib/views';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { errorWords } from '../lib/pageState';
import {
  reportState,
  reportsBack,
  wordsWithValues,
} from '../lib/reportPage';
import Tabs from '../components/ui/Tabs.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';

const route = useRoute();
const router = useRouter();
// Literal class names, so the Tailwind purge keeps them.
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12', 'pl-16'];
const period = usePeriod();
const format = computed(() => (route.query.format === 'tt133' ? 'tt133' : 'plain'));

const tb = useLoad(async () =>
  (
    await api.view<{ trialBalance: PlainTrialBalance | Tt133TrialBalance }>(
      token(),
      'trial-balance',
      { from: period.value.from, to: period.value.to, format: format.value }
    )
  ).trialBalance
);
const view = computed(() => (tb.data.value ? trialBalanceRows(tb.data.value) : null));
const block = computed(() =>
  reportState(
    { data: view.value, error: tb.error.value },
    !!view.value && !view.value.rows.length
  )
);

function setFormat(f: 'plain' | 'tt133') {
  void router.replace({ query: { ...route.query, format: f } });
}
function ledgerLink(account: string) {
  return { path: '/ledger', query: { account, from: period.value.from, to: period.value.to } };
}

onMounted(tb.load);
watch([period, format], () => void tb.load());
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="trial-balance">
    <PageHeader :title="t('tb.title')" :back="reportsBack()" />
    <Notice
      v-if="view && !view.balanced"
      level="stop"
      :title="t('tb.unbalanced')"
      data-test="tb-unbalanced"
    />
    <StatementBar
      id-base="tb"
      :from="period.from"
      :to="period.to"
      compare="none"
      :compare-options="[]"
      compare-words="pl.compare"
    />
    <Tabs
      :model-value="format"
      :items="
        (['plain', 'tt133'] as const).map((f) => ({
          value: f,
          label: t(`tb.format.${f}`),
          attrs: { 'data-format': f },
        }))
      "
      :label="t('tb.format')"
      id-base="tb-format"
      :controls="block === 'ready' ? 'tb-panel' : undefined"
      @update:model-value="(f) => setFormat(f as 'plain' | 'tt133')"
    />
    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(tb.error.value)"
      retry-focus="block"
      @retry="tb.load"
    >
      <template #empty>
        <span data-test="report-empty"
          ><template
            v-for="(w, k) in wordsWithValues('report.emptyPeriod', {
              from: day(period.from),
              to: day(period.to),
            })"
            :key="k"
            ><span v-if="w.value" class="whitespace-nowrap">{{ w.text }}</span
            ><template v-else>{{ w.text }}</template></template
          ></span
        >
      </template>
      <template #empty-description>{{ t('report.emptyPeriodHelp') }}</template>
      <Card
        v-if="view"
        id="tb-panel"
        tabindex="0"
        as="div"
        class="overflow-x-auto box-hug"
        role="tabpanel"
        :aria-labelledby="`tb-format-${format}`"
      >
        <table class="tbl tbl-statement tbl-sticky" data-test="tb-table">
          <thead>
            <tr>
              <th rowspan="2">{{ t('tb.col.account') }}</th>
              <th colspan="2" class="text-center">{{ t('tb.col.opening') }}</th>
              <th colspan="2" class="text-center">{{ t('tb.col.period') }}</th>
              <th colspan="2" class="text-center">{{ t('tb.col.closing') }}</th>
            </tr>
            <tr>
              <template v-for="i in 3" :key="`h${i}`">
                <th class="num">{{ t('batch.col.debit') }}</th>
                <th class="num">{{ t('batch.col.credit') }}</th>
              </template>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in view.rows"
              :key="r.account"
              :class="r.isGroup ? 'bg-surface-subtle font-semibold' : ''"
            >
              <!-- Product/UX's U1 recheck 1 (lead r106): a long account name
                   wraps at its spaces, so the six figures fit 720 px of
                   content (1024 with the sidebar) in either font. -->
              <td class="tb-account">
                <span
                  class="inline-block"
                  :class="INDENT[Math.min(r.level, INDENT.length - 1)]"
                >
                  <router-link
                    :to="ledgerLink(r.account)"
                    class="link"
                    :data-test="r.isGroup ? 'tb-group' : 'tb-account'"
                  >
                    {{ r.label }}
                  </router-link>
                </span>
              </td>
              <td class="num">{{ amt(r.openingDebit, null, true) }}</td>
              <td class="num">{{ amt(r.openingCredit, null, true) }}</td>
              <td class="num">{{ amt(r.debit, null, true) }}</td>
              <td class="num">{{ amt(r.credit, null, true) }}</td>
              <td class="num">{{ amt(r.closingDebit, null, true) }}</td>
              <td class="num">{{ amt(r.closingCredit, null, true) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr
              :class="
                view.balanced
                  ? 'font-semibold'
                  : 'font-bold bg-status-danger-surface text-status-danger-fg'
              "
              data-test="tb-total"
            >
              <td>{{ t('batch.total') }}</td>
              <td class="num">{{ amt(view.totals.openingDebit) }}</td>
              <td class="num">{{ amt(view.totals.openingCredit) }}</td>
              <td class="num">{{ amt(view.totals.debit) }}</td>
              <td class="num">{{ amt(view.totals.credit) }}</td>
              <td class="num">{{ amt(view.totals.closingDebit) }}</td>
              <td class="num">{{ amt(view.totals.closingCredit) }}</td>
            </tr>
          </tfoot>
        </table>
      </Card>
    </StateBlock>
  </main>
</template>

<style>
.tb-account {
  min-width: 9rem;
}
/* Task ga3 (Product/UX ga3 ask 1, Q2): below 640 px the account column
   stays in view while the figures scroll (tbl-sticky), so it is capped and
   at least two figures show beside it at 390 px. */
@media (max-width: 639px) {
  .tb-account {
    max-width: 9rem;
  }
}
/* The header has two rows: the account's cell spans both, so the second
   row's first cell is a figure's (Debit) and stays where it is. The shared
   rule (styles.css, tbl-sticky) sticks every row's first cell. */
[data-test='tb-table'] thead tr + tr > th:first-child {
  position: static !important;
}
</style>
