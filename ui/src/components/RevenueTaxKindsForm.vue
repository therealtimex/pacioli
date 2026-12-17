<script setup lang="ts">
/**
 * Task vn12 (issue 116): the owner says which kind of business each business
 * line is for a year, so its revenue gets that kind's rates. Saved by the
 * audited settings call (POST /api/approvals/settings `microBusinessKinds`,
 * recorded as set_micro_business_kinds), the owner's alone.
 *
 * - Each line with its revenue and a select named by the line; under it the
 *   kind in full with both rates. What each kind covers is in a fold.
 * - Nothing saved for the year: each line opens on last year's kind, said as
 *   last year's until it is saved.
 * - Revenue whose items have no line is one sentence: the agent gives those
 *   items a line first.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import { amt } from '../lib/format';
import { wordsIn } from '../lib/household';
import { percentText, type SectorGroup } from '../lib/householdTax';
import type { KindsOfYear } from '../lib/revenueTax';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{ setup: KindsOfYear }>();
const emit = defineEmits<{
  /** `left`: the lines that still have no kind. */
  (e: 'saved', changed: boolean, left: number): void;
  (e: 'cancel'): void;
}>();

const w = (x: { en: string; vi: string; pl: string }) =>
  wordsIn(x, session.lang);
const money = (v: string) => amt(v, 'VND');
const kindRow = (k: SectorGroup) =>
  props.setup.kinds.find((r) => r.kind === k)!;
/** No VAT rate where it gives no figure (agents): the card says why. */
const rates = (k: SectorGroup) =>
  t(kindRow(k).vat.noFigure ? 'revenueTax.ratesNoVat' : 'revenueTax.rates', {
    vat: percentText(kindRow(k).vat.percent, session.lang),
    cit: percentText(kindRow(k).cit.percent, session.lang),
  });
const idOf = (i: number) => `revenue-tax-kind-${i}`;

const chosen = ref<Record<string, SectorGroup | ''>>(
  Object.fromEntries(
    props.setup.lines.map((l) => [
      l.businessLine,
      l.kind ?? l.lastYearKind ?? '',
    ])
  )
);
const fromLastYear = computed(() =>
  props.setup.lines.some((l) => !l.kind && l.lastYearKind)
);
const noneChosen = computed(() =>
  props.setup.lines.every((l) => !chosen.value[l.businessLine])
);
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');

const focusId = (id: string) =>
  void nextTick(() => {
    if (typeof document !== 'undefined') document.getElementById(id)?.focus();
  });
onMounted(() => {
  const i = props.setup.lines.findIndex((l) => !chosen.value[l.businessLine]);
  if (props.setup.lines.length) focusId(idOf(Math.max(i, 0)));
});

