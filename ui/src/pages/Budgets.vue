<script setup lang="ts">
/**
 * #43, `#/budgets?budget&fromPeriod&toPeriod&account&figure&ytd`
 * (in Reports; lib/budgets.ts). Read-only: a budget is set only through
 * the agent's set_budget.
 * - The budgets by fiscal year, each with its counts; the chosen one's
 *   history (who, when, why, and what changed per account).
 * - Its variance: account × month (the budget, the actual or the variance
 *   in each month, or their running figures), each row's range total of
 *   all three, the variance in words (over / under / on budget); groups
 *   summed up the tree in bold, a group's subtree on its own; a disabled
 *   account marked; the balance sheet note (the movement, not the
 *   balance); Download CSV.
 * - Issue 233 (Product/UX, PRODUCTUX-233.md): Year to date in the running
 *   total's place (the view's `ytd=true`, from the budget's first month;
 *   the same figures with the default range); an old `cumulative=1`
 *   address opens it. A range total's small line: the side's words (income
 *   above / below, expense over / under), the percent and the favourable
 *   or unfavourable word, coloured there only; never colour on month
 *   cells. On a phone with months as totals only, the month choices are
 *   hidden (they change nothing visible there).
 * - Rows posted on a group itself: their own row under the group
 *   (`postedOnGroup`), "posted on the group itself", not budgeted.
 * - #93: a cost centre / project filter (the P&L's DimensionFilter) narrows
 *   the lines and the rows alike; Projects compared is linked.
 *
 * Task ga3 (G3 area 3, issue 146): the Report template.
 * - PageHeader: the title, the intro and the Projects compared link; back
 *   to Reports; with a variance, Download CSV in its actions.
 * - The budgets (by year) are the page's own row. One FilterBar of
 *   selects, each applied on change: From month, To month, the cost centre
 *   or project; Clear drops them all. The Figure and Running tabs are the
 *   views, under the bar.
 * - Notes under the bar: on a phone the months the totals cover, and how
 *   to see every month (Product/UX ga3 S3-2), then what is shown (a
 *   project's year, an account's tree), then the reading key (S4-2).
 * - StateBlock for the list's read and the variance's.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  budgetChangeSummary,
  budgetCsvName,
  budgetCards,
  budgetInForce,
  budgetMonths,
  budgetVersionLine,
  cellOf,
  chosenBudget,
  FIGURES,
  isBalanceSheet,
  rowKey,
  monthEnd,
  rowSections,
  varianceWords,
  percentText,
  type BudgetDetail,
  type BudgetSummary,
  type BudgetVariance,
  type Figure,
} from '../lib/budgets';
import {
  dimensionQuery,
  filterOptions,
  readDimensions,
  type DimensionQuery,
} from '../lib/dimensions';
import {
  budgetsConflictOf,
  compareQuery,
  comparisonParams,
  type BudgetsConflict,
} from '../lib/projectComparison';
import { ApiError } from '../lib/api';
import { isNamedApprover, session, t, tn } from '../lib/session';
import {
  amt,
  dateRange,
  periodText,
  when,
  zonedDay,
} from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Badge from '../components/ui/Badge.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Tabs from '../components/ui/Tabs.vue';
import CsvButton from '../components/CsvButton.vue';
import DimensionFilter from '../components/DimensionFilter.vue';
import BudgetRequestLine from '../components/BudgetRequestLine.vue';
import { redirectFor } from '../lib/credentials';
import { saySigned, whyLink } from '../lib/why';

usePageTitle(() => t('budgets.title'));
const route = useRoute();
const router = useRouter();
// Literal class names, so the Tailwind purge keeps them.
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12', 'pl-16'];
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string).trim() : '';

const list = useLoad(
  async () =>
    (await api.view<{ budgets: BudgetSummary[] }>(token(), 'budgets', {}))
      .budgets
);
// Issue 233 round 2: a card per budget in force or draft of its own; a
// revision and a replaced version are lines in a card.
const years = computed(() => budgetCards(list.data.value ?? []));
const chosen = computed(() =>
  list.data.value ? chosenBudget(list.data.value, q('budget')) : null
);
/** A budget's figures on this page (the address's other choices reset). */
const budgetTo = (name: string) => ({
  query: {
    ...route.query,
    budget: name,
    fromPeriod: undefined,
    toPeriod: undefined,
    account: undefined,
  },
});
/** Issue 233 round 2: the version shown, in one line above the table. */
const versionLine = computed(() =>
  summary.value ? budgetVersionLine(summary.value, zonedDay) : null
);
/** The chosen budget's summary (the address may differ in letter case). */
const summary = computed(() => {
  const name = chosen.value;
  if (!name) return null;
  const key = name.normalize('NFC').toLocaleLowerCase();
  return (
    (list.data.value ?? []).find(
      (b) => b.name.normalize('NFC').toLocaleLowerCase() === key
    ) ?? null
  );
});
const months = computed(() =>
  summary.value
    ? budgetMonths(summary.value.fromDate, summary.value.toDate)
    : []
);
/** A month from the address, only if it is one of the budget's. */
const monthQuery = (k: string) =>
  months.value.includes(q(k)) ? q(k) : undefined;
