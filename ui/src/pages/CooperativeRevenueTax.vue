<script setup lang="ts">
/** Issue 216: cooperative CIT on revenue, read-only figures and owner-only choices. */
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { serverWords } from '../lib/assets';
import { aheadRow, incomeAhead } from '../lib/revenueTax';
import type { SpreadIncome } from '../lib/revenueTax';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { ownerAct } from '../lib/companies';
import { amt, day, nonZero } from '../lib/format';
import { quarterName } from '../lib/householdTax';
import { errorWords } from '../lib/pageState';
import { reportsBack } from '../lib/reportPage';
import { documentTypeName } from '../lib/docTypes';
import LinkedText from '../components/LinkedText.vue';
import WholeText from '../components/WholeText.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Textarea from '../components/ui/Textarea.vue';

const KINDS = ['services', 'educationHealthArts', 'goods', 'other'] as const;
type Kind = typeof KINDS[number];
interface LineChoice {
  businessLine: string;
  kind: Kind;
  exempt: boolean;
  exemptReason: string | null;
  exemptBasis: string | null;
}
interface Interest {
  date: string;
  referenceType: string;
  referenceName: string;
}
interface Saved {
  year: number;
  eligible: boolean | null;
  lines: LineChoice[];
  interest: Interest[];
  savedOn: string;
  approverId: string;
  reason: string;
  actionId: string | null;
}
interface Setup {
  year: number;
  asOf: string;
  saved: Saved | null;
  lines: {
    businessLine: string;
    revenueYearToDate: string;
    choice: LineChoice | null;
  }[];
  noLineRevenue: string | null;
  kinds: { kind: Kind; percent: string }[];
  financialIncomeVouchers: (Interest & {
    revenue: string;
    identifiedInterest: boolean;
  })[];
}
interface Tax {
  year: number;
  choice: Saved | null;
  rows: {
    kind: Kind;
    percent: string;
    businessLines: string[];
    revenue: string;
    amount: string | null;
  }[];
  toSort: {
    line: string | null;
    year: number | null;
    revenue: string;
    reason: string;
    spread?: SpreadIncome;
  }[];
  toSortRevenue: string;
  exempt: {
    line: string;
    year: number;
    revenue: string;
    reason: string;
    basis: string;
  }[];
  exemptRevenue: string;
  withheldReturns: {
    originalSale: string;
    originalYear: number | null;
    line: string | null;
    revenue: string;
    reasonCode:
      | 'saleMissing'
      | 'beforeMethod'
      | 'methodMissing'
      | 'profitMethod';
  }[];
  financialIncomeToSort: string;
  financialUnsorted: (Interest & { revenue: string })[];
  missingInterest: string[];
  totals: {
    revenue: string;
    citSubtotal: string | null;
    complete: boolean;
    incomplete: string[];
  };
}
interface View {
  quarter: string;
  from: string;
  to: string;
  wholeQuarter: boolean;
  askedIgnored: string | null;
  quarters: { quarter: string; from: string; to: string }[];
  tax: Tax;
  choices: Setup[];
}
interface FormState {
  year: number;
  eligible: '' | 'yes' | 'no';
  kind: Record<string, Kind | ''>;
  exempt: Record<string, boolean>;
  exemptReason: Record<string, string>;
  exemptBasis: Record<string, string>;
  interest: Set<string>;
  reason: string;
}
const interestKey = (v: Interest) =>
  `${v.date}\u0000${v.referenceType}\u0000${v.referenceName}`;
