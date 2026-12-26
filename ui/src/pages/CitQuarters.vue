<script setup lang="ts">
/**
 * issue 109 part 2 (ui r143): Vietnam's provisional corporate income tax by
 * quarter for a year, a read-only preview from `GET /api/view/cit-quarters`
 * (agent-tools get_cit_quarters, agent r183). The year's estimate is the
 * owner's (the books don't know it), and optional (ui r146, agent r186:
 * without it the quarters are read and the 80% isn't measured), with the
 * finalised tax once known and
 * an earlier year's tax booked in Q1 when there is one; they live in the
 * address, so a reload reads the same once. Each quarter's last day
 * to pay is the server's (issue 109 F). The preview sentence is always on top; Print and CSV as
 * the VAT return.
 *
 * issue 130 (task set2b): the earlier year's tax in Q1 is the owner's
 * amount saved on the CIT return page when the address names none. The
 * view says which (`choices`); the field fills with the saved amount and
 * its tag says Saved, or From the link when the address names one. "Show"
 * leaves an untouched saved amount out of the address, so it stays the
 * saved one (and another year reads its own).
 *
 * Task ga4 (G3 area 3 part 2, issue 150): the Report template, as the VAT
 * return's page: PageHeader (CSV and Print once there's a read), the
 * preview an attention right under it, above the owner's figures and every
 * figure read (lead's OK, Q2); the form holds the year with the figures
 * and applies with Show, as before; a type these quarters aren't read for
 * is a note; the quarters in StateBlock.
 */
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { linkMayOpen } from '../lib/credentials';
import { isNamedApprover, isOwnerSignIn, session, t } from '../lib/session';
import { today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { ApiError } from '../lib/api';
import {
  CIT_FIRST_YEAR,
  citInputsOf,
  citQuartersCsv,
  citQuartersFileName,
  citQuery,
  citQ1Tag,
  citRefusalKey,
  type CitInputs,
  type CitQ1Source,
  type CitQuarters,
} from '../lib/citQuarters';
import { formTypeRefusal } from '../lib/organizationType';
import {
  citReturnHiddenType,
  citYearLink,
  citFirstYear,
  citYearRefusal,
  citYearRefusedKey,
  CIT_YEAR_TRY_NEXT,
} from '../lib/citReturn';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import MissingVndRates from '../components/MissingVndRates.vue';
import { amt } from '../lib/format';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Notice from '../components/ui/Notice.vue';
import VatMethodNote from '../components/VatMethodNote.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Button from '../components/ui/Button.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import CsvButton from '../components/CsvButton.vue';
import CitQuartersSheet from '../components/CitQuartersSheet.vue';
import FctPaymentsSection from '../components/FctPaymentsSection.vue';
import { citFctShown } from '../lib/fctChoices';
import { accountCode } from '../lib/vatReturn';

const foreignBooks = computed(() => !!session.company?.currency && session.company.currency !== 'VND');
const q1Limit = ref<string | null>(null);
const missingRates = ref<{ referenceType?: string; referenceName: string; date?: string }[]>([]);
async function showMissing(err: unknown) {
  const details = (err as { details?: { reason?: string; documents?: typeof missingRates.value } }).details;
  if (details?.reason !== 'VND_RATE_MISSING') return false;
  missingRates.value = details.documents ?? [];
  await nextTick();
  setTimeout(() => document.getElementById('cit-missing-rates')?.focus(), 0);
  return true;
}
const route = useRoute();
const router = useRouter();

/**
 * The last year ended, else this one (2026 at the earliest). Issue 116
 * piece 5 (Product/UX S2-1): this year when the last one ended can't be
 * given for the company's circular or type (`tryNextYear`).
 */
const tryNextYear = ref(false);
const thisYear = () => today().slice(0, 4);
/** Product/UX S3-2: from the year the books start, 2026 at the earliest. */
const firstYear = () =>
  citFirstYear(CIT_FIRST_YEAR, session.companyView?.booksStart, thisYear());
const defaultYear = () =>
  tryNextYear.value
    ? thisYear()
    : String(Math.max(firstYear(), Number(thisYear()) - 1));
const years = computed(() => {
  const out: string[] = [];
  for (let y = Number(today().slice(0, 4)); y >= firstYear(); y--)
    out.push(String(y));
  return out;
});

/**
 * ui r148a (Product/UX 112b S2): a household business isn't read here: said
 * in the page's words, with no form and no read. A micro-enterprise is read
 * since issue 116 piece 5 (Product/UX S2-3), for the years its return is
 * given. `typeRefused` is the same from the server (the type changed under
 * the page).
 */
const typeRefused = ref<string | null>(null);
const hidden = computed(
  () =>
    citReturnHiddenType(session.companyView?.organizationType) ??
    typeRefused.value
);
/**
 * Issue 116 piece 5 (Product/UX S2-2): the server's reason the whole year
 * has no quarters: the form is the year and Show alone, with the note
 * under them and, where there's one, the way on (Q1).
 */
const yearRefusal = ref<string | null>(null);
const wholeYear = computed(() => !!yearRefusal.value);
const shownFields = computed(() => (wholeYear.value ? [] : fields));
/** What the address asks for: the view's query (the year is enough). */
const asked = computed(() => {
  if (hidden.value) return null;
  const i = citInputsOf(route.query);
  const q = citQuery({ ...i, year: i.year || defaultYear() });
  return 'query' in q ? q.query : null;
});
/** The form, from the address; sent to it by "Show". */
const form = ref<CitInputs>({
  ...citInputsOf(route.query),
  year: citInputsOf(route.query).year || defaultYear(),
});
const problems = ref<Partial<Record<keyof CitInputs, string>>>({});
/**
 * issue 130 (task set2b): the Q1 amount the last read used, for its year;
 * `filledQ1` is the saved amount the page put in the field (null: none,
 * or the owner has typed over it).
 */
const shownQ1 = ref<{ year: string; source: CitQ1Source } | null>(null);
const filledQ1 = ref<string | null>(null);
/** The field as the page left it: the owner hasn't typed there. */
const untouched = () =>
  form.value.priorYearInQ1.trim() === '' ||
  form.value.priorYearInQ1 === filledQ1.value;
/** A read's Q1 amount: a saved one fills an untouched field. */
function sawQ1(year: string, source: CitQ1Source | undefined) {
  shownQ1.value = source ? { year, source } : null;
  if (year !== form.value.year || !untouched()) return;
  if (source?.from === 'saved' && source.value) {
    form.value.priorYearInQ1 = source.value;
    filledQ1.value = source.value;
  } else if (filledQ1.value !== null) {
    form.value.priorYearInQ1 = '';
    filledQ1.value = null;
  }
}
/**
 * Product/UX set2b S3-1: the tag's line stays (empty, hidden from readers)
 * while the owner changes the field, until the next read, so the field
 * doesn't jump under the cursor.
 */
const q1TagLine = computed(
  () =>
    !!shownQ1.value &&
    shownQ1.value.source.from !== 'none' &&
    shownQ1.value.year === form.value.year
);
const q1Tag = computed(() => {
  const tag = citQ1Tag(form.value, shownQ1.value);
  return tag ? t(tag === 'saved' ? 'citReturn.choices.tagSaved' : 'citReturn.choices.tagLink') : '';
});

const view = useLoad<{ cit: CitQuarters } | { refused: string }>(async () => {
  if (!asked.value) return { refused: '' };
  missingRates.value = [];
  try {
    const out = await api.view<{ citQuarters: CitQuarters }>(
      token(),
      'cit-quarters',
      asked.value
    );
    sawQ1(String(out.citQuarters.year), out.citQuarters.choices?.priorYearInQ1);
    yearRefusal.value = null;
    return { cit: out.citQuarters };
  } catch (err) {
    if (await showMissing(err)) return { refused: '' };
    q1Limit.value = (err as { details?: { q1SetAsideVnd?: string } }).details?.q1SetAsideVnd ?? null;
    const type = formTypeRefusal(err);
    if (type) {
      typeRefused.value = type;
      return { refused: '' };
    }
    const reason = citYearRefusal(err);
    if (reason) {
      // Product/UX S2-1: opened with no year, on one the company can't
      // have: this year instead (its own read follows).
      if (
        CIT_YEAR_TRY_NEXT.includes(reason) &&
        !citInputsOf(route.query).year &&
        !tryNextYear.value &&
        asked.value?.year !== thisYear()
      ) {
        tryNextYear.value = true;
        // The form keeps its own year (it is filled from the address once).
        form.value = { ...form.value, year: thisYear() };
        return { refused: '' };
      }
      yearRefusal.value = reason;
      return {
        refused: citYearRefusedKey('citQuarters', reason, isOwnerSignIn()),
      };
    }
    const refused = citRefusalKey(err);
    if (refused) return { refused };
    // The view's own field refusal (the prior year above Q1's set-aside).
    const field = (err as ApiError | null)?.details as
      | { field?: unknown; savedChoice?: unknown; savedValue?: unknown }
      | undefined;
    if (
      err instanceof ApiError &&
      err.code === 'VALIDATION_ERROR' &&
      field?.field === 'priorYearInQ1'
    ) {
      // issue 130 (task set2b): the owner's saved amount, since outgrown
      // by the ledger: shown in the field, said to be the saved one.
      const saved =
        field.savedChoice === 'priorYearInQ1' &&
        typeof field.savedValue === 'string'
          ? field.savedValue
          : null;
      if (saved !== null)
        sawQ1(asked.value?.year ?? '', { value: saved, from: 'saved' });
      problems.value = {
        priorYearInQ1:
          saved !== null
            ? // Product/UX set2b S3-2: only the owner saves it.
              isOwnerSignIn()
              ? 'citQuarters.problem.savedPriorAboveQ1'
              : 'citQuarters.problem.savedPriorAboveQ1NotOwner'
            : 'citQuarters.problem.priorAboveQ1',
      };
      return { refused: '' };
    }
    throw err;
  }
});
const cit = computed(() =>
  view.data.value && 'cit' in view.data.value ? view.data.value.cit : null
);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : ''
);

