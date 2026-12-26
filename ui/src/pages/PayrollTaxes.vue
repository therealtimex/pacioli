<script setup lang="ts">
/**
 * issue 103 round 4 (task 103p): Reports → Payroll taxes, for a US company.
 * A quarter's Form 941 preview by line with its ties, the deposits due with
 * their state, the schedule's reason, and what's owed by agency, from three
 * read-only views (form-941, deposit-schedule, payroll-liabilities). The
 * quarter and a stated schedule live in the address, so a reload reads the
 * same once: one load reads each view once, on open and on Show (useLoad,
 * watched by value as ui r143 made it). "Preview, not filed" is on top and
 * where an owner would act on a figure. Print and CSV as the VAT return.
 * v2 (Product/UX): the deposit schedule is read for the year, so the
 * page says what's past due from its other quarters above the one shown.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): on the Report template.
 * PageHeader (back to Reports; CSV and Print once a part is shown), the
 * preview an attention first under it (the year is in the owner's form:
 * lead's OK Q2), no FUTA a note. Quarter / Year are Tabs above the form
 * (Product/UX ga4 ask 4 S3-1: they change the form's own fields), their
 * panel the form and the read's StateBlock, so Show is the page's one
 * primary; the form is outside the block, so it stays through a read. "The
 * books don't go back far enough" is an attention under the schedule's
 * select (where the owner acts), past due an attention above the quarter,
 * a refusal a note in its place and said in a status line. 72 rem: the
 * quarter and the year are the same width (Product/UX ask 4 Q1).
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { session, t } from '../lib/session';
import { amt, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { focusAfter } from '../lib/focusHeading';
import {
  PAYROLL_YEARS,
  pastDueElsewhere,
  payrollInputsOf,
  payrollQueries,
  payrollRefusalKey,
  payrollTaxesCsv,
  payrollTaxesFileName,
  type DepositSchedule,
  type Form941,
  type PayrollInputs,
  type PayrollLiabilities,
  type PayrollTaxes,
} from '../lib/payrollTaxes';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Button from '../components/ui/Button.vue';
import HelpText from '../components/ui/HelpText.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';
import CsvButton from '../components/CsvButton.vue';
import PayrollTaxesSheet from '../components/PayrollTaxesSheet.vue';
import PayrollYearSheet from '../components/PayrollYearSheet.vue';
import {
  payrollYearCsv,
  payrollYearFileName,
  type Form940,
  type PayrollYear,
  type W2Totals,
} from '../lib/payrollYear';

const route = useRoute();

/**
 * core r102b (Product/UX r102 S2): the nonprofit chart is for 501(c)(3)
 * organizations, which owe no FUTA, so there's no Form 940 here; said
 * once, under the preview line.
 */
const nonprofit = computed(
  () => session.companyView?.reportingPack === 'us-nonprofit'
);
const router = useRouter();

/** What the address asks for (the last quarter ended by default). */
const asked = computed(() => payrollInputsOf(route.query, today()));
/** The form, from the address; sent to it by "Show". */
const form = ref<PayrollInputs>({ ...asked.value });

/**
 * ui r150 (issue 103, core r104): the quarter (Form 941) or the year
 * (Form 940 and the W-3), from the address (`part=year`). Only the part
 * shown is read: the year's two views once per year, never on a quarter
 * change; the quarter's three once per quarter.
 */
const part = computed<'quarter' | 'year'>(() =>
  route.query.part === 'year' ? 'year' : 'quarter'
);
function setPart(p: 'quarter' | 'year') {
  if (p === part.value) return;
  const q = payrollQueries(form.value).address;
  void router.replace({ query: p === 'year' ? { ...q, part: 'year' } : q });
}
const yearView = useLoad<{ year: PayrollYear } | { refused: string }>(
  async () => {
    const q = { year: asked.value.year };
    try {
      const [a, b] = await Promise.all([
        api.view<{ form940: Form940 }>(token(), 'form-940', q),
        api.view<{ w2Totals: W2Totals }>(token(), 'w2-totals', q),
      ]);
      return { year: { form940: a.form940, w2Totals: b.w2Totals } };
    } catch (err) {
      const refused = payrollRefusalKey(err);
      if (refused) return { refused };
      throw err;
    }
  }
);
const yearData = computed(() =>
  yearView.data.value && 'year' in yearView.data.value
    ? yearView.data.value.year
    : null
);