const money = (v: string) => amt(v, 'VND');
const route = useRoute();
const router = useRouter();
const asked = computed(() =>
  typeof route.query.quarter === 'string' ? route.query.quarter : ''
);
const isCoop = computed(
  () => session.companyView?.organizationType === 'cooperative'
);
const owner = computed(() => isOwnerSignIn());
const read = useLoad<View | null>(async () => {
  if (!isCoop.value) return null;
  const data = await api
    .view<{ cooperativeRevenueTax: View }>(
      token(),
      'cooperative-revenue-tax',
      asked.value ? { quarter: asked.value } : {}
    )
    .catch((err) => {
      throw new Error(errorWords(handleError(err)));
    });
  return data.cooperativeRevenueTax;
});
const v = computed(() => read.data.value);
const tax = computed(() => v.value?.tax);
/** Issue 319: months of income in advance, whose tax the accountant decides. */
const ahead = computed(() => incomeAhead(tax.value?.toSort ?? []));
const eligible = computed(() => tax.value?.choice?.eligible === true);
const activeRows = computed(
  () => tax.value?.rows.filter((r) => nonZero(r.revenue)) ?? []
);
const state = computed<'loading' | 'empty' | 'error' | 'ready'>(() =>
  !isCoop.value
    ? 'empty'
    : read.error.value
    ? 'error'
    : v.value
    ? 'ready'
    : 'loading'
);
const form = ref<FormState | null>(null);
const tried = ref(false);
const sending = ref(false);
const formError = ref('');
const saved = ref('');
const statusEl = ref<HTMLElement | null>(null);
const setup = computed(
  () => v.value?.choices.find((x) => x.year === form.value?.year) ?? null
);
const years = computed(() =>
  (v.value?.choices.map((x) => x.year) ?? []).sort((a, b) =>
    a === tax.value?.year ? -1 : b === tax.value?.year ? 1 : a - b
  )
);
const resultYears = computed(() => {
  const needed = new Set(
    tax.value?.toSort
      .filter((r) => nonZero(r.revenue) && r.year !== null)
      .map((r) => r.year as number) ?? []
  );
  for (const r of tax.value?.withheldReturns ?? [])
    if (r.reasonCode === 'methodMissing' && r.originalYear !== null)
      needed.add(r.originalYear);
  if (tax.value?.missingInterest.length) needed.add(tax.value.year);
  return years.value.filter((year) => needed.has(year));
});
watch(
  asked,
  () => {
    saved.value = '';
    void read.load({ keep: true });
  },
  { immediate: true }
);
function focus(id: string) {
  void nextTick(() => document?.getElementById(id)?.focus());
}
function open(year: number, target: 'method' | 'interest' = 'method') {
  const s = v.value?.choices.find((x) => x.year === year);
  if (!s || !owner.value) return;
  form.value = {
    year,
    eligible:
      s.saved?.eligible === true
        ? 'yes'
        : s.saved?.eligible === false
        ? 'no'
        : '',
    kind: Object.fromEntries(
      s.lines.map((l) => [l.businessLine, l.choice?.kind ?? ''])
    ),
    exempt: Object.fromEntries(
      s.lines.map((l) => [l.businessLine, l.choice?.exempt ?? false])
    ),
    exemptReason: Object.fromEntries(
      s.lines.map((l) => [l.businessLine, l.choice?.exemptReason ?? ''])
    ),
    exemptBasis: Object.fromEntries(
      s.lines.map((l) => [l.businessLine, l.choice?.exemptBasis ?? ''])
    ),
    interest: new Set(
      s.financialIncomeVouchers
        .filter((x) => x.identifiedInterest)
        .map(interestKey)
    ),
    reason: '',
  };
  tried.value = false;
  formError.value = '';
  saved.value = '';
  focus(target === 'interest' ? 'coop-interest-first' : 'coop-eligible');
}
function cancel() {
  const year = form.value?.year;
  form.value = null;
  formError.value = '';
  if (year !== undefined) focus(`coop-open-${year}`);
}
async function save() {
  if (!form.value || !setup.value) return;
  tried.value = true;
  formError.value = '';
  if (!form.value.eligible) return focus('coop-eligible');
  for (const [i, l] of setup.value.lines.entries()) {
    if (form.value.exempt[l.businessLine] && !form.value.kind[l.businessLine])
      return focus(`coop-kind-${i}`);
    if (
      form.value.exempt[l.businessLine] &&
      !form.value.exemptReason[l.businessLine]?.trim()
    )
      return focus(`coop-exempt-reason-${i}`);
    if (
      form.value.exempt[l.businessLine] &&
      !form.value.exemptBasis[l.businessLine]?.trim()
    )
      return focus(`coop-exempt-basis-${i}`);
  }
  if (!form.value.reason.trim()) return focus('coop-reason');
  sending.value = true;
  try {
    const f = form.value;
    await api.setApprovalSettings(token(), {
      cooperativeRevenueChoice: {
        year: f.year,
        eligible: f.eligible === 'yes',
        lines: setup.value.lines.flatMap((l) => {
          const kind = f.kind[l.businessLine];
          return kind
            ? [
                {
                  businessLine: l.businessLine,
                  kind,
                  exempt: !!f.exempt[l.businessLine],
                  exemptReason: f.exempt[l.businessLine]
                    ? f.exemptReason[l.businessLine]?.trim() || null
                    : null,
                  exemptBasis: f.exempt[l.businessLine]
                    ? f.exemptBasis[l.businessLine]?.trim() || null
                    : null,
                },
              ]
            : [];
        }),
        interest: setup.value.financialIncomeVouchers
          .filter((x) => f.interest.has(interestKey(x)))
          .map((x) => ({
            date: x.date,
            referenceType: x.referenceType,
            referenceName: x.referenceName,
          })),
      },
      ...ownerAct(session.name, f.reason),
    });
    form.value = null;
    await read.load({ keep: true });
    const gaps =
      (v.value?.tax.toSort.length ?? 0) +
      (v.value?.tax.financialUnsorted.length ?? 0) +
      (v.value?.tax.withheldReturns.length ?? 0);
    saved.value = gaps
      ? t('coopRevenue.savedRemaining', { count: String(gaps) })
      : t('coopRevenue.saved');
    await nextTick();
    statusEl.value?.focus();
  } catch (err) {
    formError.value = errorWords(handleError(err));
    const field =
      (err as { details?: { field?: string } })?.details?.field ?? '';
    const match = field.match(
      /lines\[(\d+)\]\.(kind|exemptReason|exemptBasis)/
    );
    if (match)
      focus(
        match[2] === 'kind'
          ? `coop-kind-${match[1]}`
          : match[2] === 'exemptReason'
          ? `coop-exempt-reason-${match[1]}`
          : `coop-exempt-basis-${match[1]}`
      );
    else if (field.includes('eligible')) focus('coop-eligible');
    else if (field.includes('reason')) focus('coop-reason');
  } finally {
    sending.value = false;
  }
}
function onQuarter(quarter: string) {
  void router.replace({ query: { ...route.query, quarter } });
}
</script>

