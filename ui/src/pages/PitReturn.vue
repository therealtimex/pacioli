<script setup lang="ts">
/**
 * issue 109 part 2 (ui r143): Vietnam's PIT return 05/KK-TNCN for a quarter
 * (from 2026-Q3), a read-only preview from `POST /api/view/pit-return`
 * (agent-tools get_pit_return, agent r183: POST, the runs in the body).
 *
 * The books keep payroll per account, never per person, so the people
 * come from the quarter's payroll runs, given here: pasted from a sheet,
 * one employee per line by an anonymous code. The page says so plainly.
 * The runs stay in this page (never stored, never in the address); only
 * the columns the return needs are sent, and the read log keeps the read's
 * kind, never the runs. Nothing is read until "Show the return": the
 * preview sentence is always on top. Print and CSV as the VAT return.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): the Report template, as the VAT
 * return's page: PageHeader (CSV and Print once there's a return), the
 * quarter and region as the page's own bar, the preview an attention right
 * under it (lead's OK, Q2), the runs form its own row under that (Show
 * reads), what's wrong with the runs an error at the field, and the
 * return, once asked for, in StateBlock.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { t, session, isOwnerSignIn } from '../lib/session';
import { today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { downloadText } from '../lib/download';
import {
  lastQuarter,
  parseRuns,
  pitQuarterOf,
  pitQuarters,
  pitReturnCsv,
  pitReturnFileName,
  pitReturnRefusalKey,
  REGIONS,
  RUN_COLUMNS,
  runsTemplate,
  type PitReturn,
  type Region,
  type RunProblem,
} from '../lib/pitReturn';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Button from '../components/ui/Button.vue';
import HelpText from '../components/ui/HelpText.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Textarea from '../components/ui/Textarea.vue';
import CsvButton from '../components/CsvButton.vue';
import MissingVndRates from '../components/MissingVndRates.vue';
import PitReturnSheet from '../components/PitReturnSheet.vue';

const route = useRoute();
const router = useRouter();

/** The address's quarter, else the one just ended (2026-Q3 at the earliest). */
const quarter = computed(
  () => pitQuarterOf(route.query.period) ?? lastQuarter(today())
);
const quarters = computed(() => {
  const all = pitQuarters(today());
  return all.includes(quarter.value) ? all : [quarter.value, ...all];
});
const region = computed<Region | ''>(() =>
  (REGIONS as readonly string[]).includes(String(route.query.region))
    ? (route.query.region as Region)
    : ''
);
function setQuery(k: 'period' | 'region', v: string) {
  void router.replace({ query: { ...route.query, [k]: v } });
}

/** The pasted runs: this page's only (never stored or in the address). */
const runs = ref('');
const foreignBooks = computed(() => (session.companyView?.currency ?? session.company?.currency ?? 'VND') !== 'VND');
const runColumns = computed(() => foreignBooks.value ? [...RUN_COLUMNS, 'journalEntry'] : RUN_COLUMNS);
const problems = ref<RunProblem[]>([]);

type Answer = { ret: PitReturn } | { refused: string; documents: { referenceType?: string; referenceName: string }[]; count: number; params: Record<string, string> };
const view = useLoad<Answer>(async (): Promise<Answer> => {
  const parsed = parseRuns(runs.value, quarter.value, region.value);
  try {
    const out = await api.viewPost<{ pitReturn: PitReturn }>(
      token(),
      'pit-return',
      { period: quarter.value, runs: parsed.runs }
    );
    return { ret: out.pitReturn };
  } catch (err) {
    const refused = pitReturnRefusalKey(err);
    if (refused === 'pitReturn.refused.entryRequired') {
      const indexes = (err as { details?: { runs?: { index: number }[] } }).details?.runs?.map(r => r.index) ?? [];
      const specific = parseRuns(runs.value, quarter.value, region.value, indexes).problems;
      if (specific.length) {
        problems.value = specific;
        await nextTick();
        document.getElementById('pit-return-problems')?.focus();
        return { refused: '', documents: [], count: 0, params: {} };
      }
    }
    if (refused) {
      const details = (err as { details?: { documents?: { referenceType?: string; referenceName: string }[]; count?: number; document?: string; period?: string } }).details;
      return { refused, documents: details?.documents ?? [], count: details?.count ?? 0, params: { document: details?.document ?? '', period: details?.period ?? '' } };
    }
    throw err;
  }
});
const ret = computed(() =>
  view.data.value && 'ret' in view.data.value ? view.data.value.ret : null
);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);

/** The return's block: only once Show has asked for it. */
const asked = computed(
  () => view.loading.value || !!view.data.value || !!view.error.value
);
const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);

/** Read the runs; say what isn't right at the field, else ask the view. */
async function show() {
  problems.value = parseRuns(runs.value, quarter.value, region.value).problems;
  if (problems.value.length) {
    view.data.value = null;
    await nextTick();
    document.getElementById('pit-return-problems')?.focus();
    return;
  }
  await view.load();
}
/** A column in a problem by its heading in the reader's words (S3-1). */
const heading = (c: string) => {
  const key = `pitReturn.runCol.${c}`;
  return t(key) === key ? c : t(key);
};
const problemText = (p: RunProblem) => {
  const params = { ...p.params };
  if (params.columns)
    params.columns = params.columns.split(', ').map(heading).join(', ');
  if (params.column) params.column = heading(params.column);
  return p.line
    ? t('pitReturn.problem.line', {
        line: p.line,
        problem: t(p.key, params),
      })
    : t(p.key, params);
};

