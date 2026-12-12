<script setup lang="ts">
/**
 * issue 109 part 3 (ui r144): Vietnam's annual corporate income tax return,
 * 03/TNDN, a read-only preview from `GET /api/view/cit-return`
 * (agent-tools get_cit_return, agent r184). The owner states what the books
 * don't mark: the expense accounts that aren't deductible ([B4]), a rate
 * other than the general 20%, an earlier year's tax booked in Q1. They
 * live in the address, so a reload reads the same once. A year before
 * 2026, or a fiscal year not from 1 January, is said in words without a
 * read. The preview sentence is always on top; Print and CSV as the VAT
 * return.
 *
 * ui r188 (issue 111 P3, core2 r184): a company with related parties
 * also ticks the accounts that hold loan interest (635) and the interest
 * it earned (515), for the interest cap's block. The lists show once a
 * read says the company has related parties, or the address names some.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { session, t } from '../lib/session';
import { today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import {
  CIT_RETURN_FIRST_YEAR,
  citReturnCsv,
  citReturnFieldProblem,
  citReturnFileName,
  citReturnInputsOf,
  citReturnQuery,
  citReturnRefusalKey,
  type CitReturn,
  type CitReturnInputs,
} from '../lib/citReturn';
import { formTypeRefusal, hiddenChartType } from '../lib/organizationType';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import CsvButton from '../components/CsvButton.vue';
import CitReturnSheet from '../components/CitReturnSheet.vue';

const route = useRoute();
const router = useRouter();

/** The last year ended, else this one (2026 at the earliest). */
const defaultYear = () =>
  String(Math.max(CIT_RETURN_FIRST_YEAR, Number(today().slice(0, 4)) - 1));
const years = computed(() => {
  const out: string[] = [];
  for (let y = Number(today().slice(0, 4)); y >= CIT_RETURN_FIRST_YEAR; y--)
    out.push(String(y));
  return out;
});

const fromAddress = () => {
  const i = citReturnInputsOf(route.query);
  return { ...i, year: i.year || defaultYear() };
};
/**
 * What can't be read, said without a read: a year before 2026 in the
 * address, or a fiscal year that doesn't start on 1 January.
 */
const notAsked = computed(() => {
  const y = fromAddress().year;
  if (/^\d{4}$/.test(y) && Number(y) < CIT_RETURN_FIRST_YEAR)
    return t('citReturn.refused.formNotVerified', { year: y });
  const start = session.companyView?.fiscalYearStart ?? '';
  if (/^\d{4}-\d{2}-\d{2}/.test(start) && start.slice(5, 10) !== '01-01')
    return t('citReturn.refused.calendarYearOnly');
  return '';
});
/**
 * ui r148a (Product/UX 112b S2): a household business or a micro-enterprise
 * isn't read here (03/TNDN reads B02-DNN, a Circular 133 form): said in
 * the page's words, with no form and no read. `typeRefused` is the same
 * from the server (the type changed under the page).
 */
const typeRefused = ref<string | null>(null);
const hidden = computed(
  () => hiddenChartType(session.companyView) ?? typeRefused.value
);
/** What the address asks for: the view's query. */
const asked = computed(() => {
  if (hidden.value || notAsked.value) return null;
  const q = citReturnQuery(fromAddress());
  return 'query' in q ? q.query : null;
});
/** The form, from the address; sent to it by "Show". */
const form = ref<CitReturnInputs>(fromAddress());
const problems = ref<Partial<Record<keyof CitReturnInputs, string>>>({});
/** A non-deductible account the view refused, by its code. */
const refusedCode = ref('');

/**
 * The chart's expense accounts with a number, for [B4]: not 821, the CIT
 * expense, nor those under it. [A1] is profit before tax (B02-DNN line
 * 50), so 821 was never deducted, and adding it back would add tax that
 * isn't owed (Product/UX r144 S2).
 */