const view = useLoad<{ taxes: PayrollTaxes } | { refused: string }>(
  async () => {
    const q = payrollQueries(asked.value);
    try {
      const [a, b, c] = await Promise.all([
        api.view<{ form941: Form941 }>(token(), 'form-941', q.form941),
        api.view<{ depositSchedule: DepositSchedule }>(
          token(),
          'deposit-schedule',
          q.schedule
        ),
        api.view<{ payrollLiabilities: PayrollLiabilities }>(
          token(),
          'payroll-liabilities',
          q.liabilities
        ),
      ]);
      return {
        taxes: {
          form941: a.form941,
          schedule: b.depositSchedule,
          liabilities: c.payrollLiabilities,
        },
      };
    } catch (err) {
      const refused = payrollRefusalKey(err);
      if (refused) return { refused };
      throw err;
    }
  }
);
const taxes = computed(() =>
  view.data.value && 'taxes' in view.data.value ? view.data.value.taxes : null
);
/** Past due in the year's other quarters, said above the quarter (S3-1). */
const pastDue = computed(() =>
  taxes.value ? pastDueElsewhere(taxes.value) : []
);
const refused = computed(() => {
  const d = part.value === 'year' ? yearView.data.value : view.data.value;
  return d && 'refused' in d ? d.refused : '';
});
/** The books don't cover the lookback and nothing is stated yet. */
const needsStated = computed(
  () =>
    part.value === 'quarter' &&
    taxes.value !== null &&
    taxes.value.schedule.schedule.value === null
);
const showStated = computed(
  () =>
    part.value === 'quarter' &&
    (needsStated.value ||
    !!asked.value.stated ||
      (taxes.value !== null &&
        !taxes.value.schedule.schedule.lookback.covered))
);

/** The address for the form's inputs, in the part shown. */
const addressOf = (i: PayrollInputs) => {
  const q = payrollQueries(i).address;
  return part.value === 'year' ? { ...q, part: 'year' } : q;
};
function show() {
  const q = addressOf(form.value);
  const now = addressOf(asked.value);
  if (JSON.stringify(q) === JSON.stringify(now))
    return void (part.value === 'year' ? yearView.load() : view.load());
  void router.replace({ query: q });
}

/**
 * One read per question: on open, then by value. The quarter's views are
 * keyed by the quarter's address; the year's by the year alone, so a
 * quarter change in the address doesn't read the year again.
 */
watch(
  () =>
    part.value === 'year'
      ? `year ${asked.value.year}`
      : JSON.stringify(payrollQueries(asked.value).address),
  () => {
    form.value = { ...asked.value };
    void (part.value === 'year' ? yearView.load() : view.load());
  },
  { immediate: true }
);

/**
 * After a past-due quarter's link (Product/UX 103p v2 S4-2): focus goes to
 * that quarter's heading once it is shown, so a keyboard or screen-reader
 * user lands on what changed.
 */