const fromPeriod = computed(() => monthQuery('fromPeriod'));
const toPeriod = computed(() => monthQuery('toPeriod'));
const account = computed(() => q('account'));
const figure = computed<Figure>(() =>
  (FIGURES as readonly string[]).includes(q('figure'))
    ? (q('figure') as Figure)
    : 'variance'
);
const ytd = computed(
  () => q('ytd') === '1' || q('cumulative') === '1'
);
/** #93: the lines and rows of a cost centre or project (or none set). */
const dims = computed(() => dimensionQuery(route.query));
const dimsKey = computed(() => JSON.stringify(dims.value));
const dimOptions = ref<ReturnType<typeof filterOptions>>({
  costCenters: [],
  projects: [],
});
function setDims(x: DimensionQuery) {
  setQuery({
    costCenter: x.costCenter,
    project: x.project,
    unassigned: x.unassigned,
  });
}

/**
 * v3 (S4 4): narrowed to a project, whether the budget being read is in
 * one of the project's overlaps (the comparison's 409), so the link to the
 * comparison carries it and counts what was just read.
 */
const projectOverlap = ref<BudgetsConflict | null>(null);
watch(
  () => JSON.stringify([dims.value.project ?? null, chosen.value ?? null]),
  async () => {
    projectOverlap.value = null;
    const project = dims.value.project;
    if (typeof project !== 'string' || !project || !chosen.value) return;
    try {
      await api.view(
        token(),
        'project-comparison',
        comparisonParams([project], [])
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 409)
        projectOverlap.value = budgetsConflictOf(err.details);
    }
  },
  { immediate: true }
);

const detail = useLoad(async () =>
  chosen.value
    ? (
        await api.view<{ budgets: BudgetDetail[] }>(token(), 'budgets', {
          name: chosen.value,
        })
      ).budgets[0] ?? null
    : null
);
const params = (format?: string) => ({
  budget: chosen.value ?? '',
  fromPeriod: fromPeriod.value,
  toPeriod: toPeriod.value,
  account: account.value || undefined,
  ytd: ytd.value ? 'true' : undefined,
  ...dims.value,
  format,
});
const variance = useLoad(async () =>
  chosen.value
    ? api.view<BudgetVariance>(token(), 'budget-variance', params())
    : null
);
/**
 * Issue 239 round 4 (Product/UX): an income or expense row's variance
 * opens why it differs from the budget (explain_change, base budget), for
 * the months read. Not under a cost centre or project filter (explain_change
 * reads the whole account), nor on a row posted on a group itself.
 */