/** Nothing asked (a figure in the address to fix): no read to wait for. */
const block = computed(() =>
  asked.value
    ? reportState({ data: view.data.value, error: view.error.value })
    : 'ready'
);

/** Check the form; send it to the address (which reads), or say why not. */
async function show() {
  // Product/UX S2-2: a year with no quarters: Show reads the chosen year.
  if (wholeYear.value) {
    const only = { year: form.value.year };
    if (JSON.stringify(only) === JSON.stringify(asked.value))
      return void view.load();
    return void router.replace({ query: only });
  }
  const q = citQuery(form.value);
  if ('problems' in q) {
    problems.value = q.problems;
    await nextTick();
    document
      .querySelector<HTMLElement>('[data-test=cit-quarters-form] [aria-invalid=true]')
      ?.focus();
    return;
  }
  problems.value = {};
  // issue 130 (task set2b): the saved amount, untouched, stays saved.
  if (filledQ1.value !== null && form.value.priorYearInQ1 === filledQ1.value)
    delete q.query.priorYearInQ1;
  if (JSON.stringify(q.query) === JSON.stringify(asked.value))
    return void view.load();
  void router.replace({ query: q.query });
}

/** One read per question: on open with one in the address, then by value. */
watch(
  () => JSON.stringify(asked.value),
  () => {
    if (asked.value) void view.load();
    else view.data.value = null;
  },
  { immediate: true }
);