const focusQuarter = ref<{ q: string; year: string } | null>(null);
function openPastDue(
  x: { q: string | number; year: string | number },
  e?: MouseEvent
) {
  // ui r185 (sweep 384, S4-4): a click that doesn't navigate here (a new
  // tab, a modified click) leaves no focus request behind.
  if (
    e &&
    (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
  )
    return;
  focusQuarter.value = { q: String(x.q), year: String(x.year) };
}
// ui r185 (sweep 384): nor does a load that fails or is refused.
watch([view.error, view.data], ([error, data]) => {
  if (focusQuarter.value && (error || (data && 'refused' in data)))
    focusQuarter.value = null;
});
watch(taxes, (now) => {
  const want = focusQuarter.value;
  if (!want || !now) return;
  if (
    String(now.form941.quarter) !== want.q ||
    String(now.form941.year) !== want.year
  )
    return;
  focusQuarter.value = null;
  void focusAfter('[data-test=payroll-taxes-heading]');
});

async function csv() {
  if (part.value === 'year')
    return yearData.value ? payrollYearCsv(yearData.value) : undefined;
  return taxes.value ? payrollTaxesCsv(taxes.value) : undefined;
}
const fileName = computed(() =>
  part.value === 'year'
    ? yearData.value
      ? payrollYearFileName(yearData.value)
      : ''
    : taxes.value
    ? payrollTaxesFileName(taxes.value)
    : ''
);
const shown = computed(() =>
  part.value === 'year' ? !!yearData.value : !!taxes.value
);
const loadError = computed(() =>
  part.value === 'year' ? yearView.error.value : view.error.value
);
/** The part's read, as a StateBlock state. */
const block = computed(() =>
  reportState({
    data: part.value === 'year' ? yearView.data.value : view.data.value,
    error: loadError.value,
  })
);
const reload = () =>
  void (part.value === 'year' ? yearView.load() : view.load());
const refusedWords = computed(() => (refused.value ? t(refused.value) : ''));
const PRINTING = 'payroll-taxes-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);
</script>

<template>
  <main class="payroll-taxes p-3 sm:p-6 space-y-4" data-test="payroll-taxes">
    <PageHeader :title="t('payrollTaxes.title')" :back="reportsBack()">
      <template v-if="shown" #actions>
        <CsvButton :fetch-csv="csv" :file-name="fileName" />
        <Button
          variant="outline"
          size="sm"
          data-test="payroll-taxes-print"
          @click="print"
          >{{ t('vatReturn.print') }}</Button
        >
      </template>
    </PageHeader>
    <BooksChangedNotice
      v-if="shown"
      :up-to="part === 'year' ? yearData?.form940.to : taxes?.liabilities.to"
    />
    <Notice level="attention" data-test="payroll-taxes-preview">{{
      t(part === 'year' ? 'payrollTaxes.previewYear' : 'payrollTaxes.preview')
    }}</Notice>
    <Notice v-if="nonprofit" level="note" data-test="payroll-taxes-no-futa">{{
      t('payrollTaxes.noFuta')
    }}</Notice>

    <!-- ui r150: the quarter (Form 941) or the year (Form 940, W-3). -->
    <Tabs
      :model-value="part"
      :items="
        (['quarter', 'year'] as const).map((p) => ({
          value: p,
          label: t(`payrollTaxes.part.${p}`),
          attrs: { 'data-test': `payroll-taxes-part-${p}` },
        }))
      "
      :label="t('payrollTaxes.part.label')"
      id-base="payroll-taxes-part"
      controls="payroll-taxes-panel"
      data-test="payroll-taxes-part"
      @update:model-value="setPart($event as 'quarter' | 'year')"
    />

    <div
      id="payroll-taxes-panel"
      role="tabpanel"
      :aria-labelledby="`payroll-taxes-part-${part}`"
      class="space-y-4"
    >
      <form
        class="flex flex-wrap items-start gap-4"
        data-test="payroll-taxes-form"
        novalidate
        @submit.prevent="show"
      >
        <div class="space-y-1">
          <Label for="payroll-taxes-year">{{ t('vatReturn.year') }}</Label>
          <Select
            id="payroll-taxes-year"
            v-model="form.year"
            data-test="payroll-taxes-year"
          >
            <option v-for="y in PAYROLL_YEARS" :key="y" :value="y">
              {{ y }}
            </option>
          </Select>
        </div>
        <div v-if="part === 'quarter'" class="space-y-1">
          <Label for="payroll-taxes-quarter">{{
            t('payrollTaxes.quarter')
          }}</Label>
          <Select
            id="payroll-taxes-quarter"
            v-model="form.quarter"
            data-test="payroll-taxes-quarter"
          >
            <option v-for="q in ['1', '2', '3', '4']" :key="q" :value="q">
              {{ t('payrollTaxes.quarterName', { quarter: q }) }}
            </option>
          </Select>
        </div>
        <div v-if="showStated" class="space-y-1 max-w-sm" data-field="stated">
          <Label for="payroll-taxes-stated">{{
            t('payrollTaxes.stated')
          }}</Label>
          <Select
            id="payroll-taxes-stated"
            v-model="form.stated"
            aria-describedby="payroll-taxes-stated-help"
            data-test="payroll-taxes-stated"
          >
            <option value="">{{ t('payrollTaxes.statedNone') }}</option>
            <option value="monthly">
              {{ t('payrollTaxes.schedule.monthly') }}
            </option>
            <option value="semiweekly">
              {{ t('payrollTaxes.schedule.semiweekly') }}
            </option>
          </Select>
          <HelpText id="payroll-taxes-stated-help">{{
            t('payrollTaxes.statedHelp')
          }}</HelpText>
          <Notice
            v-if="needsStated"
            level="attention"
            data-test="payroll-taxes-needs-stated"
            >{{ t('payrollTaxes.needsStated') }}</Notice
          >
        </div>
        <div class="flex w-full flex-wrap items-center gap-2">
          <Button type="button" data-test="payroll-taxes-show" @click="show">{{
            t('payrollTaxes.show')
          }}</Button>
        </div>
      </form>

      <p role="status" class="sr-only" data-test="payroll-taxes-said">
        {{ refusedWords }}
      </p>
      <StateBlock
        :state="block"
        :rows="8"
        :error="errorWords(loadError)"
        retry-focus="block"
        @retry="reload"
      >
        <Notice v-if="refused" level="note" data-test="payroll-taxes-refused">{{
          refusedWords
        }}</Notice>
        <Notice
          v-if="part === 'quarter' && pastDue.length"
          level="attention"
          data-test="payroll-taxes-past-due"
        >
          <ul class="space-y-1">
            <li v-for="x in pastDue" :key="x.quarter">
              {{
                t('payrollTaxes.pastDue', {
                  quarter: t('payrollTaxes.heading', {
                    quarter: x.q,
                    year: x.year,
                  }),
                  amount: amt(x.amount, 'USD'),
                })
              }}
              <RouterLink
                :to="{
                  name: 'payroll-taxes',
                  query: { year: x.year, quarter: x.q },
                }"
                class="underline"
                data-test="payroll-taxes-past-due-link"
                @click="openPastDue(x, $event)"
                >{{
                  t('payrollTaxes.pastDueOpen', {
                    quarter: t('payrollTaxes.heading', {
                      quarter: x.q,
                      year: x.year,
                    }),
                  })
                }}</RouterLink
              >
            </li>
          </ul>
        </Notice>

        <PayrollTaxesSheet v-if="part === 'quarter' && taxes" :taxes="taxes" />
        <PayrollYearSheet
          v-if="part === 'year' && yearData"
          :year="yearData"
          :nonprofit="nonprofit"
        />
      </StateBlock>
    </div>
  </main>
</template>