function varianceWhy(r: {
  account: string;
  rootType: string;
  postedOnGroup?: boolean;
}) {
  const x = v.value;
  if (
    !x ||
    r.postedOnGroup ||
    (r.rootType !== 'Income' && r.rootType !== 'Expense') ||
    Object.keys(dims.value).length > 0 ||
    redirectFor(session.role, isNamedApprover(), 'why')
  )
    return null;
  return whyLink(
    {
      subject: r.account,
      from: `${x.fromPeriod}-01`,
      to: monthEnd(x.toPeriod),
      base: 'budget',
      budget: x.budget,
    },
    { via: 'budgets', back: route.query }
  );
}
async function csv() {
  return (await api.view<BudgetVariance>(token(), 'budget-variance', params('csv')))
    .csv;
}
const v = computed(() => variance.data.value ?? null);
const sections = computed(() => (v.value ? rowSections(v.value.rows) : []));
const shownMonths = computed(() =>
  v.value?.rows[0]?.periods.map((p) => p.period) ??
  months.value.filter(
    (m) =>
      (!fromPeriod.value || m >= fromPeriod.value) &&
      (!toPeriod.value || m <= toPeriod.value)
  )
);
/**
 * Below 640 px each account is a card: with more than three months it
 * shows the range's totals only (the month cells as `cell-none`).
 */
const cardTotalsOnly = computed(() => shownMonths.value.length > 3);
const anyBalanceSheet = computed(() =>
  (v.value?.rows ?? []).some((r) => isBalanceSheet(r.rootType))
);
const history = computed(() =>
  [...(detail.data.value?.history ?? [])].reverse().map((h) => ({
    ...h,
    summary: budgetChangeSummary(h),
  }))
);
/** The ledger of an account for the months shown. */
const ledgerTo = (accountName: string) =>
  v.value
    ? {
        name: 'ledger',
        query: {
          account: accountName,
          from: `${v.value.fromPeriod}-01`,
          to: monthEnd(v.value.toPeriod),
        },
      }
    : { name: 'ledger', query: { account: accountName } };

function setQuery(values: Record<string, string | undefined>) {
  void router.replace({ query: { ...route.query, ...values } });
}
/** "2027-01 – 2027-12", or one month alone. */
const monthRange = (from: string, to: string) =>
  from === to ? periodText(from) : `${periodText(from)} – ${periodText(to)}`;
const SHOWN = 4;
/** The filters set: months away from the budget's ends, a centre or project. */
const active = computed(
  () =>
    (fromPeriod.value && fromPeriod.value !== months.value[0] ? 1 : 0) +
    (toPeriod.value && toPeriod.value !== months.value[months.value.length - 1]
      ? 1
      : 0) +
    (dims.value.costCenter || dims.value.project || dims.value.unassigned
      ? 1
      : 0)
);
/** Clear: the budget's months and no centre or project, at once. */
function clearFilters() {
  setQuery({
    fromPeriod: undefined,
    toPeriod: undefined,
    costCenter: undefined,
    project: undefined,
    unassigned: undefined,
  });
}
const listBlock = computed(() =>
  reportState(
    { data: list.data.value, error: list.error.value },
    !!list.data.value && !list.data.value.length
  )
);
const varianceBlock = computed(() =>
  reportState(
    { data: v.value, error: variance.error.value },
    !!v.value && !v.value.rows.length
  )
);

onMounted(list.load);
onMounted(async () => {
  try {
    dimOptions.value = filterOptions(
      readDimensions(
        await api.view<Record<string, unknown>>(token(), 'dimensions')
      )
    );
  } catch {
    /* no filter offered */
  }
});
watch(chosen, () => {
  void detail.load();
});
watch([chosen, fromPeriod, toPeriod, account, ytd, dimsKey], () => {
  void variance.load();
});
</script>

