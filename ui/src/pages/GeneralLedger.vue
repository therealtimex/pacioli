<script setup lang="ts">
/**
 * General ledger (#4): posted lines across accounts, filtered by dates,
 * account (a group takes its leaves), party and document, paged. Each
 * line opens its document. A table from 640 px; labelled cards below.
 *
 * Task ga3 (G3 area 3, issue 146): the Report template's ledger.
 * - PageHeader: the title, back to Reports, Download CSV in its actions
 *   (the view's whole ledger, as before).
 * - One FilterBar that is one form (Product/UX ga3 ask 1, Q3): From, To,
 *   Account, Party, Document type, Document, the cost centre or project
 *   and Group by. Nothing applies on change: Enter or Apply (last) applies
 *   them together; Clear empties every one and applies at once. An
 *   account the books haven't got is said at its field (S3-1), not as a
 *   failure.
 * - Area 3 rule: the running balance only within an account. The Balance
 *   column, Brought forward, Carried forward and the opening and closing
 *   show once an account (or a group) is applied; until then a note says
 *   how to see it. "In the period" always shows. A leaf account drops the
 *   Account column (S4-1). Every figure is the view's own.
 * - 50 lines a page by `?page=` (lead Q1; the view pages, so page n reads
 *   offset (n − 1) × 50); an old link's `?offset=` opens the page that
 *   holds that line. A new filter starts at page 1.
 * - StateBlock: a period with nothing posted says so, Clear as its action
 *   when filters are set; a failure in words with Try again.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { csvFileName, type GeneralLedger } from '../lib/statements';
import { session, t, tn } from '../lib/session';
import { documentTypeName } from '../lib/docTypes';
import { amt, day, drcr, nonZero, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { defaultPeriod } from '../lib/views';
import { focusAfter } from '../lib/focusHeading';
import { errorWords } from '../lib/pageState';
import { focusFirstFilter, toPageTop } from '../lib/listPage';
import {
  LEDGER_PAGE_SIZE,
  isUnknownAccount,
  reportState,
  reportsBack,
} from '../lib/reportPage';
import { refusalFocus, sameQuery, viewFieldIssues } from '../lib/fieldRefusal';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import DateField from '../components/ui/DateField.vue';
import FieldError from '../components/ui/FieldError.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import CsvButton from '../components/CsvButton.vue';
import DimensionFilter from '../components/DimensionFilter.vue';
import LineDimensions from '../components/LineDimensions.vue';
import {
  dimensionQuery,
  filterOptions,
  readDimensions,
  type DimensionQuery,
} from '../lib/dimensions';

const PAGE = LEDGER_PAGE_SIZE;
const TYPES = ['', 'SalesInvoice', 'PurchaseInvoice', 'Payment', 'JournalEntry', 'Shipment', 'PurchaseReceipt', 'StockMovement'] as const;
const route = useRoute();
const router = useRouter();
const period = usePeriod();
const q = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '');
/** The page the address asks for; past the end is put back to 1 on load. */
const page = computed(() =>
  /^[1-9]\d{0,8}$/.test(q('page')) ? Number(q('page')) : 1
);
const offset = computed(() => (page.value - 1) * PAGE);

/** #42 P4 step 4: the cost centre or project filter, and the sums by one. */
const dims = computed(() => dimensionQuery(route.query));
const GROUP_BY = ['', 'costCenter', 'project'] as const;
const groupBy = computed(() =>
  (GROUP_BY as readonly string[]).includes(q('groupBy')) ? q('groupBy') : ''
);

const blank = () => ({
  from: period.value.from,
  to: period.value.to,
  account: q('account'),
  party: q('party'),
  referenceType: q('referenceType'),
  referenceName: q('referenceName'),
  dims: { ...dims.value } as DimensionQuery,
  groupBy: groupBy.value,
});
const form = ref(blank());
watch(() => route.query, () => (form.value = blank()));

/** All accounts, groups included (a group takes every account under it). */
const accounts = computed(() => (session.companyView?.accounts ?? []).map((a) => a.name));