/**
 * issue 128 (task fc1): the owner's payments of foreign contractors' CIT,
 * after the ledger check, when the year withholds or a list is saved
 * (Product/UX fc1 B). The CIT return's link lands on it (#fct-payments).
 */
const fctLedger = computed(() => cit.value?.ledger.fct);
const fctShown = computed(() =>
  cit.value
    ? citFctShown(
        fctLedger.value?.withheld.length ?? 0,
        cit.value.choices?.fctPayments,
        cit.value.ledger.differences
      )
    : false
);
const reloadKeeping = () => view.load({ keep: true });
const fctPayments = shallowRef<InstanceType<
  typeof FctPaymentsSection
> | null>(null);
// Product/UX S4-3: a link to another year (the next-year link) moves the
// form's year with the address.
watch(
  () => citInputsOf(route.query).year,
  (y) => {
    if (y && y !== form.value.year) form.value = { ...form.value, year: y };
  }
);
watch(fctShown, async (shown) => {
  if (!shown || route.hash !== '#fct-payments') return;
  await nextTick();
  fctPayments.value?.focusTitle();
});

function csv() {
  return Promise.resolve(cit.value ? citQuartersCsv(cit.value) : undefined);
}
const PRINTING = 'cit-quarters-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);
/** Product/UX Q1: the way on from the refused year, if there's one. */
const yearLink = computed(() =>
  citYearLink(
    yearRefusal.value,
    asked.value?.year ?? form.value.year,
    thisYear(),
    // Issue 247: a link into Settings' tax group row is the owner's.
    (page) => linkMayOpen(session.role, isNamedApprover(), page)
  )
);
const fields = [
  ['annualEstimate', 'citQuarters.estimate', 'citQuarters.estimateHelp'],
  ['annualFinalised', 'citQuarters.finalised', 'citQuarters.finalisedHelp'],
  ['priorYearInQ1', 'citQuarters.priorYearField', 'citQuarters.priorYearHelp'],
] as const;
</script>