const isCitExpense = (code: string) => code.startsWith('821');
interface ExpenseAccount {
  name: string;
  accountNumber: string | null;
  level: number;
  disabled?: boolean;
}
const chart = useLoad<ExpenseAccount[]>(async () => {
  const out = await api.view<{ chart: { accounts: ExpenseAccount[] } }>(
    token(),
    'accounts',
    { rootType: 'Expense', includeDisabled: 'false' }
  );
  return out.chart.accounts.filter(
    (a) => a.accountNumber && !isCitExpense(a.accountNumber)
  );
});
if (!hiddenChartType(session.companyView)) void chart.load();
const top = computed(() =>
  Math.min(...(chart.data.value ?? []).map((a) => a.level), 0)
);
/** "811 Chi phí khác"; a name that starts with its code, as it is. */
const accountWords = (a: ExpenseAccount) =>
  a.name.startsWith(a.accountNumber ?? '\u0000')
    ? a.name
    : `${a.accountNumber} ${a.name}`;
/** Codes in the address the chart doesn't list (kept, and shown). */
const otherCodes = computed(() =>
  form.value.nonDeductibleAccounts.filter(
    (c) => !(chart.data.value ?? []).some((a) => a.accountNumber === c)
  )
);
type AccountList =
  | 'nonDeductibleAccounts'
  | 'interestAccounts'
  | 'interestIncomeAccounts';
function toggleAccount(code: string, on: boolean, list: AccountList) {
  const now = form.value[list].filter((c) => c !== code);
  form.value[list] = on ? [...now, code] : now;
  problems.value = { ...problems.value, [list]: undefined };
}
/**
 * Product/UX r188 S3: codes the address named that the list doesn't hold
 * (an agent's wrong link) can't be unticked; this drops them and shows the
 * return again.
 */
async function leaveOut(list: AccountList, codes: string[]) {
  form.value[list] = form.value[list].filter((c) => !codes.includes(c));
  problems.value = { ...problems.value, [list]: undefined };
  await show();
  await nextTick();
  // Product/UX v111 S3: the pressed button is gone; keep the owner where
  // they were (a field Show refused already has focus): the next "Leave
  // out", else the cleaned list's first checkbox.
  const at = document.activeElement;
  if (at && at !== document.body) return;
  const box = list === 'nonDeductibleAccounts' ? 'accounts' : list;
  (
    document.querySelector<HTMLElement>('[data-test=cit-return-leave-out]') ??
    document.querySelector<HTMLElement>(
      `[data-test=cit-return-${box}] input[type=checkbox]`
    )
  )?.focus();
}

/**
 * The last return shown: a field the view refuses keeps it on the page,
 * under the field's words (Product/UX r144 S3-1).
 */
let lastRet: CitReturn | null = null;
const view = useLoad<{ ret: CitReturn } | { refused: string }>(async () => {
  const sent = asked.value;
  if (!sent) return { refused: '' };
  try {
    const out = await api.view<{ citReturn: CitReturn }>(
      token(),
      'cit-return',
      sent
    );
    lastRet = out.citReturn;
    typeRefused.value = null;
    return { ret: out.citReturn };
  } catch (err) {
    const type = formTypeRefusal(err);
    if (type) {
      lastRet = null;
      typeRefused.value = type;
      return { refused: '' };
    }
    const refused = citReturnRefusalKey(err);
    if (refused) {
      lastRet = null;
      return { refused: t(refused, { year: sent.year ?? '' }) };
    }
    // A field the view refused: the rate, or an account named.
    const at = citReturnFieldProblem(err, sent);
    if (at) {
      problems.value = { [at.field]: at.key };
      refusedCode.value = at.code ?? '';
      return lastRet ? { ret: lastRet } : { refused: '' };
    }
    throw err;
  }
});
const ret = computed(() =>
  view.data.value && 'ret' in view.data.value ? view.data.value.ret : null
);
const refused = computed(
  () =>
    notAsked.value ||
    (view.data.value && 'refused' in view.data.value
      ? view.data.value.refused
      : '')
);

/**
 * ui r188: the interest cap's two lists, 635's accounts and 515's (an
 * account takes its sub-accounts, as in the view). Shown for a company
 * the last read gave the block, or when the address names some.
 */