/** Another quarter or region: the last answer was for the old one. */
watch([quarter, region], () => {
  view.data.value = null;
  problems.value = [];
});

const template = () =>
  downloadText(
    runsTemplate(quarter.value, foreignBooks.value),
    `payroll-runs-${quarter.value}.csv`
  );
function csv() {
  return Promise.resolve(ret.value ? pitReturnCsv(ret.value) : undefined);
}
/** The browser's print, of the return only (PitReturnSheet's print sheet). */
const PRINTING = 'pit-return-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);
</script>

<template>
  <main class="pit-return p-3 sm:p-6 space-y-4" data-test="pit-return">
    <PageHeader :title="t('pitReturn.title')" :back="reportsBack()">
      <template v-if="ret" #actions>
        <CsvButton :fetch-csv="csv" :file-name="pitReturnFileName(ret)" />
        <Button
          variant="outline"
          size="sm"
          data-test="pit-return-print"
          @click="print"
          >{{ t('vatReturn.print') }}</Button
        >
      </template>
    </PageHeader>

    <div
      class="flex flex-wrap items-start gap-x-4 gap-y-3"
      data-test="pit-return-period"
    >
      <div class="space-y-1">
        <Label for="pit-return-quarter">{{ t('vatReturn.quarter') }}</Label>
        <Select
          id="pit-return-quarter"
          :model-value="quarter"
          data-test="pit-return-quarter"
          @update:model-value="(v) => setQuery('period', String(v))"
        >
          <option v-for="q in quarters" :key="q" :value="q">{{ q }}</option>
        </Select>
      </div>
      <div class="space-y-1">
        <Label for="pit-return-region">{{ t('pitReturn.region') }}</Label>
        <Select
          id="pit-return-region"
          :model-value="region"
          aria-describedby="pit-return-region-help"
          data-test="pit-return-region"
          @update:model-value="(v) => setQuery('region', String(v))"
        >
          <option value="" disabled>{{ t('pitReturn.regionChoose') }}</option>
          <option v-for="r in REGIONS" :key="r" :value="r">
            {{ t('pitReturn.regionN', { region: r }) }}
          </option>
        </Select>
      </div>
    </div>
    <HelpText id="pit-return-region-help">{{
      t('pitReturn.regionHelp')
    }}</HelpText>
    <Notice level="attention" data-test="pit-return-preview">{{
      t('vatReturn.preview')
    }}</Notice>
    <Notice level="note" data-test="pit-return-runs-from">{{
      t('pitReturn.runsFrom')
    }}</Notice>
    <Notice
      v-if="foreignBooks"
      level="note"
      data-test="pit-return-foreign-input"
      >{{
        t('pitReturn.foreignInput', {
          currency:
            session.companyView?.currency ?? session.company?.currency ?? '',
        })
      }}</Notice
    >
    <div class="space-y-1" data-field="runs">
      <Label for="pit-return-runs">{{ t('pitReturn.runs') }}</Label>
      <Textarea
        id="pit-return-runs"
        v-model="runs"
        rows="8"
        class="font-mono text-sm"
        spellcheck="false"
        autocomplete="off"
        aria-describedby="pit-return-runs-help"
        :aria-invalid="problems.length > 0"
        data-test="pit-return-runs"
        @input="problems = []"
      />
      <HelpText id="pit-return-runs-help">{{
        t('pitReturn.runsHelp')
      }}</HelpText>
      <div class="text-xs text-text-muted" data-test="pit-return-columns">
        <p class="font-semibold">{{ t('pitReturn.runColumnsTitle') }}</p>
        <ul class="mt-1 space-y-1">
          <li
            v-for="(c, i) in runColumns"
            :key="c"
            data-test="pit-return-column"
          >
            <span class="font-semibold text-text">{{
              t(`pitReturn.runCol.${c}`)
            }}</span>
            ({{ c
            }}<template v-if="i < 4"
              >, {{ t('pitReturn.runColNeeded') }}</template
            >): {{ t(`pitReturn.runColWhat.${c}`) }}
          </li>
        </ul>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <Button
        data-test="pit-return-show"
        :disabled="view.loading.value"
        @click="show"
        >{{ t('pitReturn.show') }}</Button
      >
      <Button
        variant="outline"
        size="sm"
        data-test="pit-return-template"
        @click="template"
        >{{ t('pitReturn.template') }}</Button
      >
    </div>

    <Alert
      v-if="problems.length"
      id="pit-return-problems"
      tone="error"
      tabindex="-1"
      data-test="pit-return-problems"
    >
      <p>{{ t('pitReturn.problemsTitle') }}</p>
      <ul class="mt-1 list-disc pl-5">
        <li v-for="(p, i) in problems" :key="i">{{ problemText(p) }}</li>
      </ul>
    </Alert>
    <StateBlock
      v-if="asked"
      :state="block"
      :rows="8"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <div
        v-if="
          view.data.value &&
          'refused' in view.data.value &&
          refused === 'vatReturn.refused.missingRates'
        "
        data-test="pit-return-missing-rates"
      >
        <MissingVndRates
          :documents="view.data.value.documents"
          :count="view.data.value.count"
          :owner="isOwnerSignIn()"
          kind="pit-return"
          :period="quarter"
        />
      </div>
      <Notice v-else-if="refused" level="note" data-test="pit-return-refused">{{
        t(refused, {
          ...(view.data.value && 'refused' in view.data.value
            ? view.data.value.params
            : {}),
          currency:
            session.companyView?.currency ?? session.company?.currency ?? '',
        })
      }}</Notice>
      <PitReturnSheet v-if="ret" :ret="ret" />
    </StateBlock>
  </main>
</template>
