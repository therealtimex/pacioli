<script setup lang="ts">
/**
 * r30 (#45): a customer's or supplier's statement (GET
 * /api/view/party-statement): the opening balance, each document with a
 * running balance (linked), the closing balance, and the ageing as at the
 * period's last day. The party, the period (this month by default) and, for
 * a party in both roles only, the side are in the address. "Download CSV"
 * is the view's own CSV. The printed statement is tools-dev's PDF (GET
 * /api/view/party-statement.pdf, r35): fetched with the token, shown in
 * the sandboxed pdf.js viewer, saved as a file, or printed (PdfPrint); the
 * page draws no statement of its own. Its language is the server's default
 * (the company's). The page checks the statement's own sums and says
 * plainly if the ageing doesn't add up (it always should).
 *
 * Task ga2 (G3 area 2, issue 144): the Report template, a ledger of one
 * party.
 * - PageHeader: the title from the address (so it shows while loading),
 *   back to where it was opened from (else Lists), and the PDF and CSV
 *   buttons once a statement is shown.
 * - The party is the statement's subject, not a filter: its field and Show
 *   stay the page's own row, at every width (Product/UX ga2 S2-1). The
 *   period alone is in a FilterBar (it applies on change; Clear goes back
 *   to this month and keeps the party).
 * - "It doesn't add up" is the page's one stop under the header.
 * - StateBlock: no party asks for one; a period with nothing in it says so;
 *   loading; a failure in words with Try again.
 * - 50 lines a page (lead's OK on Q1; lib/statement statementPage): a page
 *   after the first opens with Brought forward, one before the last ends
 *   with Carried forward, each the view's own running balance; the page in
 *   the address, Pager right under the statement, before the ageing
 *   (Product/UX ga2 S3-1). The PDF and the CSV stay the whole statement.
 */
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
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
import {
  STATEMENT_PAGE_SIZE,
  statementIsEmpty,
  statementPage,
} from '../lib/statement';
import { useBackLink } from '../lib/backLink';
import { focusFirstFilter, useListPage, withoutPage } from '../lib/listPage';
import { errorWords, isUnknownParty } from '../lib/pageState';
import { focusAfter } from '../lib/focusHeading';
import type { ContactsView } from '../lib/reports';
import { csvFileName } from '../lib/statements';
import { viewFieldIssues } from '../lib/fieldRefusal';
import { documentTypeName } from '../lib/docTypes';
import { t, tn } from '../lib/session';
import { amt, day, isIsoDate, today } from '../lib/format';
import { ApiError, isTokenRefusal } from '../lib/api';
import { downloadBytes } from '../lib/download';
import { isPdf } from '../lib/print';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import NotesInDoubtNotice from '../components/NotesInDoubtNotice.vue';
import OpenAmountsInDoubtNotice from '../components/OpenAmountsInDoubtNotice.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';
import { paymentText } from '../lib/paymentMoney';
import CsvButton from '../components/CsvButton.vue';
import PdfFrame from '../components/PdfFrame.vue';
import PdfPrint from '../components/PdfPrint.vue';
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
      ...withoutPage(route.query),
      party: partyInput.value.trim() || undefined,
      side: undefined,
    },
  });
  // Task w1215 (sw2 FU 5, Product/UX sw2 S4-2): Show with a refused period
  // takes focus to the refused field, whose refusal is read with it
  // (aria-describedby), as Apply does on the other report pages.
  const field = refusedPeriodField();
  if (field) focusFirstFilter(field);
}