const income = useLoad<ExpenseAccount[]>(async () => {
  const out = await api.view<{ chart: { accounts: ExpenseAccount[] } }>(
    token(),
    'accounts',
    { rootType: 'Income', includeDisabled: 'false' }
  );
  return out.chart.accounts.filter((a) => a.accountNumber);
});
/** "interestAccounts" → "InterestAccounts", for the list's own key. */
const cap1 = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const showInterest = computed(() => {
  const a = fromAddress();
  return (
    !hidden.value &&
    (!!ret.value?.interestCap ||
      a.interestAccounts.length > 0 ||
      a.interestIncomeAccounts.length > 0)
  );
});
watch(
  showInterest,
  (on) => {
    if (on && !income.data.value && !income.loading.value) void income.load();
  },
  { immediate: true }
);
const interestLists = computed(() =>
  (
    [
      ['interestAccounts', '635', chart],
      ['interestIncomeAccounts', '515', income],
    ] as const
  ).map(([field, parent, from]) => {
    const accounts = (from.data.value ?? []).filter((a) =>
      (a.accountNumber ?? '').startsWith(parent)
    );
    return {
      field,
      parent,
      loading: from.loading.value && !from.data.value,
      unread: !!from.error.value,
      accounts,
      top: Math.min(...accounts.map((a) => a.level), 0),
      other: form.value[field].filter(
        (c) => !accounts.some((a) => a.accountNumber === c)
      ),
    };
  })
);

/** Check the form; send it to the address (which reads), or say why not. */
async function show() {
  const q = citReturnQuery(form.value);
  if ('problems' in q) {
    problems.value = q.problems;
    await nextTick();
    document
      .querySelector<HTMLElement>(
        '[data-test=cit-return-form] [aria-invalid=true]'
      )
      ?.focus();
    return;
  }
  problems.value = {};
  refusedCode.value = '';
  if (JSON.stringify(q.query) === JSON.stringify(asked.value))
    return void view.load();
  void router.replace({ query: q.query });
}

/**
 * One read per question: on open with one in the address, then by value.
 * Every new address (Show, or a link to another) puts its own values in
 * the form and clears the last one's refusal at the fields; an address
 * whose question isn't valid (rate=0) says why at its fields, without a
 * read (verifier-2 r101 S3-1: it said nothing, and the next such address
 * didn't refill the form, since `asked` stayed null).
 */
let lastAsked: string | null = null;
watch(
  () => JSON.stringify([route.query, asked.value]),
  () => {
    form.value = fromAddress();
    const q = citReturnQuery(form.value);
    problems.value = !notAsked.value && 'problems' in q ? q.problems : {};
    refusedCode.value = '';
    const now = JSON.stringify(asked.value);
    if (now === lastAsked) return;
    lastAsked = now;
    if (asked.value) void view.load();
    else {
      lastRet = null;
      view.data.value = null;
    }
  },
  { immediate: true }
);

async function csv() {
  return ret.value ? citReturnCsv(ret.value) : undefined;
}
const PRINTING = 'cit-return-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);
</script>

