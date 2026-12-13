<script setup lang="ts">
/**
 * G3 S8 Screen: Home as D2 puts it, from the real parts: PageHeader, then
 * NeedsYou (up to four NeedsYouCards, or one line when nothing waits),
 * StatusBand (where the books are), then the year so far: the figures
 * (Figures pattern) and net profit by month (ChartSvg, a loss in red),
 * with its figures in a table behind "Show the figures".
 *
 * The next filing (a card and a band item) is sample data: Pacioli has no
 * due-date source yet, so the real page shows it only once there is one.
 * The real page (ui/src/pages/Home.vue) moves onto these parts in its own
 * change.
 */
import { computed, ref } from 'vue';
import ChartSvg from '../../src/components/ChartSvg.vue';
import EmptyState from '../../src/components/ui/EmptyState.vue';
import NeedsYou from '../../src/components/ui/NeedsYou.vue';
import type { NeedsYouItem } from '../../src/components/ui/NeedsYou.vue';
import PageHeader from '../../src/components/ui/PageHeader.vue';
import StateBlock from '../../src/components/ui/StateBlock.vue';
import StatusBand from '../../src/components/ui/StatusBand.vue';
import type { StatusItem } from '../../src/components/ui/StatusBand.vue';
import type { ChartSeries } from '../../src/lib/charts';
import { compactNumber, shortMonth } from '../../src/lib/charts';
import { amt, periodText } from '../../src/lib/format';
import { session, t } from '../../src/lib/session';
import {
  HOME_MONTHS,
  HOME_TODAY,
  LONG_SUPPLIER,
  NEW_COMPANY,
  US_BAND,
  US_YEAR,
  VN_BAND,
  VN_NEEDS,
  VN_YEAR,
} from '../sample/home';

const props = withDefaults(
  defineProps<{
    /**
     * needs: the Vietnamese sample, four things wait; clear: the US
     * sample, nothing waits; first: a company made today; loading; error:
     * what waits didn't load (the rest did); long: long names.
     */
    state?: 'needs' | 'clear' | 'first' | 'loading' | 'error' | 'long';
    companyName?: string;
  }>(),
  { state: 'needs', companyName: '' }
);

const us = computed(() => props.state === 'clear');
const year = computed(() => (us.value ? US_YEAR : VN_YEAR));
const money = (v: string) => amt(v, year.value.currency);

/** The needs-you part: failed until Try again, then loads. */
const needsState = ref<'loading' | 'error' | 'ready'>(
  props.state === 'loading'
    ? 'loading'
    : props.state === 'error'
    ? 'error'
    : 'ready'
);
function retry() {
  needsState.value = 'loading';
  setTimeout(() => (needsState.value = 'ready'), 700);
}

const needs = computed<NeedsYouItem[]>(() => {
  if (props.state === 'clear') return [];
  if (props.state === 'first')
    return [
      {
        key: 'agent',
        icon: 'robot',
        title: 'Connect your agent',
        detail:
          'It records sales, bills and bank lines. Nothing is posted until you approve it.',
        action: 'Connect it',
        to: '/settings',
      },
    ];
  const n = VN_NEEDS;
  const party = props.state === 'long' ? LONG_SUPPLIER : n.approval.party;
  return [
    {
      key: 'approval',
      icon: 'seal-check',
      title: '1 approval waiting',
      figure: money(n.approval.amount),
      unit: 'VND',
      detail: `${n.approval.docType} to ${party}, asked today at ${n.approval.asked}.`,
      action: 'Review it',
      to: '/approvals',
    },
    {
      key: 'close',
      icon: 'calendar-check',
      title: `Close ${n.close.month}`,
      figure: String(n.close.openItems),
      unit: 'open items',
      detail: `${n.close.drafts} drafts aren’t posted and ${n.close.bankLines} bank lines aren’t matched.`,
      action: 'Open month end',
      to: '/month-end',
      tone: 'attention',
    },
    {
      key: 'filing',
      icon: 'file-text',
      title: `${n.filing.name}, ${n.filing.period}`,
      figure: n.filing.due,
      unit: 'due',
      detail: `In ${n.filing.daysLeft} days. Monthly: your agent prepares it once ${n.close.month} is closed.`,
      action: 'Open tax reports',
      to: '/reports',
      tone: 'attention',
    },
    {
      key: 'overdue',
      icon: 'clock',
      title: `${n.overdue.customers} customers overdue`,
      figure: money(n.overdue.total),
      unit: 'VND',
      detail: `Oldest: ${n.overdue.oldestInvoice}, ${n.overdue.oldestDays} days.`,
      action: 'See who owes',
      to: '/overdue',
    },
  ];
});

