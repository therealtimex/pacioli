<script setup lang="ts">
/**
 * G3 S9, the Report template: a statement (the profit and loss) and a
 * ledger (the general ledger), from the real parts (docs/design.md, Page
 * templates):
 *
 * - PageHeader: the report's name, back to Reports, Download CSV;
 * - a statement: StatementBar (PeriodPicker, Compare with) over the
 *   statement in its own named, focusable box. With up to four figure
 *   columns it is a table at every width (`tbl tbl-statement tbl-sticky`):
 *   the period is said once, in the bar and the column heading, never on
 *   every row. Each figure opens its ledger (`fig-link`, lib/statements
 *   ledgerLink). The rows and columns come from lib/statements (plRows,
 *   plColumns), as on the real page;
 * - a ledger: FilterBar (PeriodPicker, Account, Party) over its lines as
 *   the real page draws them (cards when the content is narrow), 50 a
 *   page with Pager (`?page=`), each page brought forward and carried
 *   forward;
 * - StateBlock: loading, an empty period, and a failure with Try again.
 *
 * Download CSV is the real CsvButton (G3 S10c): the page passes its read,
 * here a CSV of what the Screen shows, so it saves a sample file. Sample
 * data only; the real pages read GET /api/view/pl and /api/view/gl.
 */
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Card from '../../src/components/ui/Card.vue';
import FilterBar from '../../src/components/ui/FilterBar.vue';
import Input from '../../src/components/ui/Input.vue';
import Label from '../../src/components/ui/Label.vue';
import PageHeader from '../../src/components/ui/PageHeader.vue';
import CsvButton from '../../src/components/CsvButton.vue';
import Pager from '../../src/components/ui/Pager.vue';
import Select from '../../src/components/ui/Select.vue';
import StateBlock from '../../src/components/ui/StateBlock.vue';
import PeriodPicker from '../../src/components/PeriodPicker.vue';
import StatementBar from '../../src/components/StatementBar.vue';
import { documentTypeName } from '../../src/lib/docTypes';
import { amt, day, drcr, num, periodText } from '../../src/lib/format';
import { pageOf, pageQuery, pageRows } from '../../src/lib/paging';
import { session, t } from '../../src/lib/session';
import { ledgerLink, plColumns, plRows } from '../../src/lib/statements';
import type { ProfitAndLoss, StatementColumn } from '../../src/lib/statements';
import type { SampleGlLine } from '../sample/report';

const props = withDefaults(
  defineProps<{
    kind: 'pl' | 'gl';
    /** The statement, without and with its comparison. */
    pl?: ProfitAndLoss | null;
    plCompared?: ProfitAndLoss | null;
    compare?: boolean;
    /** The ledger's lines, the whole period. */
    lines?: SampleGlLine[];
    accounts?: string[];
    /** The period shown (the address's from and to, else this). */
    period: { from: string; to: string };
    /** Start filtered to this account. */
    account?: string;
    state?: 'ready' | 'loading' | 'error' | 'empty';
  }>(),
  {
    pl: null,
    plCompared: null,
    compare: false,
    lines: () => [],
    accounts: () => [],
    account: '',
    state: 'ready',
  }
);

const route = useRoute();
const router = useRouter();
const now = ref(props.state);
const q = (k: 'from' | 'to') =>
  typeof route.query[k] === 'string' ? (route.query[k] as string) : '';
const from = computed(() => q('from') || props.period.from);
const to = computed(() => q('to') || props.period.to);
const currency = computed(() => session.company?.currency ?? '');
/** Try again: it loads again (here, for a moment). */
function load() {
  now.value = 'loading';
  setTimeout(() => (now.value = 'ready'), 800);
}

/* The statement ------------------------------------------------------ */
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12', 'pl-16'];
const COMPARE = ['none', 'previousYear'] as const;
const compareWith = ref(props.compare ? 'previousYear' : 'none');
const data = computed(() =>
  compareWith.value === 'none' ? props.pl : props.plCompared ?? props.pl
);
const columns = computed(() => (data.value ? plColumns(data.value) : []));
const rows = computed(() => (data.value ? plRows(data.value) : []));
const columnLabel = (c: StatementColumn) => {
  const text = c.labelKey ? t(c.label) : periodText(c.label);
  return c.comparative && !c.labelKey
    ? t('pl.compareColumn', { label: text })
    : text;
};
const link = (account: string | undefined, j: number) =>
  ledgerLink(account, columns.value[j]?.ledger, {
    via: 'pl',
    back: route.query,
  });
function setBar(key: string, v: string) {
  if (key === 'compare') compareWith.value = v;
}