<template>
  <main
    class="cit-return mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="cit-return"
  >
    <h1 class="text-2xl font-semibold">{{ t('citReturn.title') }}</h1>
    <Alert v-if="!hidden" tone="warn" data-test="cit-return-preview">{{
      t('vatReturn.preview')
    }}</Alert>

    <!-- ui r148a: a type this return isn't read for: words, no form. -->
    <Alert v-if="hidden" tone="info" data-test="cit-return-hidden-chart">
      {{ t(`cit.hiddenChart.${hidden}`) }}
      <router-link
        v-if="hidden !== 'another'"
        class="link"
        :to="{
          name: hidden === 'household' ? 'household' : 'accounting-books',
        }"
        data-test="cit-return-hidden-chart-link"
        >{{
          t(
            hidden === 'household'
              ? 'forms.householdLink'
              : 'forms.booksLinkPlain'
          )
        }}</router-link
      >
    </Alert>

    <form
      v-if="!hidden"
      class="grid gap-4 sm:grid-cols-2"
      data-test="cit-return-form"
      novalidate
      @submit.prevent="show"
    >
      <div class="space-y-1">
        <Label for="cit-return-year">{{ t('vatReturn.year') }}</Label>
        <Select
          id="cit-return-year"
          v-model="form.year"
          data-test="cit-return-year-input"
        >
          <!-- A year the page doesn't offer (2019 in the address): not
               shown as 2026 under a message about 2019 (Product/UX r146
               S4-3). -->
          <option
            v-if="!years.includes(form.year)"
            :value="form.year"
            :disabled="true"
            data-test="cit-return-year-choose"
          >
            {{ t('citReturn.chooseYear', { first: CIT_RETURN_FIRST_YEAR }) }}
          </option>
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </Select>
      </div>
      <div class="space-y-1" data-field="rate">
        <Label for="cit-return-rate">{{ t('citReturn.rate') }}</Label>
        <Input
          id="cit-return-rate"
          v-model="form.rate"
          inputmode="decimal"
          autocomplete="off"
          class="max-w-[10rem]"
          :aria-invalid="!!problems.rate"
          aria-describedby="cit-return-rate-help"
          data-test="cit-return-rate"
          @input="problems = { ...problems, rate: undefined }"
        />
        <HelpText id="cit-return-rate-help">{{
          t('citReturn.rateHelp')
        }}</HelpText>
        <FieldError v-if="problems.rate" field="rate">{{
          t(problems.rate)
        }}</FieldError>
      </div>
      <fieldset
        class="space-y-1 sm:col-span-2"
        data-field="nonDeductibleAccounts"
        :aria-invalid="!!problems.nonDeductibleAccounts"
        aria-describedby="cit-return-accounts-help"
        data-test="cit-return-accounts"
      >
        <legend class="text-sm font-medium">
          {{ t('citReturn.accounts') }}
        </legend>
        <HelpText id="cit-return-accounts-help">{{
          t('citReturn.accountsHelp')
        }}</HelpText>
        <p
          v-if="chart.loading.value && !chart.data.value"
          class="text-sm text-text-muted"
        >
          {{ t('app.loading') }}
        </p>
        <p
          v-else-if="chart.error.value"
          class="text-sm text-text-muted"
          data-test="cit-return-accounts-unread"
        >
          {{ t('citReturn.accountsUnread') }}
        </p>
        <p
          v-else-if="!(chart.data.value ?? []).length"
          class="text-sm text-text-muted"
          data-test="cit-return-accounts-none"
        >
          {{ t('citReturn.accountsNone') }}
        </p>
        <div
          v-else
          class="max-h-64 overflow-y-auto rounded border border-border p-2"
        >
          <label
            v-for="a in chart.data.value"
            :key="a.name"
            class="flex items-start gap-2 py-0.5 text-sm"
            :style="{ paddingInlineStart: `${(a.level - top) * 1}rem` }"
            :data-code="a.accountNumber"
            data-test="cit-return-account"
          >
            <input
              type="checkbox"
              class="mt-1"
              :checked="
                form.nonDeductibleAccounts.includes(a.accountNumber ?? '')
              "
              @change="
                toggleAccount(
                  a.accountNumber ?? '',
                  ($event.target as HTMLInputElement).checked,
                  'nonDeductibleAccounts'
                )
              "
            />
            <span class="wrap-anywhere">{{ accountWords(a) }}</span>
          </label>
        </div>
        <p
          v-if="otherCodes.length && chart.data.value"
          class="flex flex-wrap items-center gap-2 text-sm"
          data-test="cit-return-accounts-other"
        >
          <span>{{
            t('citReturn.accountsOther', { list: otherCodes.join(', ') })
          }}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-test="cit-return-leave-out"
            @click="void leaveOut('nonDeductibleAccounts', otherCodes)"
            >{{
              t('citReturn.leaveOut', { list: otherCodes.join(', ') })
            }}</Button
          >
        </p>
        <FieldError
          v-if="problems.nonDeductibleAccounts"
          field="nonDeductibleAccounts"
          data-test="cit-return-accounts-problem"
          >{{
            t(problems.nonDeductibleAccounts, { code: refusedCode })
          }}</FieldError
        >
      </fieldset>
      <!-- ui r188: the interest cap's accounts, B4's way. -->
      <template v-if="showInterest">
        <fieldset
          v-for="l in interestLists"
          :key="l.field"
          class="space-y-1 sm:col-span-2"
          :data-field="l.field"
          :aria-invalid="!!problems[l.field]"
          :aria-describedby="`cit-return-${l.field}-help`"
          :data-test="`cit-return-${l.field}`"
        >
          <legend class="text-sm font-medium">
            {{ t(`citReturn.interest.${l.field}`) }}
          </legend>
          <HelpText :id="`cit-return-${l.field}-help`">{{
            t(`citReturn.interest.${l.field}Help`)
          }}</HelpText>
          <p v-if="l.loading" class="text-sm text-text-muted">
            {{ t('app.loading') }}
          </p>
          <p
            v-else-if="l.unread"
            class="text-sm text-text-muted"
            data-test="cit-return-interest-unread"
          >
            {{ t('citReturn.accountsUnread') }}
          </p>
          <p
            v-else-if="!l.accounts.length"
            class="text-sm text-text-muted"
            data-test="cit-return-interest-none"
          >
            {{ t(`citReturn.interest.noAccount${cap1(l.field)}`) }}
          </p>
          <div
            v-else
            class="max-h-48 overflow-y-auto rounded border border-border p-2"
          >
            <label
              v-for="a in l.accounts"
              :key="a.name"
              class="flex items-start gap-2 py-0.5 text-sm"
              :style="{ paddingInlineStart: `${(a.level - l.top) * 1}rem` }"
              :data-code="a.accountNumber"
              data-test="cit-return-interest-account"
            >
              <input
                type="checkbox"
                class="mt-1"
                :checked="form[l.field].includes(a.accountNumber ?? '')"
                @change="
                  toggleAccount(
                    a.accountNumber ?? '',
                    ($event.target as HTMLInputElement).checked,
                    l.field
                  )
                "
              />
              <span class="wrap-anywhere">{{ accountWords(a) }}</span>
            </label>
          </div>
          <p
            v-if="l.accounts.length === 1"
            class="text-xs text-text-muted"
            data-test="cit-return-interest-single"
          >
            {{
              t(`citReturn.interest.single${cap1(l.field)}`, {
                code: l.accounts[0].accountNumber ?? '',
              })
            }}
          </p>
          <p
            v-if="l.other.length && !l.loading"
            class="flex flex-wrap items-center gap-2 text-sm"
            data-test="cit-return-interest-other"
          >
            <span>{{
              t('citReturn.accountsOther', { list: l.other.join(', ') })
            }}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-test="cit-return-leave-out"
              @click="void leaveOut(l.field, l.other)"
              >{{
                t('citReturn.leaveOut', { list: l.other.join(', ') })
              }}</Button
            >
          </p>
          <FieldError
            v-if="problems[l.field]"
            :field="l.field"
            data-test="cit-return-interest-problem"
            >{{ t(problems[l.field] ?? '', { code: refusedCode }) }}</FieldError
          >
        </fieldset>
      </template>
      <div class="space-y-1" data-field="priorYearInQ1">
        <Label for="cit-return-priorYearInQ1">{{
          t('citQuarters.priorYearField')
        }}</Label>
        <Input
          id="cit-return-priorYearInQ1"
          v-model="form.priorYearInQ1"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="!!problems.priorYearInQ1"
          aria-describedby="cit-return-priorYearInQ1-help"
          data-test="cit-return-priorYearInQ1"
          @input="problems = { ...problems, priorYearInQ1: undefined }"
        />
        <HelpText id="cit-return-priorYearInQ1-help">{{
          t('citReturn.priorYearHelp')
        }}</HelpText>
        <FieldError v-if="problems.priorYearInQ1" field="priorYearInQ1">{{
          t(problems.priorYearInQ1)
        }}</FieldError>
      </div>
      <div class="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button type="button" data-test="cit-return-show" @click="show">{{
          t('citReturn.show')
        }}</Button>
        <span v-if="ret" class="inline-flex flex-wrap gap-2">
          <CsvButton :fetch-csv="csv" :file-name="citReturnFileName(ret)" />
          <Button
            variant="outline"
            size="sm"
            data-test="cit-return-print"
            @click="print"
            >{{ t('vatReturn.print') }}</Button
          >
        </span>
      </div>
    </form>

    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Alert
      v-if="refused && !hidden"
      tone="info"
      data-test="cit-return-refused"
      >{{ refused }}</Alert
    >
    <p v-if="view.loading.value && !ret" class="text-text-muted">
      {{ t('app.loading') }}
    </p>

    <CitReturnSheet v-if="ret && !notAsked && !hidden" :ret="ret" />
  </main>
</template>