/** Enter or Apply: every field at once, from page 1. */
function apply() {
  const f = form.value;
  const query = {
    from: f.from,
    to: f.to,
    account: f.account.trim() || undefined,
    party: f.party.trim() || undefined,
    referenceType: f.referenceType || undefined,
    referenceName: f.referenceName.trim() || undefined,
    costCenter: f.dims.costCenter,
    project: f.dims.project,
    unassigned: f.dims.unassigned,
    groupBy: f.groupBy || undefined,
  };
  // Task vf1: a refusal of what the owner applied takes focus to its field.
  refusedFocus.applied(sameQuery(route.query, query));
  void router.replace({ query });
}
/** Clear: the fiscal year and no filter, applied at once. */
function clear() {
  void router.replace({ query: {} });
  focusFirstFilter('gl-from');
}
const fiscal = computed(() =>
  defaultPeriod(session.companyView, today())
);
/** The filters set in the address (the period when it isn't the year's). */
const active = computed(
  () =>
    (period.value.from !== fiscal.value.from ||
    period.value.to !== fiscal.value.to
      ? 1
      : 0) +
    ['account', 'party', 'referenceType', 'referenceName', 'groupBy'].filter(
      (k) => q(k)
    ).length +
    (dims.value.costCenter || dims.value.project || dims.value.unassigned
      ? 1
      : 0)
);

/** A filter that leaves rows out (not the period, nor Group by). */
const rowFiltered = computed(
  () =>
    ['account', 'party', 'referenceType', 'referenceName'].some((k) => q(k)) ||
    !!(dims.value.costCenter || dims.value.project || dims.value.unassigned)
);

const dimOptions = ref<ReturnType<typeof filterOptions>>({
  costCenters: [],
  projects: [],
});
const hasDims = computed(
  () => dimOptions.value.costCenters.length + dimOptions.value.projects.length > 0
);
onMounted(async () => {
  try {
    dimOptions.value = filterOptions(
      readDimensions(await api.view<Record<string, unknown>>(token(), 'dimensions'))
    );
  } catch {
    /* no filter offered */
  }
});

const params = (format?: string, all = false) => ({
  from: period.value.from,
  to: period.value.to,
  ...dims.value,
  groupBy: groupBy.value || undefined,
  account: q('account') || undefined,
  party: q('party') || undefined,
  referenceType: q('referenceType') || undefined,
  referenceName: q('referenceName') || undefined,
  limit: all ? '5000' : String(PAGE),
  offset: all ? undefined : String(offset.value),
  format,
});
/** A value the view refused, said at its field (nothing read). */
const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus(
  { from: 'gl-from', to: 'gl-to', account: 'gl-account' },
  fieldErrors
);
const gl = useLoad(async () => {
  fieldErrors.value = {};
  const moveFocus = refusedFocus.take();
  try {
    return (await api.view<{ generalLedger: GeneralLedger }>(token(), 'general-ledger', params())).generalLedger;
  } catch (err) {
    // Product/UX ga3 S3-1: an account the books haven't got, at its field.
    if (isUnknownAccount(err)) {
      fieldErrors.value = {
        account: t('gl.accountUnknown', { account: q('account') }),
      };
      void focusAfter(narrow() ? '#gl-refused' : '#gl-account');
      return null;
    }
    const issues = viewFieldIssues(err);
    if (!issues) throw err;
    fieldErrors.value = issues;
    if (narrow()) void focusAfter('#gl-refused');
    else if (moveFocus) refusedFocus.focus();
    return null;
  }
});
const refused = computed(() => Object.keys(fieldErrors.value).length > 0);
/**
 * Task vf1 (issue 153): wide, the refusals with no field of their own in
 * the bar, said under it (the period as Party statement says it; a value
 * only the address sets, such as limit); narrow, gl-refused says them all.
 */
const underBar = computed(() => {
  const { account: _a, from, to, ...rest } = fieldErrors.value;
  void _a;
  const period = from || to;
  return [
    ...(period ? [['period', period]] : []),
    ...Object.entries(rest),
  ] as [string, string][];
});
/**
 * Below 640 px the bar's fields are closed (FilterBar), so a refusal said
 * at its field would be out of sight: there it is said above the list too
 * (gl-refused), and focus goes to it.
 */
const narrow = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(max-width: 639px)').matches;
async function csv() {
  return (await api.view<{ generalLedger: GeneralLedger }>(token(), 'general-ledger', params('csv', true))).generalLedger.csv;
}
/** A group account: its leaves are other accounts than the one asked for. */
const isGroup = (f: GeneralLedger['filters']) =>
  Boolean(f.accounts?.length) && !(f.accounts!.length === 1 && f.accounts![0] === f.account);