async function save() {
  tried.value = true;
  error.value = '';
  if (noneChosen.value) return focusId(idOf(0));
  if (!reason.value.trim()) return focusId('revenue-tax-reason');
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      microBusinessKinds: {
        year: props.setup.year,
        lines: props.setup.lines.flatMap((l) => {
          const kind = chosen.value[l.businessLine];
          return kind ? [{ businessLine: l.businessLine, kind }] : [];
        }),
      },
      ...ownerAct(session.name, reason.value),
    });
    emit(
      'saved',
      out.microBusinessKindsRequest?.changed !== false,
      props.setup.lines.filter((l) => !chosen.value[l.businessLine]).length
    );
  } catch (err) {
    error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <form
    class="space-y-3"
    novalidate
    data-test="revenue-tax-form"
    @submit.prevent="save"
  >
    <h2 class="text-lg font-semibold">
      {{ t('revenueTax.formTitle', { year: String(setup.year) }) }}
    </h2>
    <p class="text-sm text-text-muted">{{ t('revenueTax.formIntro') }}</p>
    <details class="text-sm" data-test="revenue-tax-covers">
      <summary class="cursor-pointer">{{ t('revenueTax.covers') }}</summary>
      <dl class="mt-2 space-y-2">
        <div v-for="k in setup.kinds" :key="k.kind">
          <dt class="font-medium">
            <WholeText :text="w(k.words)" />{{ ' '
            }}<span class="text-text-muted font-normal"
              >· {{ rates(k.kind) }}</span
            >
          </dt>
          <dd class="text-text-muted"><WholeText :text="w(k.examples)" /></dd>
        </div>
      </dl>
    </details>
    <Notice
      v-if="fromLastYear"
      level="attention"
      data-test="revenue-tax-last-year"
      >{{
        t('revenueTax.lastYear', {
          last: String(setup.lastYear ?? setup.year - 1),
          year: String(setup.year),
        })
      }}</Notice
    >
    <p v-if="!setup.lines.length" data-test="revenue-tax-no-lines">
      {{ t('revenueTax.noLines') }}
    </p>
    <div
      v-for="(l, i) in setup.lines"
      :key="l.businessLine"
      class="rt-form-row"
      data-test="revenue-tax-line"
      :data-line="l.businessLine"
    >
      <div class="min-w-0">
        <Label :for="idOf(i)" class="break-words">{{ l.businessLine }}</Label>
        <p class="text-sm text-text-muted tabular-nums">
          {{
            t('revenueTax.lineRevenue', {
              year: String(setup.year),
              amount: money(l.revenueYearToDate),
            })
          }}
        </p>
      </div>
      <div class="min-w-0 space-y-1">
        <Select
          :id="idOf(i)"
          :model-value="chosen[l.businessLine] ?? ''"
          class="w-full"
          :aria-invalid="tried && noneChosen"
          data-test="revenue-tax-line-kind"
          @update:model-value="
            (v) => (chosen[l.businessLine] = v as SectorGroup | '')
          "
        >
          <option value="">{{ t('revenueTax.chooseKind') }}</option>
          <option v-for="k in setup.kinds" :key="k.kind" :value="k.kind">
            {{ w(k.short) }}
          </option>
        </Select>
        <p v-if="chosen[l.businessLine]" class="text-xs text-text-muted">
          <WholeText
            :text="w(kindRow(chosen[l.businessLine] as SectorGroup).words)"
          />
          · {{ rates(chosen[l.businessLine] as SectorGroup) }}
        </p>
      </div>
    </div>
    <FieldError
      v-if="tried && noneChosen && setup.lines.length"
      field="revenueTaxKinds"
      >{{ t('revenueTax.allEmpty') }}</FieldError
    >
    <p
      v-if="setup.noLineRevenue"
      class="text-sm"
      data-test="revenue-tax-form-no-line"
    >
      {{ t('revenueTax.formNoLine', { amount: money(setup.noLineRevenue) }) }}
    </p>
    <template v-if="setup.lines.length">
      <div class="space-y-1">
        <Label for="revenue-tax-reason">{{ t('companies.act.reason') }}</Label>
        <Textarea
          id="revenue-tax-reason"
          v-model="reason"
          rows="2"
          :aria-invalid="tried && !reason.trim()"
          data-test="revenue-tax-reason"
        />
        <FieldError v-if="tried && !reason.trim()" field="revenueTaxReason">{{
          t('credentials.reasonRequired')
        }}</FieldError>
      </div>
    </template>
    <Alert v-if="error" tone="error" data-test="revenue-tax-form-error">{{
      error
    }}</Alert>
    <div class="flex flex-wrap gap-2">
      <Button
        v-if="setup.lines.length"
        type="submit"
        :loading="sending"
        data-test="revenue-tax-save"
        >{{ t('revenueTax.save') }}</Button
      >
      <Button
        type="button"
        variant="outline"
        data-test="revenue-tax-cancel"
        @click="emit('cancel')"
        >{{ t('householdTax.cancel') }}</Button
      >
    </div>
  </form>
</template>

<style>
/* Stacked below 640 px, one row from 640. */
.rt-form-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.25rem 1rem;
  align-items: start;
}
@media (min-width: 640px) {
  .rt-form-row {
    grid-template-columns: minmax(0, 18rem) minmax(0, 22rem);
  }
}
</style>