<template>
  <main
    class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4"
    data-test="cooperative-revenue-tax"
  >
    <PageHeader
      :title="t('coopRevenue.title')"
      :back="reportsBack()"
      :intro="t('coopRevenue.intro')"
    />
    <BooksChangedNotice v-if="v" :up-to="v.to" />
    <StateBlock
      :state="state"
      :rows="6"
      :error="read.error.value"
      @retry="read.load"
    >
      <template #empty>{{ t('coopRevenue.notCoop') }}</template>
      <div v-if="v && tax" class="space-y-4">
        <div class="space-y-1">
          <Label for="coop-quarter">{{ t('coopRevenue.quarter') }}</Label>
          <Select
            id="coop-quarter"
            :model-value="v.quarter"
            data-test="coop-quarter"
            @update:model-value="onQuarter"
          >
            <option v-for="q in v.quarters" :key="q.quarter" :value="q.quarter">
              {{ quarterName(q.quarter) }}
            </option>
          </Select>
          <p v-if="!v.wholeQuarter" class="text-sm text-text-muted">
            {{ t('coopRevenue.through', { date: day(v.to) }) }}
          </p>
          <p v-if="v.askedIgnored" class="text-sm text-text-muted">
            {{ t('coopRevenue.askedIgnored', { quarter: v.askedIgnored }) }}
          </p>
        </div>
        <p
          v-if="saved"
          ref="statusEl"
          tabindex="-1"
          role="status"
          data-test="coop-saved"
        >
          {{ saved }}
        </p>
        <div class="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Card class="p-4 space-y-3" data-test="coop-method">
            <h2 class="text-lg font-semibold">
              {{ t('coopRevenue.method', { year: String(tax.year) }) }}
            </h2>
            <p v-if="eligible">{{ t('coopRevenue.confirmed') }}</p>
            <p v-else-if="tax.choice?.eligible === false">
              {{ t('coopRevenue.declined') }}
            </p>
            <p v-else>{{ t('coopRevenue.notConfirmed') }}</p>
            <p v-if="tax.choice" class="text-sm text-text-muted">
              {{
                t('coopRevenue.savedBy', {
                  date: day(tax.choice.savedOn),
                  name: tax.choice.approverId,
                })
              }}
            </p>
            <p v-else class="text-sm text-text-muted">
              {{ t('coopRevenue.ownerMustConfirm') }}
            </p>
            <div v-if="owner" class="flex flex-wrap gap-2">
              <Button
                v-for="y in years"
                :id="`coop-open-${y}`"
                :key="y"
                type="button"
                :variant="y === tax.year && !eligible ? 'primary' : 'outline'"
                class="whitespace-normal text-left"
                @click="open(y)"
                >{{
                  t(
                    y === tax.year && !tax.choice
                      ? 'coopRevenue.confirmMethod'
                      : 'coopRevenue.changeMethod',
                    { year: String(y) }
                  )
                }}</Button
              >
            </div>
            <p v-else class="text-sm text-text-muted">
              {{ t('coopRevenue.ownerMustChange') }}
            </p>
          </Card>
          <Card class="p-4 space-y-2" data-test="coop-result">
            <h2 class="text-lg font-semibold">{{ t('coopRevenue.result') }}</h2>
            <p v-if="!eligible" class="font-medium">
              {{ t('coopRevenue.noFigure') }}
            </p>
            <template v-else>
              <p
                v-if="
                  !nonZero(tax.totals.revenue) &&
                  !tax.financialUnsorted.length &&
                  !tax.withheldReturns.length
                "
              >
                {{ t('coopRevenue.noRevenue') }}
              </p>
              <p v-else class="text-2xl font-semibold tabular-nums break-words">
                {{ money(tax.totals.citSubtotal ?? '0') }}
              </p>
              <p class="font-medium">
                {{
                  tax.totals.complete
                    ? t('coopRevenue.preview')
                    : t('coopRevenue.incomplete')
                }}
              </p>
              <p class="text-sm text-text-muted">
                {{
                  t('coopRevenue.excluded', {
                    unsorted: money(tax.toSortRevenue),
                    exempt: money(tax.exemptRevenue),
                    financial: money(tax.financialIncomeToSort),
                  })
                }}
              </p>
              <Notice
                v-if="ahead"
                level="attention"
                data-test="revenue-tax-ahead"
                ><WholeText
                  :text="
                    t('revenueTax.spreadAsk', { amount: money(ahead.amount) })
                  "
                /><template #action
                  ><Button
                    type="button"
                    variant="outline"
                    @click="ahead.show"
                    >{{ t('revenueTax.spreadShow') }}</Button
                  ></template
                ></Notice
              >
              <p
                v-if="
                  tax.financialUnsorted.length || tax.withheldReturns.length
                "
                class="text-sm text-text-muted"
                data-test="coop-unresolved-counts"
              >
                {{
                  t('coopRevenue.unresolvedCounts', {
                    financial: String(tax.financialUnsorted.length),
                    returns: String(tax.withheldReturns.length),
                  })
                }}
              </p>
              <div
                v-if="!tax.totals.complete && owner"
                class="flex flex-wrap gap-2"
              >
                <Button
                  v-for="year in resultYears"
                  :key="year"
                  type="button"
                  variant="outline"
                  class="whitespace-normal text-left"
                  data-test="coop-result-year"
                  :data-year="year"
                  @click="open(year)"
                  >{{
                    t('coopRevenue.reviewYear', { year: String(year) })
                  }}</Button
                >
                <Button
                  v-if="tax.financialUnsorted.length"
                  type="button"
                  variant="outline"
                  class="whitespace-normal text-left"
                  data-test="coop-result-interest"
                  @click="open(tax.year, 'interest')"
                  >{{ t('coopRevenue.identifyInterest') }}</Button
                >
              </div>
            </template>
          </Card>
        </div>
        <Card v-if="form && setup" class="p-4" data-test="coop-form">
          <form
            class="space-y-4"
            novalidate
            @submit.prevent="save"
            @keydown.esc.prevent="cancel"
          >
            <h2 class="text-lg font-semibold">
              {{ t('coopRevenue.formTitle', { year: String(form.year) }) }}
            </h2>
            <div class="space-y-1">
              <Label for="coop-eligible">{{
                t('coopRevenue.eligibleQuestion', { year: String(form.year) })
              }}</Label>
              <Select
                id="coop-eligible"
                v-model="form.eligible"
                :aria-invalid="tried && !form.eligible"
                ><option value="">{{ t('coopRevenue.chooseAnswer') }}</option>
                <option value="yes">{{ t('coopRevenue.yes') }}</option>
                <option value="no">{{ t('coopRevenue.no') }}</option></Select
              >
              <FieldError v-if="tried && !form.eligible" field="eligible">{{
                t('coopRevenue.answerRequired')
              }}</FieldError>
            </div>
            <p class="text-sm text-text-muted">
              {{ t('coopRevenue.formIntro') }}
            </p>
            <div
              v-for="(line, i) in setup.lines"
              :key="line.businessLine"
              class="grid gap-2 border-t pt-3 sm:grid-cols-2"
              data-test="coop-form-line"
            >
              <div class="min-w-0">
                <strong class="break-words">{{ line.businessLine }}</strong>
                <p class="text-sm text-text-muted">
                  {{ money(line.revenueYearToDate) }}
                </p>
              </div>
              <div class="space-y-2 min-w-0">
                <Label :for="`coop-kind-${i}`">{{
                  t('coopRevenue.kindHeading')
                }}</Label>
                <Select
                  :id="`coop-kind-${i}`"
                  v-model="form.kind[line.businessLine]"
                  ><option value="">{{ t('coopRevenue.toSort') }}</option>
                  <option v-for="kind in KINDS" :key="kind" :value="kind">
                    {{
                      t(
                        `coopRevenue.kind.${
                          kind === 'other' ? 'otherActivity' : kind
                        }`
                      )
                    }}
                    ·
                    {{
                      t('coopRevenue.rate', {
                        percent:
                          setup.kinds.find((x) => x.kind === kind)?.percent ??
                          '',
                      })
                    }}
                  </option></Select
                >
                <label class="flex gap-2 items-start break-words"
                  ><input
                    v-model="form.exempt[line.businessLine]"
                    type="checkbox"
                    class="mt-1"
                  />{{ t('coopRevenue.exemptClaim') }}</label
                >
                <template v-if="form.exempt[line.businessLine]">
                  <Label :for="`coop-exempt-reason-${i}`">{{
                    t('coopRevenue.exemptReason')
                  }}</Label
                  ><Input
                    :id="`coop-exempt-reason-${i}`"
                    v-model="form.exemptReason[line.businessLine]"
                    :aria-invalid="
                      tried && !form.exemptReason[line.businessLine]?.trim()
                    "
                  />
                  <FieldError
                    v-if="
                      tried && !form.exemptReason[line.businessLine]?.trim()
                    "
                    field="exemptReason"
                    >{{ t('coopRevenue.exemptNeedsReason') }}</FieldError
                  >
                  <Label :for="`coop-exempt-basis-${i}`">{{
                    t('coopRevenue.exemptBasis')
                  }}</Label
                  ><Input
                    :id="`coop-exempt-basis-${i}`"
                    v-model="form.exemptBasis[line.businessLine]"
                    :aria-invalid="
                      tried && !form.exemptBasis[line.businessLine]?.trim()
                    "
                  />
                  <FieldError
                    v-if="tried && !form.exemptBasis[line.businessLine]?.trim()"
                    field="exemptBasis"
                    >{{ t('coopRevenue.exemptNeedsBasis') }}</FieldError
                  >
                </template>
              </div>
            </div>
            <p v-if="setup.noLineRevenue" class="text-sm">
              {{
                t('coopRevenue.needsItemLine', {
                  amount: money(setup.noLineRevenue),
                })
              }}
            </p>
            <div
              v-if="setup.financialIncomeVouchers.length"
              class="space-y-2 border-t pt-3"
            >
              <h3 class="font-semibold">
                {{ t('coopRevenue.financialTitle') }}
              </h3>
              <p class="text-sm text-text-muted">
                {{ t('coopRevenue.financialIntro') }}
              </p>
              <label
                v-for="(x, i) in setup.financialIncomeVouchers"
                :key="interestKey(x)"
                class="flex gap-2 items-start break-words"
                ><input
                  :id="i === 0 ? 'coop-interest-first' : undefined"
                  type="checkbox"
                  class="mt-1"
                  :checked="form.interest.has(interestKey(x))"
                  @change="($event) => ($event.target as HTMLInputElement).checked ? form!.interest.add(interestKey(x)) : form!.interest.delete(interestKey(x))"
                /><span
                  >{{ day(x.date) }} ·
                  {{ documentTypeName(t, x.referenceType) }}
                  {{ x.referenceName }} · {{ money(x.revenue) }} —
                  {{ t('coopRevenue.isInterest') }}</span
                ></label
              >
            </div>
            <div class="space-y-1">
              <Label for="coop-reason">{{ t('coopRevenue.saveReason') }}</Label
              ><Textarea
                id="coop-reason"
                v-model="form.reason"
                rows="2"
                :aria-invalid="tried && !form.reason.trim()"
              /><FieldError
                v-if="tried && !form.reason.trim()"
                field="reason"
                >{{ t('coopRevenue.reasonRequired') }}</FieldError
              >
            </div>
            <p
              v-if="formError"
              role="alert"
              class="text-sm text-status-danger-fg"
            >
              {{ formError }}
            </p>
            <div class="flex flex-wrap gap-2">
              <Button type="submit" :loading="sending">{{
                t('coopRevenue.save')
              }}</Button
              ><Button type="button" variant="outline" @click="cancel">{{
                t('coopRevenue.cancel')
              }}</Button>
            </div>
          </form>
        </Card>
        <Card
          v-if="eligible && activeRows.length"
          class="p-4 space-y-3"
          data-test="coop-activity"
          ><h2 class="text-lg font-semibold">
            {{ t('coopRevenue.activities') }}
          </h2>
          <table class="tbl tbl-cards tbl-cards-wide" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('coopRevenue.kindHeading') }}</th>
                <th role="columnheader" class="num">
                  {{ t('coopRevenue.revenue') }}
                </th>
                <th role="columnheader" class="num">
                  {{ t('coopRevenue.cit') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr v-for="row in activeRows" :key="row.kind" role="row">
                <td role="cell" class="break-words">
                  {{
                    t(
                      `coopRevenue.kind.${
                        row.kind === 'other' ? 'otherActivity' : row.kind
                      }`
                    )
                  }}
                  · {{ t('coopRevenue.rate', { percent: row.percent })
                  }}<small class="block text-text-muted">{{
                    row.businessLines.join('; ')
                  }}</small>
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('coopRevenue.revenue')"
                >
                  {{ money(row.revenue) }}
                </td>
                <td role="cell" class="num" :data-label="t('coopRevenue.cit')">
                  {{
                    row.amount === null
                      ? t('coopRevenue.noFigure')
                      : money(row.amount)
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Card class="p-4 space-y-3" data-test="coop-exclusions"
          ><h2 class="text-lg font-semibold">{{ t('coopRevenue.leftOut') }}</h2>
          <p
            v-if="
              !tax.toSort.length &&
              !tax.exempt.length &&
              !tax.withheldReturns.length &&
              !tax.financialUnsorted.length
            "
          >
            {{ t('coopRevenue.noneLeftOut') }}
          </p>
          <ul v-else class="list-disc pl-5 space-y-2">
            <li
              v-for="(r, i) in tax.toSort"
              :key="`sort-${i}`"
              v-bind="aheadRow(r)"
            >
              <template v-if="r.spread">
                {{ money(r.revenue) }} ·
                <LinkedText
                  :text="`${t('revenueTax.spread', {
                    entry: r.spread.entry,
                  })}.`"
                  :documents="r.spread.documents"
                />
                <span
                  v-for="(w, n) in r.spread.words"
                  :key="n"
                  :lang="serverWords(w, session.lang).lang"
                  class="block"
                  data-test="coop-revenue-spread"
                  ><LinkedText
                    :text="serverWords(w, session.lang).text"
                    :documents="r.spread.documents"
                /></span>
              </template>
              <template v-else>
                {{ money(r.revenue) }} ·
                {{ r.line ?? t('coopRevenue.noLine') }} ·
                {{ r.year ?? t('coopRevenue.unknownYear') }}.
                {{
                  t(
                    r.year === null
                      ? 'coopRevenue.needsSale'
                      : r.line === null
                      ? 'coopRevenue.needsItem'
                      : 'coopRevenue.needsKind',
                    { year: String(r.year ?? '') }
                  )
                }}
              </template>
              <Button
                v-if="owner && !r.spread && r.year && years.includes(r.year)"
                type="button"
                variant="link"
                @click="open(r.year)"
                >{{
                  t('coopRevenue.sortYear', { year: String(r.year) })
                }}</Button
              >
            </li>
            <li v-for="(r, i) in tax.exempt" :key="`exempt-${i}`">
              {{ money(r.revenue) }} · {{ r.line }} ({{ r.year }}) —
              {{
                t('coopRevenue.exemptBecause', {
                  reason: r.reason,
                  basis: r.basis,
                })
              }}
            </li>
            <li
              v-for="x in tax.withheldReturns"
              :key="`withheld-${x.originalSale}-${x.line}`"
              data-test="coop-withheld-return"
            >
              {{ money(x.revenue) }} · {{ x.line ?? t('coopRevenue.noLine') }} ·
              {{
                t(
                  x.originalYear === null
                    ? 'coopRevenue.returnWithheldUnknownYear'
                    : 'coopRevenue.returnWithheld',
                  { sale: x.originalSale, year: String(x.originalYear ?? '') }
                )
              }}
              {{ t(`coopRevenue.returnReason.${x.reasonCode}`) }}
            </li>
            <li
              v-for="x in tax.financialUnsorted"
              :key="`financial-${x.referenceType}-${x.referenceName}`"
              data-test="coop-financial-unsorted"
            >
              {{ money(x.revenue) }} · {{ day(x.date) }} ·
              {{ documentTypeName(t, x.referenceType) }} {{ x.referenceName }}.
              {{ t('coopRevenue.financialUnsorted') }}
              <Button
                v-if="owner"
                type="button"
                variant="link"
                @click="open(tax.year, 'interest')"
                >{{ t('coopRevenue.identifyInterest') }}</Button
              >
            </li>
          </ul>
        </Card>
        <p v-if="eligible && tax.year >= 2026" class="text-sm">
          <router-link
            :to="{ name: 'cit-return', query: { year: String(tax.year) } }"
            class="link"
            data-test="coop-profit-link"
            >{{ t('coopRevenue.profitLink') }}</router-link
          >
        </p>
        <details class="text-sm">
          <summary class="cursor-pointer">
            {{ t('coopRevenue.lawTitle') }}
          </summary>
          <p class="mt-2 text-text-muted">{{ t('coopRevenue.law') }}</p>
        </details>
        <p class="text-sm text-text-muted">{{ t('coopRevenue.noFiling') }}</p>
      </div>
    </StateBlock>
  </main>
</template>
