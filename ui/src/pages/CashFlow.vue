<script setup lang="ts">
/**
 * Cash flow statement (#28, indirect method), as the view gives it: periods
 * as columns, the total, and with a comparison its periods and total, like
 * the profit and loss. Operating, investing, financing, each line's accounts
 * indented under it, then the cash. Under it, the classification `basis`
 * behind every line. A table from 640 px; labelled cards below.
 *
 * #72 R1: one bar (Period, Compare with, Columns), applied at once; with no
 * dates the view picks the year to date; one column by default, and a
 * tie-out line: cash at the start + net change = cash at the end. R2: an
 * account row's figures open its ledger, and the cash lines the cash
 * account's when there is one (the view's `ledger` per column).
 *
 * #85 (core2 r112): books that start inside the range bring their opening
 * balances in: a row "Opening balances brought in" (only when there are
 * some), and the tie-out reads cash at the start + opening balances brought
 * in (the entries and their day) + net change = cash at the end, for the
 * Total and, under it, for each column, each marked as the view's `tiesOut`
 * says (never recomputed here).
 *
 * Task ga3 (G3 area 3, issue 146): the Report template (docs/design.md,
 * Page templates): PageHeader (back to Reports, Download CSV); a tie-out
 * that doesn't tie is the page's one stop under it, one that ties a note
 * under the bar; the statement in StateBlock. With up to four figure
 * columns it stays a table at every width (lib/reportPage). The cash at
 * the start and the end are real figures even when nothing moved, so the
 * statement shows for any period (no "nothing posted" state here).
 *
 * Issue 239 round 4 (Product/UX Q1): Tabs, Statement | From profit to
 * cash (`view=bridge`; components/CashBridge.vue). The bridge reads one
 * range: the bar leaves Compare and Columns out there (both stay in the
 * address for the statement), and Download CSV gives its steps. The
 * statement's lines have no "why?" (Product/UX Q3): the bridge's steps do.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  cfColumns,
  cfLineLabel,
  cfRows,
  cfTieOuts,
  type CashFlow,
  type CashFlowTieOut,
} from '../lib/reports';
import { csvFileName, ledgerLink } from '../lib/statements';
import { session, t } from '../lib/session';
import { amt, day, isIsoDate, periodText, today } from '../lib/format';
import { defaultPeriod } from '../lib/views';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import {
  reportState,
  reportsBack,
  statementTableClass,
} from '../lib/reportPage';
import Card from '../components/ui/Card.vue';
import Icon from '../components/ui/Icon.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import CooperativeStatementNote from '../components/CooperativeStatementNote.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';
import FirstYearCompareNote from '../components/FirstYearCompareNote.vue';
import CsvButton from '../components/CsvButton.vue';
import CashBridge from '../components/CashBridge.vue';
import Tabs from '../components/ui/Tabs.vue';

const route = useRoute();
const router = useRouter();
// Literal class names, so the Tailwind purge keeps them.
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12'];
/** #72 R1: one column (the whole range) unless asked. */
const PERIODICITY = ['none', 'monthly', 'quarterly', 'yearly'] as const;
const COMPARE = ['none', 'previousPeriod', 'previousYear'] as const;
/** A date in the address, or '' (then the view picks it). */
const dateQ = (k: string) => {
  const v = route.query[k];
  return typeof v === 'string' && isIsoDate(v) ? v : '';
};
/** The dates shown: the address's, else the view's, else the year so far. */
const period = computed(() => {
  const fy = defaultPeriod(session.companyView, today());
  return {
    from: dateQ('from') || cf.data.value?.fromDate || fy.from,
    to: dateQ('to') || cf.data.value?.toDate || (today() < fy.to ? today() : fy.to),
  };
});
const periodicity = computed(() =>
  (PERIODICITY as readonly string[]).includes(String(route.query.periodicity))
    ? String(route.query.periodicity)
    : 'none'
);
const compare = computed(() =>
  (COMPARE as readonly string[]).includes(String(route.query.compare))
    ? String(route.query.compare)
    : 'none'
);
/** Issue 239 round 4: which tab, from the address. */
const VIEWS = ['statement', 'bridge'] as const;
const view = computed(() =>
  route.query.view === 'bridge' ? 'bridge' : 'statement'
);
function setView(v: string) {
  void router.replace({
    query: { ...route.query, view: v === 'bridge' ? 'bridge' : undefined },
  });
}
const params = (format?: string) => ({
  from: dateQ('from') || undefined,
  to: dateQ('to') || undefined,
  periodicity: periodicity.value,
  compare: compare.value === 'none' ? undefined : compare.value,
  format,
});
const cf = useLoad(
  async () =>
    (await api.view<{ cashFlow: CashFlow }>(token(), 'cash-flow', params()))
      .cashFlow
);
const columns = computed(() => (cf.data.value ? cfColumns(cf.data.value) : []));
const rows = computed(() => (cf.data.value ? cfRows(cf.data.value) : []));
const tieOuts = computed(() =>
  cf.data.value ? cfTieOuts(cf.data.value) : []
);
/** The Total's (the main range's) tie-out. */
const totalTie = computed(
  () => tieOuts.value.find((x) => x.key === 'total') ?? null
);
/**
 * #85: a tie-out in words, the entries brought in named with their day; S4
 * (core2 r113): a start that takes an opening entry (the range starts where
 * the books start) says so, and each entry named links to the entry, as
 * the figures link to the ledger. The words are the locale's; an entry
 * goes in as a marker and comes out as its own part, so no markup is built
 * from text.
 */