/** The period field a refusal is about, or null. */
function refusedPeriodField(): string | null {
  const { from, to } = period.value;
  if (!isIsoDate(from)) return 'period-from';
  if (!isIsoDate(to) || to < from) return 'period-to';
  if (fieldErrors.value.from) return 'period-from';
  if (fieldErrors.value.to) return 'period-to';
  return null;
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
  void router.replace({ query: { ...withoutPage(route.query), side: v } });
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
    // A name that isn't a party is said at its field, not as a failure.
    if (isUnknownParty(err)) {
      fieldErrors.value = {
        party: t('statement.partyUnknown', { party: party.value }),
      };
      void focusAfter('#statement-party');
      return null;
    }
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
// Another party, period or side reads again; another page doesn't.
watch(
  () =>
    JSON.stringify([party.value, period.value.from, period.value.to, q('side')]),
  (now, before) => {
    const [p, , , s] = JSON.parse(now) as string[];
    const [pBefore, , , sBefore] = JSON.parse(before) as string[];
    // Another party or side starts at page 1. Another period doesn't drop
    // `page` here (task gp3, gp2 follow-up 1): PeriodPicker already did when
    // the owner picked it, and Back brings back the old period with its
    // own page.
    if (route.query.page && (p !== pBefore || s !== sBefore))
      void router.replace({ query: withoutPage(route.query) });
    void loadAll();
  }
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
// ------------------------------------------------------------ the PDF
/** tools-dev's PDF of the statement shown, fetched once for view/save/print. */
const pdf = shallowRef<{ bytes: Uint8Array; fileName: string | null } | null>(
  null
);
const pdfBusy = ref(false);
const pdfError = ref('');
const showPdf = ref(false);
const printBytes = shallowRef<Uint8Array | null>(null);
// Read again (issue 284), the statement may have changed: so may its PDF. And
// it is of another party, side or period from the moment that one is asked for.
let pdfOf = 0;
const asked = () => JSON.stringify(query());
watch([() => st.data.value, asked], () => {
  pdfOf++;
  pdf.value = null;
  showPdf.value = false;
  pdfBusy.value = false;
}, { flush: 'sync' });
/** Nothing, once another statement is shown or asked for meanwhile. */
async function getPdf() {
  if (pdf.value) return pdf.value;
  const mine = pdfOf;
  const out = await api.statementPdf(token(), query());
  if (mine !== pdfOf) return null;
  if (!isPdf(out.bytes)) throw new Error(t('print.bad'));
  pdf.value = out;
  return out;
}
function pdfFailed(err: unknown) {
  pdfError.value =
    err instanceof ApiError && isTokenRefusal(err)
      ? handleError(err)
      : t('statement.pdf.failed', {
          message:
            err instanceof ApiError
              ? `${err.code}: ${err.message}`
              : err instanceof Error
              ? err.message
              : String(err),
        });
  pdfBusy.value = false;
}
/** The frame could not draw the PDF. */
const frameFailed = (message: string) => pdfFailed(new Error(message));
async function pdfAction(kind: 'view' | 'save' | 'print') {
  if (kind === 'view' && showPdf.value) {
    showPdf.value = false;
    return;
  }
  pdfBusy.value = true;
  pdfError.value = '';
  const mine = pdfOf;
  try {
    const p = await getPdf();
    if (!p) return;
    if (kind === 'view') showPdf.value = true;
    else if (kind === 'save')
      downloadBytes(p.bytes, p.fileName ?? 'statement.pdf', 'application/pdf');
    // A copy each time: PdfPrint prints when it is given new bytes.
    else printBytes.value = p.bytes.slice();
    if (kind !== 'print') pdfBusy.value = false;
  } catch (err) {
    if (mine === pdfOf) pdfFailed(err);
  }
}

// ------------------------------------------------------- the template's parts
const { back } = useBackLink(() => ({
  to: { name: 'lists' },
  label: t('nav.lists'),
}));
const title = computed(() =>
  party.value ? t('statement.titleOf', { party: party.value }) : t('statement.title')
);
/** FilterBar: the period, if it isn't this month; Clear goes back to it. */
const defaultPeriod = computed(() => thisMonth(today()));
const periodActive = computed(() =>
  period.value.from !== defaultPeriod.value.from ||
  period.value.to !== defaultPeriod.value.to
    ? 1
    : 0
);
function clearPeriod() {
  const { from: _f, to: _t, ...rest } = withoutPage(route.query);
  void [_f, _t];
  void router.replace({ query: rest });
  focusFirstFilter('period-from');
}
/** 50 lines a page; a new page moves focus to the statement. */
const { page, total: lineCount } = useListPage(
  () => st.data.value?.lines ?? [],
  '#statement-box',
  STATEMENT_PAGE_SIZE,
  // The caption above the box, so its name and Brought forward show together.
  '#statement-caption'
);
const shown = computed(() =>
  st.data.value ? statementPage(st.data.value, page.value) : null
);
/** A value the view refused is said at its field, with nothing read. */
const refused = computed(() => Object.keys(fieldErrors.value).length > 0);
/**
 * vf1 follow-up 6: a period PeriodPicker already refuses, from the same
 * address (a To before From, at To; a date not on the calendar, at its
 * field), is said there once; the view's refusal of it adds nothing.
 */
const pickerSaysIt = computed(
  () =>
    !isIsoDate(period.value.from) ||
    !isIsoDate(period.value.to) ||
    period.value.to < period.value.from
);
const block = computed(() => {
  if (!party.value) return 'empty';
  if (role.error.value || st.error.value) return 'error';
  if (!st.data.value) return 'loading';
  return statementIsEmpty(st.data.value) ? 'empty' : 'ready';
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
  <main class="p-3 sm:p-6 space-y-4" data-test="party-statement">
    <PageHeader :title="title" :intro="t('statement.intro')" :back="back">
      <!-- Not once another party or period is asked for: it reads the role
           first, with the last statement still on the page. -->
      <template v-if="st.data.value && !role.loading.value" #actions>
        <Button
          variant="outline"
          size="sm"
          :aria-expanded="showPdf"
          :disabled="pdfBusy"
          data-test="statement-pdf-view"
          @click="pdfAction('view')"
          >{{
            t(showPdf ? 'statement.pdf.hide' : 'statement.pdf.view')
          }}</Button
        >
        <Button
          variant="outline"
          size="sm"
          :loading="pdfBusy"
          data-test="statement-pdf-print"
          @click="pdfAction('print')"
          >{{ t('statement.pdf.print') }}</Button
        >
        <Button
          variant="ghost"
          size="sm"
          :disabled="pdfBusy"
          data-test="statement-pdf-save"
          @click="pdfAction('save')"
          >{{ t('statement.pdf.save') }}</Button
        >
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
      </template>
    </PageHeader>

    <!-- The page's one stop: the statement's own sums don't agree. -->
    <Notice
      v-if="problems.length"
      level="stop"
      :title="t('statement.problem.title')"
      data-test="statement-problems"
    >
      <ul class="list-disc pl-5">
        <li v-for="p in problems" :key="p">{{ t(p) }}</li>
      </ul>
    </Notice>
    <NotesInDoubtNotice :doubt="st.data.value?.notesInDoubt" />
    <OpenAmountsInDoubtNotice :doubt="st.data.value?.openAmountsInDoubt" />
    <template v-if="st.data.value">
      <Alert v-if="pdfError" tone="error" data-test="statement-pdf-error">{{
        pdfError
      }}</Alert>
      <PdfFrame
        v-if="showPdf && pdf"
        :key="pdf.fileName ?? ''"
        :bytes="pdf.bytes"
        :title="t('statement.pdf.frameTitle', { party: st.data.value.party })"
      />
      <PdfPrint
        :bytes="printBytes"
        :title="t('statement.pdf.frameTitle', { party: st.data.value.party })"
        @printed="pdfBusy = false"
        @error="frameFailed"
      />
    </template>

    <!-- Product/UX ga2 S2-1: the party is the subject, always in view. -->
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
    <template v-if="party">
      <!-- Task gp1 (Product/UX ga2 S4-4): an empty period opens the bar,
           narrow, since another period is the way out; task vf1 (sw1
           S4-1): so does a refused period. -->
      <FilterBar
        :active="periodActive"
        id-base="statement-filters"
        :expanded="block === 'empty' || refused"
        @clear="clearPeriod"
      >
        <PeriodPicker :from="period.from" :to="period.to" />
      </FilterBar>
      <FieldError
        v-if="(fieldErrors.from || fieldErrors.to) && !pickerSaysIt"
        field="period"
        >{{ fieldErrors.from || fieldErrors.to }}</FieldError
      >
    </template>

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

    <StateBlock
      v-if="!refused"
      :state="block"
      :rows="6"
      :error="errorWords(role.error.value || st.error.value)"
      @retry="loadAll"
    >
      <template #empty>
        <span v-if="!party" data-test="statement-ask">{{
          t('statement.ask')
        }}</span>
        <span v-else-if="st.data.value" data-test="statement-empty">{{
          t('statement.emptyPeriod', {
            party: st.data.value.party,
            from: day(st.data.value.fromDate),
            to: day(st.data.value.toDate),
          })
        }}</span>
      </template>
      <template v-if="party" #empty-description>{{
        t('statement.emptyPeriodHelp')
      }}</template>
      <div
        v-if="st.data.value && shown"
        id="statement-panel"
        :role="both ? 'tabpanel' : undefined"
        :aria-labelledby="both ? `statement-side-${side}` : undefined"
        class="space-y-4"
      >
        <!-- Product/UX ga2 ask 2 S4-1: the caption, box and Pager hug the
             table together, so Next sits under the table's right edge. -->
        <div class="space-y-2 box-hug-content">
          <!-- Product/UX ga2 Q3: the caption names the box; at 560 and 390 it
             is where the period shows while the FilterBar is closed. -->
          <p
            id="statement-caption"
            class="text-sm text-text-muted"
            data-test="statement-period"
          >
            {{
              t(`statement.sideLine.${st.data.value.side}`, {
                from: day(st.data.value.fromDate),
                to: day(st.data.value.toDate),
              })
            }}
          </p>
          <Card
            id="statement-box"
            as="div"
            tabindex="0"
            role="region"
            aria-labelledby="statement-caption"
            class="overflow-x-auto"
          >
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
                  v-if="shown.opening !== null"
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
                    {{ amt(shown.opening, cur) }}
                  </td>
                </tr>
                <tr
                  v-if="shown.broughtForward !== null"
                  role="row"
                  class="text-text-muted"
                  data-test="statement-brought"
                >
                  <td role="cell" class="cell-none"></td>
                  <td role="cell">{{ t('gl.broughtForward') }}</td>
                  <td role="cell" class="cell-none"></td>
                  <td role="cell" class="cell-none"></td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('statement.col.balance')"
                  >
                    {{ amt(shown.broughtForward, cur) }}
                  </td>
                </tr>
                <tr
                  v-for="(l, i) in shown.lines"
                  :key="shown.start + i"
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
                    <span
                      v-if="l.against"
                      class="block text-xs text-text-muted"
                      >{{
                        t('statement.against', { document: l.against })
                      }}</span
                    >
                  </td>
                  <td role="cell" :data-label="t('statement.col.kind')">
                    {{ kindWords(l) }}
                    <span
                      v-if="l.foreign"
                      class="block text-xs text-text-muted tnum"
                      data-test="statement-foreign"
                      >{{ amt(l.foreign.amount, l.foreign.currency) }}</span
                    >
                    <span
                      v-if="l.payment"
                      class="block text-xs text-text-muted tnum"
                      data-test="statement-payment"
                      >{{ paymentText(t, l.payment, (a) => amt(a, cur)) }}</span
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
                  v-if="shown.carriedForward !== null"
                  role="row"
                  class="font-semibold bg-surface-subtle"
                  data-test="statement-carried"
                >
                  <td role="cell" class="cell-none"></td>
                  <td role="cell">{{ t('gl.carriedForward') }}</td>
                  <td role="cell" class="cell-none"></td>
                  <td role="cell" class="cell-none"></td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('statement.col.balance')"
                  >
                    {{ amt(shown.carriedForward, cur) }}
                  </td>
                </tr>
                <tr
                  v-if="shown.closing !== null"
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
                    {{ amt(shown.closing, cur) }}
                  </td>
                </tr>
              </tbody>
            </table>
            <p
              v-if="!lineCount"
              class="p-3 text-sm text-text-muted"
              data-test="statement-none"
            >
              {{ t('statement.none') }}
            </p>
          </Card>
          <!-- Product/UX ga2 S3-1: the Pager under the lines it pages. -->
          <Pager
            :total="lineCount"
            :page="page"
            :page-size="STATEMENT_PAGE_SIZE"
          />
        </div>

        <section class="space-y-2" data-test="statement-ageing">
          <h2 id="statement-ageing-title" class="text-lg font-semibold">
            {{
              t('statement.ageing', { date: day(st.data.value.ageing.asOf) })
            }}
          </h2>
          <Card
            as="div"
            tabindex="0"
            role="region"
            aria-labelledby="statement-ageing-title"
            class="overflow-x-auto box-hug-content"
          >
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
          <Notice v-if="st.data.value.ageing.items.length" level="note">{{
            t('statement.ageingHelp')
          }}</Notice>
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
              <span class="text-text-muted" data-test="statement-aged-days">{{
                it.bucket === 'onAccount'
                  ? t('statement.bucket.onAccount')
                  : it.bucket === 'notDue'
                  ? t('statement.notDueYet')
                  : tn('statement.daysOverdue', it.daysOverdue)
              }}</span>
              <!-- r50 (#45 tools, master 3a2058c6): the invoice's due date,
                 which the ageing counts from (its date when it has none). -->
              <span
                v-if="it.bucket !== 'onAccount'"
                class="text-text-muted tnum"
                data-test="statement-aged-due"
                >{{ t('statement.dueOn', { date: day(it.dueDate) }) }}</span
              >
              <span class="tnum">{{ amt(it.outstanding, cur) }}</span>
            </li>
          </ul>
        </section>
      </div>
    </StateBlock>
  </main>
</template>