/* The ledger --------------------------------------------------------- */
const PER_PAGE = 50;
const account = ref(props.account);
const party = ref('');
const active = computed(
  () =>
    [
      account.value !== '',
      party.value.trim() !== '',
      from.value !== props.period.from || to.value !== props.period.to,
    ].filter(Boolean).length
);
/** The lines the filters find, each with its running balance among them. */
const found = computed(() => {
  const p = party.value.trim().toLowerCase();
  let balance = 0;
  return props.lines
    .filter(
      (l) =>
        l.date >= from.value &&
        l.date <= to.value &&
        (!account.value || l.account === account.value) &&
        (!p ||
          (l.party ?? '').toLowerCase().includes(p) ||
          l.referenceName.toLowerCase().includes(p))
    )
    .map((l) => {
      balance += Number(l.debit) - Number(l.credit);
      return { ...l, balance: String(balance) };
    });
});
const page = computed(() =>
  pageOf(route.query.page, found.value.length, PER_PAGE)
);
const shown = computed(() => pageRows(found.value, page.value, PER_PAGE));
/** The balance before this page's first line, and after its last. */
const broughtForward = computed(() => {
  const first = (page.value - 1) * PER_PAGE;
  return first > 0 ? found.value[first - 1]?.balance ?? '0' : '0';
});
const carriedForward = computed(
  () => shown.value[shown.value.length - 1]?.balance ?? broughtForward.value
);
// A new filter starts the ledger again at its first page.
watch([account, party, from, to], () => {
  if (route.query.page)
    void router.replace({ query: pageQuery(route.query, 1) });
});
function clear() {
  account.value = '';
  party.value = '';
  const { from: _f, to: _t, ...rest } = route.query;
  void _f;
  void _t;
  void router.replace({ query: pageQuery(rest, 1) });
}

const block = computed(() =>
  now.value === 'ready' && props.kind === 'gl' && !found.value.length
    ? 'empty'
    : now.value
);
const title = computed(() => t(props.kind === 'pl' ? 'pl.title' : 'gl.title'));
/** What Download CSV saves here: the statement or the page's lines, as shown. */
const cell = (v: string) =>
  /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
function sampleCsv(): Promise<string> {
  const table =
    props.kind === 'pl'
      ? [
          ['', ...columns.value.map(columnLabel)],
          ...rows.value.map((r) => [
            r.labelKey ? t(r.label) : r.label,
            ...r.values,
          ]),
        ]
      : [
          ['Date', 'Document', 'Account', 'Debit', 'Credit'],
          ...shown.value.map((l) => [
            l.date,
            l.referenceName,
            l.account,
            l.debit,
            l.credit,
          ]),
        ];
  return Promise.resolve(table.map((r) => r.map(cell).join(',')).join('\r\n'));
}
</script>