const band = computed<StatusItem[]>(() => {
  if (props.state === 'first')
    return [
      {
        key: 'closed',
        icon: 'lock-simple',
        label: 'Books closed',
        value: 'Not yet',
        note: `The books start ${NEW_COMPANY.started}`,
      },
      {
        key: 'bank',
        icon: 'bank',
        label: 'Bank reconciled',
        value: 'Not yet',
        note: 'No bank statement yet',
      },
      {
        key: 'filing',
        icon: 'calendar-blank',
        label: 'Next filing',
        value: 'None due yet',
      },
      {
        key: 'agent',
        icon: 'robot',
        label: 'Your agent',
        value: 'Not connected',
        note: 'Connect it under Needs you',
      },
    ];
  if (us.value)
    return [
      {
        key: 'closed',
        icon: 'lock-simple',
        label: 'Books closed',
        value: `To ${US_BAND.closedTo}`,
        note: 'Up to date',
      },
      {
        key: 'bank',
        icon: 'bank',
        label: 'Bank reconciled',
        value: `To ${US_BAND.bankTo}`,
      },
      {
        key: 'filing',
        icon: 'calendar-blank',
        label: 'Next filing',
        value: `Due ${US_BAND.filing.due}`,
        note: `${US_BAND.filing.name}, ${US_BAND.filing.period}`,
      },
      {
        key: 'agent',
        icon: 'robot',
        label: 'Your agent',
        value: US_BAND.agentLast,
        note: `${US_BAND.agentWeek} documents this week`,
      },
    ];
  return [
    {
      key: 'closed',
      icon: 'lock-simple',
      label: 'Books closed',
      value: `To ${VN_BAND.closedTo}`,
      note: `${VN_BAND.openMonth} still open`,
      warn: true,
    },
    {
      key: 'bank',
      icon: 'bank',
      label: 'Bank reconciled',
      value: `To ${VN_BAND.bankTo}`,
    },
    {
      key: 'filing',
      icon: 'calendar-blank',
      label: 'Next filing',
      value: `Due ${VN_NEEDS.filing.due}`,
      note: `${VN_NEEDS.filing.name}, ${VN_NEEDS.filing.period}`,
    },
    {
      key: 'agent',
      icon: 'robot',
      label: 'Your agent',
      value: VN_BAND.agentLast,
      note: `${VN_BAND.agentWeek} documents this week`,
    },
  ];
});

const lossMonths = computed(
  () => year.value.net.filter((v) => Number(v) < 0).length
);
const figures = computed(() => {
  const y = year.value;
  const n = lossMonths.value;
  return [
    {
      key: 'income',
      label: 'Income',
      amount: y.totals.income,
      note: 'Year to date',
    },
    {
      key: 'expense',
      label: 'Expenses',
      amount: y.totals.expense,
      note: 'Year to date',
    },
    {
      key: 'net',
      label: 'Net profit',
      amount: y.totals.net,
      note: n
        ? `${n} ${n === 1 ? 'month' : 'months'} with a loss`
        : 'No month with a loss',
    },
    {
      key: 'cash',
      label: 'Cash in bank',
      amount: y.cash,
      note: `At ${y.cashAsOf}, last reconciled`,
    },
  ];
});