<template>
  <main
    class="mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="budgets"
  >
    <PageHeader :title="t('budgets.title')" :back="reportsBack()">
      <template #intro
        >{{ t('budgets.intro') }}{{ ' '
        }}<router-link
          class="link"
          :to="{ name: 'project-comparison' }"
          data-test="budgets-to-projects"
          >{{ t('budgets.toProjects') }}</router-link
        ></template
      >
      <template v-if="chosen && v" #actions>
        <CsvButton
          :fetch-csv="csv"
          :file-name="
            budgetCsvName({
              budget: v.budget,
              fromPeriod: v.fromPeriod,
              toPeriod: v.toPeriod,
              account: account || null,
              ytd,
              dimension:
                dims.costCenter ??
                dims.project ??
                (dims.unassigned ? `no-${dims.unassigned}` : null),
            })
          "
        />
      </template>
    </PageHeader>

    <StateBlock
      :state="listBlock"
      :rows="3"
      :error="errorWords(list.error.value)"
      @retry="list.load"
    >
      <template #empty
        ><span data-test="budgets-none">{{ t('budgets.none') }}</span></template
      >
      <section
        v-if="years.length"
        class="space-y-3"
        :aria-label="t('budgets.listTitle')"
        data-test="budgets-list"
      >
        <div
          v-for="y in years"
          :key="`${y.fromDate}..${y.toDate}`"
          class="space-y-2"
          data-test="budget-year"
        >
          <h2 class="text-lg font-semibold">
            {{ t('budgets.year', { range: dateRange(y.fromDate, y.toDate) }) }}
          </h2>
          <ul class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <li v-for="c in y.cards" :key="c.budget.name">
              <Card
                class="p-3 h-full space-y-1"
                :class="
                  summary && summary.name === c.budget.name
                    ? 'ring-2 ring-primary'
                    : ''
                "
                :data-budget="c.budget.name"
                :data-status="c.budget.status ?? 'setBefore'"
                data-test="budget-item"
              >
                <p class="flex flex-wrap items-center gap-2">
                  <router-link
                    class="link font-semibold break-words"
                    :to="budgetTo(c.budget.name)"
                    :aria-current="
                      summary && summary.name === c.budget.name
                        ? 'true'
                        : undefined
                    "
                    >{{ c.budget.name }}</router-link
                  >
                  <!-- Product/UX round 2: a badge for Draft only. -->
                  <Badge
                    v-if="c.budget.status === 'draft'"
                    variant="warning"
                    data-test="budget-draft"
                    >{{ t('budgets.draft') }}</Badge
                  >
                </p>
                <p
                  v-if="c.budget.description"
                  class="text-sm text-text-muted break-words"
                >
                  {{ c.budget.description }}
                </p>
                <p class="text-sm text-text-muted">
                  {{ tn('budgets.accounts', c.budget.accountCount) }} ·
                  {{ tn('budgets.lines', c.budget.lineCount) }}
                </p>
                <p
                  v-if="c.budget.status === 'official'"
                  class="text-sm text-text-muted"
                  data-test="budget-official"
                >
                  {{
                    t('budgets.officialSince', {
                      date: zonedDay(c.budget.officialSince),
                      name: c.budget.approvedBy ?? '',
                    })
                  }}
                </p>
                <p
                  v-else-if="budgetInForce(c.budget)"
                  class="text-sm text-text-muted"
                  data-test="budget-set-before"
                >
                  {{ t('budgets.setBefore') }}
                </p>
                <BudgetRequestLine
                  v-if="c.budget.status === 'draft'"
                  :budget="c.budget"
                />
                <!-- A revision: a line in its budget's card, with its
                     request and a link to its figures. -->
                <div
                  v-for="r in c.revisions"
                  :key="r.name"
                  class="border-t border-border pt-1 text-sm"
                  :class="
                    summary?.name === r.name
                      ? 'border-l-2 border-l-accent pl-2'
                      : ''
                  "
                  :aria-current="summary?.name === r.name ? 'true' : undefined"
                  :data-revision="r.name"
                  data-test="budget-revision"
                >
                  <p class="flex flex-wrap gap-x-1">
                    <span>{{ t('budgets.revisionLabel') }}:</span>
                    <span class="font-semibold break-words">{{ r.name }}</span>
                    <span aria-hidden="true">·</span>
                    <router-link
                      class="link"
                      :to="budgetTo(r.name)"
                      data-test="budget-revision-see"
                      >{{ t('budgets.seeFigures') }}</router-link
                    >
                  </p>
                  <p
                    v-if="r.revises && r.revises !== c.budget.name"
                    class="text-text-muted"
                    data-test="budget-revision-base-gone"
                  >
                    {{ t('budgets.baseGone', { name: r.revises }) }}
                  </p>
                  <BudgetRequestLine :budget="r" />
                </div>
                <p
                  v-for="e in c.earlier"
                  :key="e.name"
                  class="text-sm text-text-muted"
                  data-test="budget-earlier"
                >
                  <router-link class="link" :to="budgetTo(e.name)">{{
                    t('budgets.replaced', {
                      name: e.name,
                      date: zonedDay(e.supersededAt),
                    })
                  }}</router-link>
                </p>
              </Card>
            </li>
          </ul>
        </div>
      </section>

      <template v-if="chosen">
        <FilterBar
          :active="active"
          id-base="budget-filters"
          data-test="budget-controls"
          @clear="clearFilters"
        >
          <div v-if="months.length" class="space-y-1">
            <Label for="budget-from">{{ t('budgets.fromMonth') }}</Label>
            <Select
              id="budget-from"
              :model-value="v?.fromPeriod ?? fromPeriod ?? months[0]"
              data-test="budget-from"
              @update:model-value="(x) => setQuery({ fromPeriod: x })"
            >
              <option v-for="m in months" :key="m" :value="m">
                {{ periodText(m) }}
              </option>
            </Select>
          </div>
          <div v-if="months.length" class="space-y-1">
            <Label for="budget-to">{{ t('budgets.toMonth') }}</Label>
            <Select
              id="budget-to"
              :model-value="
                v?.toPeriod ?? toPeriod ?? months[months.length - 1]
              "
              data-test="budget-to"
              @update:model-value="(x) => setQuery({ toPeriod: x })"
            >
              <option v-for="m in months" :key="m" :value="m">
                {{ periodText(m) }}
              </option>
            </Select>
          </div>
          <DimensionFilter
            :query="dims"
            :options="dimOptions"
            id-base="budget-dims"
            @change="setDims"
          />
        </FilterBar>
        <div
          class="flex-wrap items-end gap-4"
          :class="cardTotalsOnly ? 'hidden sm:flex' : 'flex'"
          data-test="budget-views"
        >
          <Tabs
            :model-value="figure"
            :items="
              FIGURES.map((f) => ({
                value: f,
                label: t(`budgets.figure.${f}`),
                attrs: { 'data-figure': f },
              }))
            "
            :label="t('budgets.figure')"
            id-base="budget-figure"
            controls="budget-panel"
            @update:model-value="(x) => setQuery({ figure: x })"
          />
          <Tabs
            :model-value="ytd ? '1' : '0'"
            :items="[
              {
                value: '0',
                label: t('budgets.eachMonth'),
                attrs: { 'data-ytd': '0' },
              },
              {
                value: '1',
                label: t('budgets.ytd'),
                attrs: { 'data-ytd': '1' },
              },
            ]"
            :label="t('budgets.runningLabel')"
            id-base="budget-ytd"
            @update:model-value="
              (x) =>
                setQuery({
                  ytd: x === '1' ? '1' : undefined,
                  cumulative: undefined,
                })
            "
          />
        </div>
        <!-- Product/UX ga3 S3-2, S4-2: right under the bar, how to see every
           month on a phone; then what is shown; then the reading key. -->
        <Notice
          v-if="cardTotalsOnly && v && v.rows.length"
          level="note"
          class="sm:hidden"
          data-test="budget-narrow"
        >
          {{ t('budgets.narrow') }}
        </Notice>
        <!-- #93 S3 5: narrowed to a project, this is one year of it. -->
        <Notice
          v-if="typeof dims.project === 'string' && dims.project"
          level="note"
          data-test="budget-project-year"
        >
          {{ t('budgets.onlyYear', { project: dims.project }) }}
          {{ ' ' }}
          <router-link
            class="link"
            :to="{
              name: 'project-comparison',
              query: compareQuery(dims.project, chosen ?? null, projectOverlap),
            }"
            data-test="budget-project-compare"
            >{{
              t('budgets.compareProject', { project: dims.project })
            }}.</router-link
          >
        </Notice>
        <Notice v-if="account" level="note" data-test="budget-subtree">
          {{ t('budgets.subtree', { account }) }}
          {{ ' ' }}
          <router-link
            class="link"
            :to="{ query: { ...route.query, account: undefined } }"
            data-test="budget-subtree-all"
            >{{ t('budgets.allAccounts') }}</router-link
          >
        </Notice>
        <Notice level="note" data-test="budget-help">
          {{ t('budgets.help') }}
        </Notice>
        <Notice
          v-if="anyBalanceSheet"
          level="note"
          data-test="budget-balance-sheet-note"
          >{{ t('budgets.balanceSheetNote') }}</Notice
        >

        <StateBlock
          :state="varianceBlock"
          :rows="4"
          :error="errorWords(variance.error.value)"
          retry-focus="block"
          @retry="variance.load"
        >
          <template #empty
            ><span data-test="budget-rows-none">{{
              t('budgets.noRows')
            }}</span></template
          >
          <!-- Issue 233 round 2 (Product/UX): the version shown, one line. -->
          <p
            v-if="versionLine"
            class="text-sm font-medium mb-2"
            :data-version="summary?.status ?? 'setBefore'"
            data-test="budget-version"
          >
            {{ t(versionLine.key, versionLine.params) }}
          </p>
          <!-- Product/UX ga3 S3-2: on a phone, the months the cards' totals
             cover, once, above them. -->
          <Notice
            v-if="v"
            level="note"
            class="sm:hidden"
            data-test="budget-range"
            >{{
              t('budgets.totalsFor', {
                range: monthRange(v.fromPeriod, v.toPeriod),
              })
            }}</Notice
          >
          <Card
            v-if="v && v.rows.length"
            id="budget-panel"
            tabindex="0"
            as="div"
            class="overflow-x-auto"
            role="tabpanel"
            :aria-labelledby="`budget-figure-${figure}`"
          >
            <!-- Up to 639 px one card per account: each month and the totals
             labelled. -->
            <table
              class="tbl tbl-cards tbl-cards-wide tbl-sticky"
              role="table"
              data-test="budget-table"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" rowspan="2" class="cell-account">
                    {{ t('budgets.account') }}
                  </th>
                  <th role="columnheader" class="text-center" colspan="3">
                    {{
                      t('budgets.total', {
                        range: monthRange(v.fromPeriod, v.toPeriod),
                      })
                    }}
                  </th>
                  <th
                    role="columnheader"
                    class="text-center"
                    :colspan="shownMonths.length"
                  >
                    {{
                      t(ytd ? 'budgets.monthsYtd' : 'budgets.monthsEach', {
                        figure: t(`budgets.figure.${figure}`),
                      })
                    }}
                  </th>
                </tr>
                <tr role="row">
                  <th role="columnheader" class="num">
                    {{ t('budgets.figure.budget') }}
                  </th>
                  <th role="columnheader" class="num">
                    {{ t('budgets.figure.actual') }}
                  </th>
                  <th role="columnheader" class="num">
                    {{ t('budgets.figure.variance') }}
                  </th>
                  <th
                    v-for="m in shownMonths"
                    :key="m"
                    role="columnheader"
                    class="num"
                  >
                    <span class="whitespace-nowrap">{{ periodText(m) }}</span>
                  </th>
                </tr>
              </thead>
              <tbody
                v-for="s in sections"
                :key="s.rootType"
                role="rowgroup"
                :data-root="s.rootType"
              >
                <tr role="row" class="bg-surface-subtle" data-kind="section">
                  <td
                    role="cell"
                    class="cell-account font-semibold"
                    :colspan="shownMonths.length + 4"
                    data-test="budget-section"
                  >
                    <!-- Task gp3 (gp1 follow-up 5): the band's name stays in
                         view while the year scrolls sideways. -->
                    <span class="sticky-label">{{
                      t(`budgets.root.${s.rootType}`)
                    }}</span>
                  </td>
                </tr>
                <tr
                  v-for="r in s.rows"
                  :key="rowKey(r)"
                  role="row"
                  :class="{ 'font-semibold': r.isGroup }"
                  :data-account="r.account"
                  :data-own="r.postedOnGroup ? '1' : undefined"
                  :data-group="r.isGroup ? '1' : '0'"
                  data-test="budget-row"
                >
                  <td role="cell" class="cell-account">
                    <span
                      class="inline-block break-words"
                      :class="INDENT[Math.min(r.level, INDENT.length - 1)]"
                      ><router-link class="link" :to="ledgerTo(r.account)">{{
                        r.account
                      }}</router-link
                      ><span
                        v-if="r.postedOnGroup"
                        class="block text-xs text-text-muted"
                        data-test="budget-own-row"
                        >{{ t('budgets.ownRow') }}</span
                      ><template v-if="r.disabled"
                        >{{ ' '
                        }}<Badge
                          variant="outline"
                          data-test="budget-disabled"
                          >{{ t('budgets.disabled') }}</Badge
                        ></template
                      ><template v-if="r.isGroup && r.account !== account"
                        >{{ ' '
                        }}<router-link
                          class="link block text-xs font-normal"
                          :to="{
                            query: { ...route.query, account: r.account },
                          }"
                          data-test="budget-only"
                          >{{ t('budgets.onlyThis') }}</router-link
                        ></template
                      ></span
                    >
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('budgets.figure.budget')"
                    data-test="budget-total-budget"
                  >
                    <span
                      v-if="r.postedOnGroup"
                      class="text-xs text-text-muted"
                      data-test="budget-not-budgeted"
                      >{{ t('budgets.notBudgeted') }}</span
                    >
                    <template v-else>{{ amt(r.total.budget) }}</template>
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('budgets.figure.actual')"
                    data-test="budget-total-actual"
                  >
                    {{ amt(r.total.actual) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('budgets.figure.variance')"
                    data-test="budget-total-variance"
                  >
                    <router-link
                      v-if="varianceWhy(r)"
                      :to="varianceWhy(r)!"
                      class="fig-link"
                      :aria-label="
                        t('why.budgetLinkLabel', {
                          account: r.account,
                          amount: saySigned(r.total.variance, session.lang),
                        })
                      "
                      data-test="budget-why"
                      >{{ amt(r.total.variance) }}</router-link
                    >
                    <template v-else>{{ amt(r.total.variance) }}</template>
                    <span
                      class="block text-xs font-normal text-text-muted"
                      data-test="budget-variance-words"
                    >
                      <template v-if="r.postedOnGroup">{{
                        t('budgets.notBudgeted')
                      }}</template>
                      <template v-else>
                        <!-- Product/UX 233a as-built S3: at most two small
                           lines, each whole: the side words, then the
                           percent and the mark. -->
                        <span class="block whitespace-nowrap">{{
                          t(varianceWords(r.total, r.rootType).key)
                        }}</span>
                        <span
                          v-if="
                            varianceWords(r.total, r.rootType).percent ||
                            varianceWords(r.total, r.rootType).mark
                          "
                          class="block whitespace-nowrap"
                          data-test="budget-variance-second"
                        >
                          <span
                            v-if="varianceWords(r.total, r.rootType).percent"
                            data-test="budget-variance-percent"
                            >{{
                              percentText(
                                varianceWords(r.total, r.rootType).percent!,
                                session.lang
                              )
                            }}</span
                          >
                          <template
                            v-if="
                              varianceWords(r.total, r.rootType).percent &&
                              varianceWords(r.total, r.rootType).mark
                            "
                          >
                            ·
                          </template>
                          <span
                            v-if="varianceWords(r.total, r.rootType).mark"
                            :class="
                              r.total.favourable
                                ? 'text-status-success-fg'
                                : 'text-status-danger-fg'
                            "
                            :data-favourable="r.total.favourable ? '1' : '0'"
                            data-test="budget-variance-mark"
                            >{{
                              t(varianceWords(r.total, r.rootType).mark!)
                            }}</span
                          >
                        </span>
                      </template>
                    </span>
                  </td>
                  <td
                    v-for="p in r.periods"
                    :key="p.period"
                    role="cell"
                    class="num"
                    :class="{ 'cell-none': cardTotalsOnly }"
                    :data-label="periodText(p.period)"
                    :data-period="p.period"
                  >
                    {{
                      r.postedOnGroup && figure === 'budget'
                        ? ''
                        : amt(cellOf(p, figure, ytd))
                    }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </StateBlock>

        <section
          v-if="detail.data.value"
          class="space-y-2"
          data-test="budget-history"
        >
          <h2 class="text-lg font-semibold">
            {{ t('budgets.historyTitle', { budget: detail.data.value.name }) }}
          </h2>
          <p
            v-if="detail.data.value.description"
            class="text-sm text-text-muted break-words"
          >
            {{ detail.data.value.description }}
          </p>
          <EmptyState v-if="!history.length" data-test="budget-history-none">
            {{ t('budgets.noHistory') }}
          </EmptyState>
          <ol v-else class="space-y-2">
            <li
              v-for="h in history"
              :key="h.auditRecord"
              class="text-sm"
              data-test="budget-change"
            >
              <p>
                <span class="font-semibold">{{
                  t(
                    h.kind === 'BudgetAdded'
                      ? 'budgets.added'
                      : 'budgets.changed'
                  )
                }}</span>
                {{ ' ' }}
                <span class="tnum">{{ when(h.at) }}</span
                ><template v-if="h.agentId"
                  >{{ ' · '
                  }}{{ t('budgets.by', { agent: h.agentId }) }}</template
                >
              </p>
              <p v-if="h.reason" class="text-text-muted break-words">
                {{ t('budgets.why', { reason: h.reason }) }}
              </p>
              <p
                v-if="h.summary.dates && h.before && h.after"
                data-test="budget-change-dates"
              >
                {{
                  t('budgets.changedDates', {
                    before: dateRange(h.before.fromDate, h.before.toDate),
                    after: dateRange(h.after.fromDate, h.after.toDate),
                  })
                }}
              </p>
              <p
                v-if="h.summary.description"
                data-test="budget-change-description"
              >
                {{ t('budgets.changedDescription') }}
              </p>
              <ul class="pl-4 list-disc">
                <li
                  v-for="l in h.summary.lines.slice(0, SHOWN)"
                  :key="l.account"
                  class="break-words"
                  data-test="budget-change-line"
                >
                  {{ l.account }}:
                  {{
                    l.before === null
                      ? t('budgets.lineAdded', { after: amt(l.after) })
                      : l.after === null
                      ? t('budgets.lineRemoved', { before: amt(l.before) })
                      : t('budgets.lineChanged', {
                          before: amt(l.before),
                          after: amt(l.after),
                        })
                  }}
                  <span class="text-text-muted">{{
                    tn('budgets.monthsChanged', l.months.length)
                  }}</span>
                </li>
              </ul>
              <details v-if="h.summary.lines.length > SHOWN">
                <summary class="link cursor-pointer">
                  {{ tn('budgets.more', h.summary.lines.length - SHOWN) }}
                </summary>
                <ul class="pl-4 list-disc">
                  <li
                    v-for="l in h.summary.lines.slice(SHOWN)"
                    :key="l.account"
                    class="break-words"
                  >
                    {{ l.account }}:
                    {{
                      l.before === null
                        ? t('budgets.lineAdded', { after: amt(l.after) })
                        : l.after === null
                        ? t('budgets.lineRemoved', { before: amt(l.before) })
                        : t('budgets.lineChanged', {
                            before: amt(l.before),
                            after: amt(l.after),
                          })
                    }}
                  </li>
                </ul>
              </details>
            </li>
          </ol>
        </section>
      </template>
    </StateBlock>
  </main>
</template>