/** Area 3 rule: a running balance is an account's (or a group's). */
const withAccount = computed(() => Boolean(q('account')));
/** Product/UX ga3 S4-1: one leaf account: every line is its, no column. */
const leaf = computed(
  () =>
    withAccount.value && !!gl.data.value && !isGroup(gl.data.value.filters)
);
/** Columns before the debit column. */
const lead = computed(() => (leaf.value ? 4 : 5));
const width = computed(() => lead.value + 2 + (withAccount.value ? 1 : 0));
/** Nothing posted: no line, and no balance an account carries into it. */
const empty = computed(() => {
  const g = gl.data.value;
  return (
    !!g && !g.count && !(withAccount.value && nonZero(g.openingBalance))
  );
});
const block = computed(() =>
  reportState({ data: gl.data.value, error: gl.error.value }, empty.value)
);

/** Lead Q1: an old link's `?offset=` opens the page that holds that line. */
function fromOffset(): boolean {
  const raw = q('offset');
  if (!raw && route.query.offset === undefined) return false;
  const n = /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
  const p = Math.floor(n / PAGE) + 1;
  const { offset: _o, page: _p, ...rest } = route.query;
  void [_o, _p];
  void router.replace({ query: p > 1 ? { ...rest, page: String(p) } : rest });
  return true;
}
onMounted(() => {
  if (!fromOffset()) void gl.load();
});
watch(
  () => route.query,
  async (now, before) => {
    if (fromOffset()) return;
    await gl.load();
    const g = gl.data.value;
    // Past the end (fewer lines now): page 1.
    if (g && g.count && !g.lines.length && page.value > 1) {
      const { page: _p, ...rest } = route.query;
      void _p;
      void router.replace({ query: rest });
      return;
    }
    // A new page: focus the lines and bring their top into view.
    if (now.page !== before?.page && g?.lines.length)
      setTimeout(() => toPageTop('#gl-box', '#gl-box'), 0);
  }
);
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="general-ledger">
    <PageHeader :title="t('gl.title')" :back="reportsBack()">
      <!-- Product/UX ga3 ask 4 S4-2: nothing to download while refused. -->
      <template v-if="!refused" #actions>
        <CsvButton
          :fetch-csv="csv"
          :file-name="
            csvFileName(
              'general-ledger',
              period.from,
              period.to,
              q('account'),
              q('party'),
              q('referenceType'),
              q('referenceName')
            )
          "
        />
      </template>
    </PageHeader>
    <!-- Product/UX ga3 Q3: one form; Enter or Apply applies every field. -->
    <form data-test="gl-form" novalidate @submit.prevent="apply">
      <!-- Task gp1 (Product/UX ga2 S4-4): an empty period opens the bar,
           narrow, since another period is the way out. -->
      <FilterBar
        :active="active"
        id-base="gl-filters"
        :expanded="block === 'empty' || refused"
        @clear="clear"
      >
        <div class="space-y-1">
          <Label for="gl-from">{{ t('period.from') }}</Label>
          <DateField
            id="gl-from"
            v-model="form.from"
            size="sm"
            :aria-invalid="fieldErrors.from ? 'true' : undefined"
            data-test="gl-from"
          />
        </div>
        <div class="space-y-1">
          <Label for="gl-to">{{ t('period.to') }}</Label>
          <DateField
            id="gl-to"
            v-model="form.to"
            size="sm"
            :aria-invalid="fieldErrors.to ? 'true' : undefined"
            data-test="gl-to"
          />
        </div>
        <div class="space-y-1" data-field="account">
          <Label for="gl-account">{{ t('doc.col.account') }}</Label>
          <Input
            id="gl-account"
            v-model="form.account"
            size="sm"
            list="gl-accounts"
            autocomplete="off"
            :aria-invalid="!!fieldErrors.account"
            data-test="gl-account"
          />
          <datalist id="gl-accounts">
            <option v-for="a in accounts" :key="a" :value="a" />
          </datalist>
          <FieldError v-if="fieldErrors.account" field="account">{{
            fieldErrors.account
          }}</FieldError>
        </div>
        <div class="space-y-1">
          <Label for="gl-party">{{ t('doc.col.party') }}</Label>
          <Input
            id="gl-party"
            v-model="form.party"
            size="sm"
            autocomplete="off"
            data-test="gl-party"
          />
        </div>
        <div class="space-y-1">
          <Label for="gl-type">{{ t('gl.documentType') }}</Label>
          <Select
            id="gl-type"
            v-model="form.referenceType"
            size="sm"
            data-test="gl-type"
          >
            <option v-for="ty in TYPES" :key="ty" :value="ty">
              {{ ty ? typeName(ty) : t('gl.anyType') }}
            </option>
          </Select>
        </div>
        <div class="space-y-1">
          <Label for="gl-name">{{ t('gl.document') }}</Label>
          <Input
            id="gl-name"
            v-model="form.referenceName"
            size="sm"
            autocomplete="off"
            class="id"
            data-test="gl-name"
          />
        </div>
        <template v-if="hasDims">
          <DimensionFilter
            :query="form.dims"
            :options="dimOptions"
            id-base="gl-dims"
            @change="(d: DimensionQuery) => (form.dims = d)"
          />
          <div class="space-y-1">
            <Label for="gl-group-by">{{ t('report.groupBy') }}</Label>
            <Select
              id="gl-group-by"
              v-model="form.groupBy"
              size="sm"
              data-test="gl-group-by"
            >
              <option v-for="g in GROUP_BY" :key="g" :value="g">
                {{ t(`report.groupBy.${g || 'none'}`) }}
              </option>
            </Select>
          </div>
        </template>
        <Button
          variant="outline"
          size="sm"
          type="submit"
          data-test="gl-apply"
          >{{ t('period.apply') }}</Button
        >
      </FilterBar>
      <!-- Task vf1 (issue 153): wide, a refused period (or a value only
           the address sets) is said under the bar; narrow, gl-refused. -->
      <div v-if="underBar.length" class="hidden sm:block">
        <FieldError v-for="[f, w] in underBar" :key="f" :field="f">{{
          w
        }}</FieldError>
      </div>
    </form>
    <Notice
      v-if="refused"
      id="gl-refused"
      level="stop"
      class="sm:hidden"
      tabindex="-1"
      data-test="gl-refused"
      >{{ Object.values(fieldErrors).join(' ') }}</Notice
    >
    <!-- Product/UX ga3 Q4: how to see the balance, under the bar. -->
    <Notice
      v-if="!withAccount && block === 'ready'"
      level="note"
      data-test="gl-balance-hint"
      >{{ t('gl.balanceHint') }}</Notice
    >

    <StateBlock
      v-if="!refused"
      :state="block"
      :rows="8"
      :error="errorWords(gl.error.value)"
      retry-focus="block"
      @retry="gl.load"
    >
      <template #empty>
        <!-- Sweep 12-19 (ga3 FU 8): with a row filter set, nothing
             matching it is not "nothing posted". -->
        <span data-test="report-empty">{{
          t(rowFiltered ? 'gl.emptyFiltered' : 'report.emptyPeriod', {
            from: day(period.from),
            to: day(period.to),
          })
        }}</span>
      </template>
      <template #empty-description>{{
        t(rowFiltered ? 'gl.emptyFilteredHelp' : 'report.emptyPeriodHelp')
      }}</template>
      <template v-if="active" #empty-action>
        <Button variant="outline" data-test="gl-empty-clear" @click="clear">{{
          t('gl.clear')
        }}</Button>
      </template>
      <div v-if="gl.data.value" class="space-y-4">
        <dl
          class="grid gap-x-6 gap-y-1 sm:grid-cols-2 tnum"
          data-test="gl-summary"
        >
          <template v-if="withAccount">
            <div class="flex gap-2" data-test="gl-opening">
              <dt class="text-text-muted">{{ t('gl.opening') }}:</dt>
              <dd>{{ drcr(gl.data.value.openingBalance) }}</dd>
            </div>
            <div class="flex gap-2" data-test="gl-closing">
              <dt class="text-text-muted">{{ t('gl.closing') }}:</dt>
              <dd>{{ drcr(gl.data.value.closingBalance) }}</dd>
            </div>
          </template>
          <div class="flex gap-2 sm:col-span-2" data-test="gl-totals">
            <dt class="text-text-muted">{{ t('gl.totals') }}:</dt>
            <dd>
              {{
                t('gl.debitCredit', {
                  debit: amt(gl.data.value.totals.debit),
                  credit: amt(gl.data.value.totals.credit),
                })
              }}
            </dd>
          </div>
        </dl>
        <!-- #42: the period's matching rows per cost centre or project. -->
        <Card
          v-if="gl.data.value.byDimension"
          as="div"
          class="overflow-x-auto"
          data-test="gl-by-dimension"
        >
          <table class="tbl tbl-cards" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">
                  {{ t(`report.groupBy.${groupBy}`) }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('batch.col.debit') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('batch.col.credit') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('ledger.col.balance') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="d in gl.data.value.byDimension"
                :key="d.key ?? ''"
                role="row"
                :data-key="d.key ?? ''"
                data-test="gl-dim-row"
              >
                <td role="cell" class="break-words">
                  {{ d.key === null ? t('pl.unassigned') : d.key }}
                </td>
                <td class="num" role="cell" :data-label="t('batch.col.debit')">
                  {{ amt(d.debit) }}
                </td>
                <td class="num" role="cell" :data-label="t('batch.col.credit')">
                  {{ amt(d.credit) }}
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('ledger.col.balance')"
                >
                  {{ drcr(d.balance) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Notice
          v-if="isGroup(gl.data.value.filters)"
          level="note"
          data-test="gl-leaves"
        >
          {{
            t('ledger.group', {
              accounts: (gl.data.value.filters.accounts ?? []).join(', '),
            })
          }}
        </Notice>
        <div class="space-y-2 box-hug-content">
          <Card id="gl-box" as="div" class="overflow-x-auto">
            <table
              class="tbl tbl-cards tbl-cards-wide tbl-cards-content"
              role="table"
              data-test="gl-table"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('ledger.col.date') }}</th>
                  <th role="columnheader">{{ t('ledger.col.document') }}</th>
                  <th v-if="!leaf" role="columnheader">
                    {{ t('doc.col.account') }}
                  </th>
                  <th role="columnheader">{{ t('ledger.col.party') }}</th>
                  <th role="columnheader">{{ t('ledger.col.remark') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('batch.col.debit') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('batch.col.credit') }}
                  </th>
                  <th v-if="withAccount" class="num" role="columnheader">
                    {{ t('ledger.col.balance') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-if="withAccount"
                  class="bg-surface-subtle font-semibold"
                  role="row"
                  data-test="gl-brought-forward"
                >
                  <td :colspan="lead + 2" role="cell">
                    {{ t('gl.broughtForward') }}
                  </td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="t('ledger.col.balance')"
                  >
                    {{ drcr(gl.data.value.broughtForward) }}
                  </td>
                </tr>
                <tr v-if="!gl.data.value.lines.length" role="row">
                  <td :colspan="width" class="text-text-muted" role="cell">
                    {{ t('ledger.empty') }}
                  </td>
                </tr>
                <tr
                  v-for="(l, i) in gl.data.value.lines"
                  :key="i"
                  role="row"
                  data-test="gl-line"
                >
                  <td class="whitespace-nowrap" role="cell">
                    {{ day(l.date) }}
                  </td>
                  <!-- Product/UX U1 review S2 3: wraps between the type and its
                       number, so the ledger fits 720 px of content. -->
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
                      >{{ typeName(l.referenceType) }}
                      <span class="id">{{ l.referenceName }}</span></router-link
                    >
                  </td>
                  <td
                    v-if="!leaf"
                    class="break-words"
                    role="cell"
                    :data-label="t('doc.col.account')"
                  >
                    {{ l.account }}
                    <LineDimensions :row="l" />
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
                    <LineDimensions v-if="leaf" :row="l" />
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
                    v-if="withAccount"
                    class="num"
                    role="cell"
                    :data-label="t('ledger.col.balance')"
                  >
                    {{ drcr(l.balance) }}
                  </td>
                </tr>
                <!-- Product/UX ga3 ask 4 S4-1: the last page ends with the
                     closing balance and its date, as the Ledger does. -->
                <tr
                  v-if="withAccount && gl.data.value.nextOffset == null"
                  class="bg-surface-subtle font-semibold"
                  role="row"
                  data-test="gl-closing-row"
                >
                  <td class="whitespace-nowrap" role="cell">
                    {{ day(gl.data.value.toDate) }}
                  </td>
                  <td :colspan="lead + 1" role="cell">
                    {{ t('ledger.closing') }}
                  </td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="t('ledger.col.balance')"
                  >
                    {{ drcr(gl.data.value.closingBalance) }}
                  </td>
                </tr>
                <tr
                  v-else-if="withAccount"
                  class="bg-surface-subtle font-semibold"
                  role="row"
                  data-test="gl-carried-forward"
                >
                  <td :colspan="lead + 2" role="cell">
                    {{ t('gl.carriedForward') }}
                  </td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="t('ledger.col.balance')"
                  >
                    {{ drcr(gl.data.value.carriedForward) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
          <Pager :total="gl.data.value.count" :page="page" :page-size="PAGE">
            <template #count>{{
              tn('gl.count', gl.data.value.count)
            }}</template>
          </Pager>
        </div>
      </div>
    </StateBlock>
  </main>
</template>