<template>
  <main
    class="p-3 sm:p-6 space-y-4"
    :data-currency="currency"
    :data-screen="kind === 'pl' ? 'report-pl' : 'report-gl'"
  >
    <PageHeader
      :title="title"
      :back="{ to: '/reports', label: t('nav.reports') }"
    >
      <template #actions>
        <CsvButton
          :fetch-csv="sampleCsv"
          :file-name="
            kind === 'pl' ? 'profit-and-loss.csv' : 'general-ledger.csv'
          "
        />
      </template>
    </PageHeader>

    <!-- A statement: the bar, then the statement in its own box. -->
    <template v-if="kind === 'pl'">
      <StatementBar
        id-base="s-pl"
        :from="from"
        :to="to"
        :compare="compareWith"
        :compare-options="COMPARE"
        compare-words="pl.compare"
        @set="setBar"
      />
      <StateBlock :state="block" :rows="8" @retry="load">
        <template #empty
          >Nothing posted from {{ day(from) }} to {{ day(to) }}</template
        >
        <template #empty-description
          >The books start on 2025-01-01. Pick a period from then.</template
        >
        <Card
          as="div"
          tabindex="0"
          class="overflow-x-auto"
          role="region"
          :aria-label="t('statement.frame', { title })"
          data-test="statement-frame"
        >
          <table
            class="tbl tbl-statement tbl-sticky"
            role="table"
            data-test="pl-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" class="cell-account">
                  {{ t('pl.account') }}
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
                  <!-- A range wraps at its dash, never inside a date. -->
                  <span v-else class="th-wrap"
                    ><template v-for="(d, k) in c.label.split('..')" :key="k"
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
                  'font-semibold': r.isGroup,
                  'bg-surface-subtle': r.kind !== 'account',
                  'font-bold': r.kind === 'net',
                }"
                :data-kind="r.kind"
                data-test="pl-row"
              >
                <td role="cell" class="cell-account">
                  <span
                    class="inline-block"
                    :class="INDENT[Math.min(r.level, INDENT.length - 1)]"
                    >{{ r.labelKey ? t(r.label) : r.label }}</span
                  >
                </td>
                <td
                  v-for="(c, j) in columns"
                  :key="c.key"
                  class="num"
                  :class="{
                    'cell-none': r.values[j] === '',
                    'text-text-muted': c.comparative,
                  }"
                  role="cell"
                >
                  <router-link
                    v-if="r.values[j] !== '' && link(r.account, j)"
                    :to="link(r.account, j)!"
                    class="fig-link"
                    :aria-label="
                      t('statement.openLedger', {
                        amount: amt(r.values[j]),
                        account: r.account ?? '',
                        column: columnLabel(c),
                      })
                    "
                    data-test="pl-figure-link"
                    >{{ amt(r.values[j]) }}</router-link
                  >
                  <template v-else>{{
                    r.values[j] === '' ? '' : amt(r.values[j])
                  }}</template>
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      </StateBlock>
    </template>

    <!-- A ledger: its filters, its lines 50 a page. -->
    <template v-else>
      <FilterBar :active="active" id-base="s-gl-filters" @clear="clear">
        <PeriodPicker :from="from" :to="to" id-base="s-gl-period" />
        <div class="space-y-1">
          <Label for="s-gl-account">{{ t('doc.col.account') }}</Label>
          <Select id="s-gl-account" v-model="account" size="sm">
            <option value="">{{ t('gl.anyType') }}</option>
            <option v-for="a in accounts" :key="a" :value="a">
              {{ a }}
            </option>
          </Select>
        </div>
        <div class="space-y-1">
          <Label for="s-gl-party">{{ t('doc.col.party') }}</Label>
          <Input
            id="s-gl-party"
            v-model="party"
            type="search"
            size="sm"
            autocomplete="off"
          />
        </div>
      </FilterBar>

      <StateBlock
        :state="block"
        :rows="10"
        :error="t('state.failed')"
        retry-focus="block"
        @retry="load"
      >
        <template #empty>{{ t('ledger.empty') }}</template>
        <template v-if="active" #empty-action>
          <Button variant="outline" size="sm" @click="clear">{{
            t('gl.clear')
          }}</Button>
        </template>
        <Card as="div" class="overflow-x-auto box-hug-content">
          <table
            class="tbl tbl-cards tbl-cards-wide tbl-cards-content"
            role="table"
            data-test="gl-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('ledger.col.date') }}</th>
                <th role="columnheader">{{ t('ledger.col.document') }}</th>
                <th role="columnheader">{{ t('doc.col.account') }}</th>
                <th role="columnheader">{{ t('ledger.col.party') }}</th>
                <th role="columnheader">{{ t('ledger.col.remark') }}</th>
                <th class="num" role="columnheader">
                  {{ t('batch.col.debit') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('batch.col.credit') }}
                </th>
                <th v-if="account" class="num" role="columnheader">
                  {{ t('ledger.col.balance') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <!-- A running balance only for one account (docs/design.md, Page
                   templates): across all accounts each document nets to zero. -->
              <tr
                v-if="account"
                class="bg-surface-subtle font-semibold"
                role="row"
                data-test="gl-brought-forward"
              >
                <td :colspan="7" role="cell">{{ t('gl.broughtForward') }}</td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('ledger.col.balance')"
                >
                  {{ drcr(broughtForward) }}
                </td>
              </tr>
              <tr
                v-for="(l, i) in shown"
                :key="i"
                role="row"
                data-test="gl-line"
              >
                <td class="whitespace-nowrap" role="cell">{{ day(l.date) }}</td>
                <td
                  class="cell-doc"
                  role="cell"
                  :data-label="t('ledger.col.document')"
                >
                  <router-link
                    :to="{
                      name: 'document',
                      params: {
                        schemaName: l.referenceType,
                        name: l.referenceName,
                      },
                    }"
                    class="link"
                    data-test="gl-doc"
                    >{{ documentTypeName(t, l.referenceType) }}
                    <span class="id">{{ l.referenceName }}</span></router-link
                  >
                </td>
                <td
                  class="break-words"
                  role="cell"
                  :data-label="t('doc.col.account')"
                >
                  {{ l.account }}
                </td>
                <td
                  class="break-words"
                  :class="{ 'cell-none': !l.party }"
                  role="cell"
                  :data-label="t('ledger.col.party')"
                >
                  {{ l.party ?? '' }}
                </td>
                <td
                  class="max-w-xs cell-remark"
                  :class="{ 'cell-none': !l.remark }"
                  role="cell"
                  :data-label="t('ledger.col.remark')"
                >
                  {{ l.remark ?? '' }}
                </td>
                <td
                  class="num"
                  :class="{ 'cell-none': !amt(l.debit, null, true) }"
                  role="cell"
                  :data-label="t('batch.col.debit')"
                >
                  {{ amt(l.debit, null, true) }}
                </td>
                <td
                  class="num"
                  :class="{ 'cell-none': !amt(l.credit, null, true) }"
                  role="cell"
                  :data-label="t('batch.col.credit')"
                >
                  {{ amt(l.credit, null, true) }}
                </td>
                <td
                  v-if="account"
                  class="num"
                  role="cell"
                  :data-label="t('ledger.col.balance')"
                >
                  {{ drcr(l.balance) }}
                </td>
              </tr>
              <tr
                v-if="account"
                class="bg-surface-subtle font-semibold"
                role="row"
                data-test="gl-carried-forward"
              >
                <td :colspan="7" role="cell">{{ t('gl.carriedForward') }}</td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('ledger.col.balance')"
                >
                  {{ drcr(carriedForward) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Pager :total="found.length" :page-size="PER_PAGE" class="mt-4">
          <template #count>{{ num(found.length) }} postings</template>
        </Pager>
      </StateBlock>
    </template>
  </main>
</template>