<template>
  <main class="cit-quarters p-3 sm:p-6 space-y-4" data-test="cit-quarters">
    <PageHeader :title="t('citQuarters.title')" :back="reportsBack()">
      <template v-if="cit && !hidden" #actions>
        <CsvButton :fetch-csv="csv" :file-name="citQuartersFileName(cit)" />
        <Button
          variant="outline"
          size="sm"
          data-test="cit-quarters-print"
          @click="print"
          >{{ t('vatReturn.print') }}</Button
        >
      </template>
      <!-- issue 287: read before Download and Print. -->
      <template v-if="cit?.vatMethodNotSaved" #notice>
        <VatMethodNote about="cit" :before="cit.vatMethodNotSaved.before" />
      </template>
    </PageHeader>
    <BooksChangedNotice
      v-if="cit"
      :up-to="cit.quarters[cit.quarters.length - 1]?.toDate"
    />
    <Notice v-if="!hidden" level="attention" data-test="cit-quarters-preview">{{
      t('vatReturn.preview')
    }}</Notice>
    <!-- ui r148a: a type these quarters aren't read for: words, no form. -->
    <Notice v-if="hidden" level="note" data-test="cit-quarters-hidden-chart">
      {{ t(`cit.hiddenChart.${hidden}`) }}
      <template v-if="hidden !== 'another'" #action>
        <router-link
          class="link"
          :to="{
            name: hidden === 'household' ? 'household' : 'accounting-books',
          }"
          data-test="cit-quarters-hidden-chart-link"
          >{{
            t(
              hidden === 'household'
                ? 'forms.householdLink'
                : 'forms.booksLinkPlain'
            )
          }}</router-link
        >
      </template>
    </Notice>

    <form
      v-if="!hidden"
      class="grid gap-4 sm:grid-cols-2"
      data-test="cit-quarters-form"
      novalidate
      @submit.prevent="show"
    >
      <div class="space-y-1">
        <Label for="cit-quarters-year">{{ t('vatReturn.year') }}</Label>
        <Select
          id="cit-quarters-year"
          v-model="form.year"
          data-test="cit-quarters-year-input"
        >
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </Select>
      </div>
      <div
        v-for="[k, label, help] in shownFields"
        :key="k"
        class="space-y-1"
        :data-field="k"
      >
        <Label :for="`cit-quarters-${k}`"
          >{{ t(label) }}{{ foreignBooks ? ' (VND)' : '' }}</Label
        >
        <p
          v-if="k === 'priorYearInQ1' && (q1Tag || q1TagLine)"
          id="cit-quarters-tag-priorYearInQ1"
          class="text-xs text-text-muted"
          :aria-hidden="q1Tag ? undefined : 'true'"
          data-test="cit-quarters-tag-priorYearInQ1"
        >
          {{ q1Tag || '\u00a0' }}{{ foreignBooks && q1Tag ? ' · VND' : '' }}
        </p>
        <Input
          :id="`cit-quarters-${k}`"
          v-model="form[k]"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="!!problems[k]"
          :aria-describedby="
            k === 'priorYearInQ1' && q1Tag
              ? `cit-quarters-${k}-help cit-quarters-tag-${k}`
              : `cit-quarters-${k}-help`
          "
          :data-test="`cit-quarters-${k}`"
          @input="problems = { ...problems, [k]: undefined }"
        />
        <HelpText :id="`cit-quarters-${k}-help`">{{
          foreignBooks
            ? k === 'priorYearInQ1'
              ? t('citVnd.q1Help', {
                  currency: session.company?.currency ?? '',
                  amount:
                    q1Limit ?? cit?.quarters[0]?.setAside
                      ? amt(q1Limit ?? cit?.quarters[0]?.setAside ?? '0', 'VND')
                      : '—',
                })
              : t('citVnd.amountHelp')
            : t(help)
        }}</HelpText>
        <FieldError v-if="problems[k]" :field="k">{{
          t(problems[k]!) + (foreignBooks ? ' (VND)' : '')
        }}</FieldError>
      </div>
      <div class="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button type="button" data-test="cit-quarters-show" @click="show">{{
          t('citQuarters.show')
        }}</Button>
      </div>
    </form>

    <StateBlock
      v-if="!hidden"
      :state="block"
      :rows="8"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <div
        v-if="missingRates.length"
        id="cit-missing-rates"
        tabindex="-1"
        data-test="cit-missing-rates"
      >
        <MissingVndRates
          :documents="missingRates"
          :count="missingRates.length"
          :owner="isOwnerSignIn()"
          kind="cit-quarters"
          :period="asked?.year ?? form.year"
        />
      </div>
      <Notice v-if="refused" level="note" data-test="cit-quarters-refused">
        {{ t(refused, { year: asked?.year ?? form.year }) }}
        <template v-if="yearLink" #action>
          <router-link
            class="link"
            :to="yearLink.to"
            data-test="cit-quarters-refused-link"
            >{{ t(yearLink.key, yearLink.params) }}</router-link
          >
        </template>
      </Notice>
      <CitQuartersSheet
        v-if="cit"
        :cit="cit"
        :fct-section="fctShown"
        @choose-payments="fctPayments?.focusTitle()"
      >
        <template v-if="fctShown" #after-ledger>
          <FctPaymentsSection
            ref="fctPayments"
            :candidates="fctLedger?.candidates ?? []"
            :source="cit.choices?.fctPayments"
            :year="String(cit.year)"
            :account="accountCode(cit.ledger.account)"
            :currency="cit.ledger.currency ?? cit.currency"
            :owner="isOwnerSignIn()"
            :reload="reloadKeeping"
          />
        </template>
      </CitQuartersSheet>
    </StateBlock>
  </main>
</template>