type TiePart = { text: string; entry?: undefined } | { entry: string };
const MARK = '\u0001';
function tieParts(x: CashFlowTieOut): TiePart[] {
  const named: string[] = [];
  const ref = (entry: string) => `${MARK}${named.push(entry) - 1}${MARK}`;
  const opening = x.openedBy.length
    ? t(
        x.openedBy.length === 1
          ? 'cf.openingIncludesOne'
          : 'cf.openingIncludesMany',
        { amount: amt(x.opening), entries: x.openedBy.map(ref).join(', ') }
      )
    : amt(x.opening);
  const change = amt(x.change);
  const closing = amt(x.closing);
  let text: string;
  if (!x.broughtIn)
    text = t(x.ties ? 'cf.tieOut' : 'cf.tieOutBroken', {
      opening,
      change,
      closing,
    });
  else {
    const entries = x.entries
      .map((e) =>
        t('cf.tieOutEntry', { entry: ref(e.entry), date: day(e.date) })
      )
      .join('; ');
    text = t(x.ties ? 'cf.tieOutBrought' : 'cf.tieOutBroughtBroken', {
      opening,
      brought: entries ? `${amt(x.broughtIn)} (${entries})` : amt(x.broughtIn),
      change,
      closing,
    });
  }
  return text
    .split(MARK)
    .map((p, i): TiePart => (i % 2 ? { entry: named[Number(p)] } : { text: p }))
    .filter((p) => p.entry !== undefined || p.text !== '');
}
/** An entry named in a tie-out: its page (an opening entry is a journal entry). */
const entryLink = (entry: string) => ({
  name: 'document',
  params: { schemaName: 'JournalEntry', name: entry },
});
const block = computed(() =>
  reportState({ data: cf.data.value, error: cf.error.value })
);
const columnTieOuts = computed(() =>
  tieOuts.value.length > 1
    ? tieOuts.value.map((x, j) => ({
        ...x,
        column: columnLabel(columns.value[j]),
      }))
    : []
);
const columnLabel = (c: {
  label: string;
  labelKey?: boolean;
  comparative: boolean;
}) => {
  const text = c.labelKey ? t(c.label) : periodText(c.label);
  return c.comparative && !c.labelKey
    ? t('pl.compareColumn', { label: text })
    : text;
};
async function csv() {
  if (view.value === 'bridge')
    return (
      await api.view<{ cashBridge: { csv: string } }>(token(), 'cash-bridge', {
        from: dateQ('from') || undefined,
        to: dateQ('to') || undefined,
        format: 'csv',
      })
    ).cashBridge.csv;
  return (
    await api.view<{ cashFlow: CashFlow }>(token(), 'cash-flow', params('csv'))
  ).cashFlow.csv;
}
/** A basis line key in words (the UI's for a known key). */
function cfLineText(line: string) {
  const l = cfLineLabel(line, line);
  return l.labelKey ? t(l.label) : l.label;
}
function setBar(key: string, value: string) {
  if (key === 'columns')
    void router.replace({ query: { ...route.query, periodicity: value } });
  else if (key === 'compare')
    void router.replace({
      query: { ...route.query, compare: value === 'none' ? undefined : value },
    });
}
/** #72 R2: a figure's ledger (its account, its column's query), or null. */
const link = (
  account: string | undefined,
  j: number,
  figure?: string
) =>
  ledgerLink(account, columns.value[j]?.ledger, {
    via: 'cf',
    back: route.query,
    figure,
  });