const categories = computed(() =>
  HOME_MONTHS.map((m) => ({
    short: shortMonth(m, session.lang),
    long: periodText(m.label),
  }))
);
const series = computed<ChartSeries[]>(() => [
  {
    key: 'net',
    label: t('chart.net'),
    kind: 'bar',
    tone: 3,
    lossTone: 'danger',
    values: year.value.net,
  },
]);
const tick = (n: number) => compactNumber(n, session.lang);
const format = (v: string) => money(v);
const title = computed(() => props.companyName || session.company?.name || '');
</script>

<template>
  <main class="mx-auto p-3 sm:p-6 space-y-6" data-screen="home">
    <PageHeader
      :title="title"
      :intro="`Fiscal year 2026 so far · Saturday ${HOME_TODAY}`"
    />

    <!-- One StateBlock throughout, so it says "Loaded" once the part is in;
         NeedsYou brings its own heading when ready. -->
    <div class="space-y-3">
      <h2
        v-if="needsState !== 'ready'"
        id="home-needs-wait"
        class="text-lg font-semibold"
      >
        {{ t('needsYou.heading') }}
      </h2>
      <StateBlock
        :state="needsState"
        :rows="2"
        error="Pacioli couldn’t read what waits for you. Nothing was changed."
        retry-focus="block"
        @retry="retry"
      >
        <NeedsYou :items="needs" />
      </StateBlock>
    </div>

    <StateBlock v-if="state === 'loading'" state="loading" :rows="1" />
    <StatusBand v-else :items="band" />

    <section aria-labelledby="home-year" class="space-y-3">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="home-year" class="text-lg font-semibold">Year so far</h2>
        <span v-if="state !== 'first'" class="text-sm text-text-muted tnum"
          >{{ year.currency }} · 2026-01-01 to {{ HOME_TODAY }}</span
        >
      </div>
      <StateBlock v-if="state === 'loading'" state="loading" :rows="3" />
      <EmptyState v-else-if="state === 'first'" icon="folder-open">
        Nothing recorded yet
        <template #description
          >The figures and the chart appear after the first approved
          document.</template
        >
      </EmptyState>
      <template v-else>
        <ul
          class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
          role="list"
        >
          <li
            v-for="f in figures"
            :key="f.key"
            class="ui-card p-4 space-y-1"
            data-test="figure"
          >
            <p class="text-sm text-text-muted">{{ f.label }}</p>
            <p class="text-figure font-semibold tnum">
              <span class="whitespace-nowrap">{{ money(f.amount) }}</span>
              {{ ' ' }}
              <span class="text-sm font-normal text-text-muted">{{
                year.currency
              }}</span>
            </p>
            <p class="text-sm text-text-muted">{{ f.note }}</p>
          </li>
        </ul>
        <figure class="ui-card p-4 space-y-2 min-w-0" data-test="chart-net">
          <figcaption id="home-net-caption" class="font-medium">
            {{ t('chart.netByMonth') }}
          </figcaption>
          <p class="text-sm text-text-muted">{{ t('chart.netHint') }}</p>
          <ChartSvg
            id-base="home-net"
            labelledby="home-net-caption"
            :categories="categories"
            :series="series"
            :tick="tick"
            :format="format"
          />
          <details data-test="chart-net-figures">
            <summary class="link cursor-pointer text-sm">
              {{ t('chart.figures') }}
            </summary>
            <div class="overflow-x-auto mt-2">
              <table class="tbl tbl-cards" role="table">
                <caption class="sr-only">
                  {{
                    t('chart.netByMonth')
                  }}
                </caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('chart.month') }}</th>
                    <th class="num" role="columnheader">
                      {{ t('chart.net') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr v-for="(c, i) in categories" :key="i" role="row">
                    <td class="tnum whitespace-nowrap" role="cell">
                      {{ c.long }}
                    </td>
                    <td class="num" role="cell" :data-label="t('chart.net')">
                      {{ money(year.net[i]) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        </figure>
      </template>
    </section>
  </main>
</template>
