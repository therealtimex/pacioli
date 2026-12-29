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
 *
 * Task vn11 (Product/UX 14): the year's return, 05/QTT-TNCN, on the same
 * page (`POST /api/view/pit-finalisation`), each year in the list above its
 * own quarters. A year's payroll pasted once serves its quarters too. What
 * was filed for each quarter is typed under the return, kept here by its
 * quarter, and never sent.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { t, session, isOwnerSignIn } from '../lib/session';
import { today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { downloadText } from '../lib/download';
import {
  duePeriod,
  isPitYear,
  parseRuns,
  pitPeriodOf,
  pitPeriods,
  pitReturnCsv,
  pitReturnFileName,
  pitReturnRefusalKey,
  REGIONS,
  RUN_COLUMNS,
  runsTemplate,
  type Payday,
  type PitReturn,
  type Region,
  type RunProblem,
} from '../lib/pitReturn';
import {
  monthsMissing,
  pitYearCsv,
  pitYearFileName,
  type PitYear,
} from '../lib/pitYear';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Button from '../components/ui/Button.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Textarea from '../components/ui/Textarea.vue';
import CsvButton from '../components/CsvButton.vue';
import MissingVndRates from '../components/MissingVndRates.vue';
import PitReturnSheet from '../components/PitReturnSheet.vue';
import PitYearPaper from '../components/PitYearPaper.vue';
import PitYearSheet from '../components/PitYearSheet.vue';

const route = useRoute();
const router = useRouter();

/** The address's quarter or year, else the return that is due next. */
const period = computed(
  () => pitPeriodOf(route.query.period) ?? duePeriod(today())
);
const isYear = computed(() => isPitYear(period.value));
const periods = computed(() => {
  const all = pitPeriods(today());
  return all.includes(period.value) ? all : [period.value, ...all];
});
const periodOption = (p: string) =>
  `${p} (${isPitYear(p) ? '05/QTT' : '05/KK'})`;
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
/**
 * Issue 446: the tax belongs to the quarter of the day of payment. A line can
 * have its own; this is the one answer for the others, and nothing is assumed.
 */
const paidWhen = ref<'' | Payday['of']>('');
const paidDay = ref('');
const payday = computed<Payday | null>(() => {
  const day = Number(paidDay.value);
  return paidWhen.value && Number.isInteger(day) && day >= 1 && day <= 31
    ? { day, of: paidWhen.value }
    : null;
});
const parse = (missingRunIndexes: number[] = []) =>
  parseRuns(
    runs.value,
    period.value,
    region.value,
    missingRunIndexes,
    payday.value
  );

type Months = { used: string[]; left: string[] };
type Answer = ({ ret: PitReturn } & Months) | ({ year: PitYear } & Months) | { refused: string; documents: { referenceType?: string; referenceName: string }[]; count: number; params: Record<string, string> };
const view = useLoad<Answer>(async (): Promise<Answer> => {
  const parsed = parse();
  try {
    const months = { used: parsed.used, left: parsed.left };
    if (isYear.value) {
      const out = await api.viewPost<{ pitFinalisation: PitYear }>(
        token(),
        'pit-finalisation',
        { year: Number(period.value), runs: parsed.runs }
      );
      return { year: out.pitFinalisation, ...months };
    }
    const out = await api.viewPost<{ pitReturn: PitReturn }>(
      token(),
      'pit-return',
      { period: period.value, runs: parsed.runs }
    );
    return { ret: out.pitReturn, ...months };
  } catch (err) {
    const refused = pitReturnRefusalKey(err);
    if (refused === 'pitReturn.refused.entryRequired') {
      const indexes = (err as { details?: { runs?: { index: number }[] } }).details?.runs?.map(r => r.index) ?? [];
      const specific = parse(indexes).problems;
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
const year = computed(() =>
  view.data.value && 'year' in view.data.value ? view.data.value.year : null
);
const months = computed<Months>(() =>
  view.data.value && 'used' in view.data.value
    ? view.data.value
    : { used: [], left: [] }
);
const missing = computed(() =>
  year.value
    ? monthsMissing(year.value.year, months.value.used, today())
    : ret.value
      ? monthsMissing(period.value, months.value.used, today())
      : []
);
/** What was filed, as typed, by quarter: 2026's never shows under 2027. */
const filed = ref<Record<string, string>>({});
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
  problems.value = parse().problems;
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

/** Another period or region: the last answer was for the old one. */
const opening = ref('');
watch([period, region, paidWhen, paidDay], () => {
  view.data.value = null;
  problems.value = [];
  // Opened from the year's table: the same payroll, read for the quarter.
  if (opening.value === period.value) void show();
  opening.value = '';
});

const template = () =>
  downloadText(
    runsTemplate(period.value, foreignBooks.value),
    `payroll-runs-${period.value}.csv`
  );
function csv() {
  return Promise.resolve(
    ret.value
      ? pitReturnCsv(ret.value)
      : year.value
      ? pitYearCsv(year.value, { missing: missing.value, typed: filed.value })
      : undefined
  );
}
const fileName = computed(() =>
  ret.value
    ? pitReturnFileName(ret.value)
    : year.value
    ? pitYearFileName(year.value)
    : ''
);
/** The browser's print, of the return only (PitReturnSheet's print sheet). */
const PRINTING = ['pit-return-printing', 'pit-year-printing'] as const;
const donePrinting = () => document.body.classList.remove(...PRINTING);
function print() {
  document.body.classList.add(PRINTING[isYear.value ? 1 : 0]);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);
</script>

<template>
  <main class="pit-return p-3 sm:p-6 space-y-4" data-test="pit-return">
    <PageHeader :title="t('pitReturn.title')" :back="reportsBack()">
      <template v-if="ret || year" #actions>
        <CsvButton :fetch-csv="csv" :file-name="fileName" />
        <Button
          variant="outline"
          size="sm"
          data-test="pit-return-print"
          @click="print"
          >{{ t('vatReturn.print') }}</Button
        >
      </template>
    </PageHeader>
    <BooksChangedNotice v-if="ret || year" :up-to="(ret ?? year)?.toDate" />

    <div
      class="flex flex-wrap items-start gap-x-4 gap-y-3"
      data-test="pit-return-period"
    >
      <div class="space-y-1">
        <Label for="pit-return-quarter">{{
          t('pitReturn.choosePeriod')
        }}</Label>
        <Select
          id="pit-return-quarter"
          :model-value="period"
          data-test="pit-return-quarter"
          @update:model-value="(v) => setQuery('period', String(v))"
        >
          <option v-for="p in periods" :key="p" :value="p">
            {{ periodOption(p) }}
          </option>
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
    <div
      class="flex flex-wrap items-start gap-x-4 gap-y-3"
      data-test="pit-return-payday"
    >
      <div class="space-y-1">
        <Label for="pit-return-paid-when">{{ t('pitReturn.payday') }}</Label>
        <Select
          id="pit-return-paid-when"
          v-model="paidWhen"
          aria-describedby="pit-return-payday-help"
          data-test="pit-return-paid-when"
        >
          <option value="">{{ t('pitReturn.payday.lines') }}</option>
          <option value="same">{{ t('pitReturn.payday.same') }}</option>
          <option value="next">{{ t('pitReturn.payday.next') }}</option>
        </Select>
      </div>
      <div v-if="paidWhen" class="space-y-1">
        <Label for="pit-return-paid-day">{{
          t('pitReturn.payday.day')
        }}</Label>
        <Input
          id="pit-return-paid-day"
          v-model="paidDay"
          inputmode="numeric"
          class="w-20"
          aria-describedby="pit-return-payday-help"
          data-test="pit-return-paid-day"
        />
      </div>
    </div>
    <HelpText id="pit-return-payday-help">{{
      t('pitReturn.payday.help')
    }}</HelpText>
    <div class="space-y-1" data-field="runs">
      <Label for="pit-return-runs">{{ t('pitReturn.runs', { period }) }}</Label>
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
          :period="period"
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
      <PitReturnSheet
        v-if="ret"
        :ret="ret"
        :used="months.used"
        :left="months.left"
        :missing="missing"
      />
      <PitYearSheet
        v-else-if="year"
        :ret="year"
        :used="months.used"
        :missing="missing"
        :filed="filed"
        @filed="(q, v) => (filed = { ...filed, [q]: v })"
        @open="(q) => (opening = q)"
      />
    </StateBlock>
    <Teleport v-if="year" to="body">
      <div class="pit-year-paper">
        <PitYearPaper
          :ret="year"
          :used="months.used"
          :missing="missing"
          :filed="filed"
          :company-name="session.companyView?.companyName ?? ''"
        />
      </div>
    </Teleport>
  </main>
</template>