/** The statement is read on its own tab only (the bridge reads its own). */
const loadStatement = () => {
  if (view.value === 'statement') void cf.load();
};
onMounted(loadStatement);
watch(
  [() => dateQ('from'), () => dateQ('to'), periodicity, compare, view],
  loadStatement
);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="cash-flow">
    <PageHeader :title="t('cf.title')" :back="reportsBack()">
      <template #actions>
        <CsvButton
          :fetch-csv="csv"
          :file-name="
            view === 'bridge'
              ? csvFileName('cash-bridge', period.from, period.to)
              : csvFileName(
                  'cash-flow',
                  period.from,
                  period.to,
                  periodicity === 'none' ? null : periodicity,
                  compare === 'none' ? null : compare
                )
          "
        />
      </template>
    </PageHeader>
    <BooksChangedNotice :up-to="period.to" />
    <!-- #72 R1: the tie-out, in figures: the whole range's opening, net
         change and closing, as the view gives them; #85: and the opening
         balances brought in. Task ga3: one that doesn't tie is the page's
         stop; one that ties, a note under the bar. -->
    <Notice
      v-if="view === 'statement' && totalTie && !totalTie.ties"
      level="stop"
      data-test="cf-reconciles"
      :data-reconciles="totalTie.ties"
      ><template v-for="(p, k) in tieParts(totalTie)" :key="k"
        ><router-link
          v-if="p.entry !== undefined"
          :to="entryLink(p.entry)"
          class="link"
          data-test="cf-tie-entry"
          >{{ p.entry }}</router-link
        ><template v-else>{{ p.text }}</template></template
      ></Notice
    >
    <StatementBar
      id-base="cf"
      :from="period.from"
      :to="period.to"
      :compare="compare"
      :compare-options="view === 'bridge' ? [] : COMPARE"
      compare-words="pl.compare"
      :columns="periodicity"
      :column-options="view === 'bridge' ? [] : PERIODICITY"
      @set="setBar"
    />
    <Tabs
      :model-value="view"
      :items="
        VIEWS.map((v) => ({
          value: v,
          label: t(`bridge.tab.${v}`),
          attrs: { 'data-view': v },
        }))
      "
      :label="t('bridge.tabs')"
      id-base="cf-view"
      controls="cf-view-panel"
      @update:model-value="setView"
    />
    <div
      id="cf-view-panel"
      role="tabpanel"
      :aria-labelledby="`cf-view-${view}`"
      class="space-y-4"
    >
      <CashBridge
        v-if="view === 'bridge'"
        :from="dateQ('from')"
        :to="dateQ('to')"
      />
      <template v-else>
        <template v-if="cf.data.value">
          <Notice level="note" data-test="cf-method"
            >{{ t('cf.method')
            }}<template v-if="cf.data.value.comparative">
              ·
              {{
                t('pl.compareRange', {
                  from: cf.data.value.comparative.fromDate,
                  to: cf.data.value.comparative.toDate,
                })
              }}
            </template></Notice
          >
          <FirstYearCompareNote :data="cf.data.value" />
          <Notice
            v-if="totalTie && totalTie.ties"
            level="note"
            data-test="cf-reconciles"
            :data-reconciles="totalTie.ties"
            ><template v-for="(p, k) in tieParts(totalTie)" :key="k"
              ><router-link
                v-if="p.entry !== undefined"
                :to="entryLink(p.entry)"
                class="link"
                data-test="cf-tie-entry"
                >{{ p.entry }}</router-link
              ><template v-else>{{ p.text }}</template></template
            ></Notice
          >
        </template>
        <CooperativeStatementNote :data="cf.data.value" />
        <StateBlock
          :state="block"
          :rows="8"
          :error="errorWords(cf.error.value)"
          @retry="cf.load"
        >
          <!-- Product/UX ga3 ask 2 S3-2: 16 px between the block's parts. -->
          <div v-if="cf.data.value" class="space-y-4">
            <details
              v-if="columnTieOuts.length"
              class="text-sm"
              :open="columnTieOuts.some((x) => !x.ties) || undefined"
              data-test="cf-tie-columns"
            >
              <summary class="cursor-pointer link">
                {{
                  t(
                    columnTieOuts.some((x) => !x.ties)
                      ? 'cf.tieOutColumnsBroken'
                      : 'cf.tieOutColumns'
                  )
                }}
              </summary>
              <ul class="mt-2 space-y-1">
                <li
                  v-for="x in columnTieOuts"
                  :key="x.key"
                  class="flex gap-2"
                  data-test="cf-tie-column"
                  :data-ties="x.ties"
                >
                  <Icon
                    :name="x.ties ? 'check-circle' : 'warning-circle'"
                    class="flex-shrink-0 mt-0.5"
                    :class="
                      x.ties
                        ? 'text-status-success-fg'
                        : 'text-status-danger-fg'
                    "
                  />
                  <span
                    ><span class="font-semibold">{{ x.column }}:</span>{{ ' '
                    }}<template v-for="(p, k) in tieParts(x)" :key="k"
                      ><router-link
                        v-if="p.entry !== undefined"
                        :to="entryLink(p.entry)"
                        class="link"
                        data-test="cf-tie-entry"
                        >{{ p.entry }}</router-link
                      ><template v-else>{{ p.text }}</template></template
                    ></span
                  >
                </li>
              </ul>
            </details>
            <Card
              id="cf-panel"
              tabindex="0"
              as="div"
              class="overflow-x-auto"
              role="region"
              :aria-label="t('statement.frame', { title: t('cf.title') })"
              data-test="statement-frame"
            >
              <table
                :class="statementTableClass(columns.length)"
                role="table"
                data-test="cf-table"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" class="cell-account">
                      {{ t('cf.line') }}
                    </th>
                    <th
                      v-for="c in columns"
                      :key="c.key"
                      class="num"
                      :class="c.comparative ? 'text-text-muted' : ''"
                      role="columnheader"
                    >
                      <span v-if="c.labelKey" class="th-wrap">{{
                        t(c.label)
                      }}</span>
                      <span v-else class="th-wrap"
                        ><template
                          v-for="(d, k) in c.label.split('..')"
                          :key="k"
                          ><template v-if="k">{{ ' – ' }}</template
                          ><span class="whitespace-nowrap">{{
                            day(d)
                          }}</span></template
                        ></span
                      >
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="(r, i) in rows"
                    :key="i"
                    role="row"
                    :class="{
                      'font-semibold':
                        r.kind === 'section' || r.kind === 'total',
                      'bg-surface-subtle':
                        r.kind === 'total' || r.kind === 'net',
                      'font-bold': r.kind === 'net',
                      'text-text-muted text-sm': r.kind === 'account',
                    }"
                    :data-kind="r.kind"
                    data-test="cf-row"
                  >
                    <td
                      role="cell"
                      class="cell-account"
                      :colspan="r.kind === 'section' ? columns.length + 1 : 1"
                    >
                      <span
                        class="inline-block"
                        :class="INDENT[Math.min(r.level, INDENT.length - 1)]"
                        >{{ r.labelKey ? t(r.label) : r.label }}</span
                      >
                    </td>
                    <template v-if="r.kind !== 'section'">
                      <td
                        v-for="(c, j) in columns"
                        :key="c.key"
                        class="num"
                        :class="{ 'cell-none': r.values[j] === '' }"
                        role="cell"
                        :data-label="columnLabel(c)"
                      >
                        <router-link
                          v-if="r.values[j] !== '' && link(r.account, j)"
                          :to="link(r.account, j, r.values[j])!"
                          class="fig-link"
                          :aria-label="
                            t('statement.openLedger', {
                              amount: amt(r.values[j]),
                              account: r.account ?? '',
                              column: columnLabel(c),
                            })
                          "
                          data-test="cf-figure-link"
                          >{{ amt(r.values[j]) }}</router-link
                        >
                        <template v-else>{{
                          r.values[j] === '' ? '' : amt(r.values[j])
                        }}</template>
                      </td>
                    </template>
                  </tr>
                </tbody>
              </table>
            </Card>

            <!-- The classification behind every line, for the accountant. -->
            <Card class="p-4 space-y-3" data-test="cf-basis">
              <h2 class="font-semibold text-lg">{{ t('cf.basis.title') }}</h2>
              <p class="text-sm">
                {{
                  t('cf.basis.chart', {
                    chart: cf.data.value.basis.chart,
                    cash: cf.data.value.basis.cashAccounts.join(', '),
                  })
                }}
              </p>
              <details>
                <summary class="cursor-pointer link">
                  {{
                    t('cf.basis.accounts', {
                      count: cf.data.value.basis.accounts.length,
                    })
                  }}
                </summary>
                <table
                  class="tbl tbl-cards tbl-cards-wide mt-2"
                  role="table"
                  data-test="cf-basis-accounts"
                >
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader">{{ t('doc.col.account') }}</th>
                      <th role="columnheader">{{ t('cf.basis.section') }}</th>
                      <th role="columnheader">{{ t('cf.basis.source') }}</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    <tr
                      v-for="a in cf.data.value.basis.accounts"
                      :key="a.account"
                      role="row"
                    >
                      <td class="break-words" role="cell">{{ a.account }}</td>
                      <td role="cell" :data-label="t('cf.basis.section')">
                        {{ t(`cf.section.${a.section}`)
                        }}{{ a.line ? ` · ${cfLineText(a.line)}` : '' }}
                      </td>
                      <td role="cell" :data-label="t('cf.basis.source')">
                        {{ t(`cf.source.${a.source}`) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </details>
              <p
                v-if="cf.data.value.basis.unclassified.length"
                class="text-sm font-semibold"
                data-test="cf-basis-unclassified"
              >
                {{
                  t('cf.basis.unclassified', {
                    count: cf.data.value.basis.unclassified.length,
                  })
                }}
              </p>
              <p class="text-sm text-text-muted">
                {{
                  t('cf.basis.entries', {
                    closing: cf.data.value.basis.closingEntries.length,
                    revaluation: cf.data.value.basis.revaluationEntries.length,
                    settings: cf.data.value.basis.settings.length,
                  })
                }}
              </p>
            </Card>
          </div>
        </StateBlock>
      </template>
    </div>
  </main>
</template>
