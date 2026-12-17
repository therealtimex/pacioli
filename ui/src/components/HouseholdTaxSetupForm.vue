<script setup lang="ts">
/**
 * issue 134 (task hh2, Product/UX hh2 ask 1): the owner gives each business
 * line its sector group for the year and chooses how the 1 billion
 * allowance is spread (Decree 68/2026 Art. 4(3)). Save is the audited
 * settings call (POST /api/approvals/settings `householdTaxSetup`, recorded
 * as set_household_tax_setup), the owner's alone; agents read the result.
 *
 * - Each row: the business line and its revenue so far, a select named by
 *   the line, and under it the chosen group's full name and rates (S3-4:
 *   the options are short). "What each group covers" holds Circular 69's
 *   examples. Revenue with no business line is one read-only line (S2-3).
 * - No groups saved for this year yet: each row opens on last year's, said
 *   as last year's until it is saved (vn12 follow-up 2).
 * - The allowance (S2-2, S3-3): only under the % of revenue status with
 *   two or more different PIT rates among the groups chosen, live. Lowest
 *   tax (the default; it follows revenue all year) or my own amounts, which
 *   start on today's lowest-tax split, said as today's.
 * - Amounts are whole đồng as the reader writes them (S3-5), with a live
 *   "placed x of 1 billion" line; over 1 billion is refused here, at the
 *   line, and nothing is sent.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import { amt } from '../lib/format';
import { wordsIn } from '../lib/household';
import type { HouseholdTaxStatusValue } from '../lib/household';
import {
  allowanceIsAChoice,
  dong,
  lowestTaxSplit,
  parseDong,
  percentText,
  SECTOR_GROUPS,
  type SectorGroup,
  type TaxSetupView,
} from '../lib/householdTax';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  setup: TaxSetupView;
  status: HouseholdTaxStatusValue | null;
}>();
const emit = defineEmits<{
  (e: 'saved', changed: boolean): void;
  (e: 'cancel'): void;
}>();

const lang = computed(() => session.lang);
const w = (x: { en: string; vi: string; pl: string }) => wordsIn(x, lang.value);
const money = (v: string | bigint) => amt(String(v), 'VND');
const groupRow = (g: SectorGroup) =>
  props.setup.groups.find((r) => r.group === g)!;
const pitOf = (g: SectorGroup) => Number(groupRow(g).pitPercent);
const ratesOf = (g: SectorGroup) =>
  props.status === 'revenuePercent'
    ? t('householdTax.ratesBoth', {
        vat: percentText(groupRow(g).vatPercent, lang.value),
        pit: percentText(groupRow(g).pitPercent, lang.value),
      })
    : t('householdTax.ratesVat', {
        vat: percentText(groupRow(g).vatPercent, lang.value),
      });

/** The rows' choices, by business line ('' for none). */
const chosen = ref<Record<string, SectorGroup | ''>>(
  Object.fromEntries(
    props.setup.lines.map((l) => [
      l.businessLine,
      l.sectorGroup ?? l.lastYearGroup ?? '',
    ])
  )
);
/** Rows filled in with last year's group. */
const fromLastYear = computed(() =>
  props.setup.lines.some((l) => !l.sectorGroup && l.lastYearGroup)
);
const idOf = (i: number) => `household-tax-group-${i}`;

const groupsChosen = computed(() => {
  const set = new Set<SectorGroup>();
  for (const g of Object.values(chosen.value)) if (g) set.add(g);
  return SECTOR_GROUPS.filter((g) => set.has(g));
});
const revenueByGroup = computed(() => {
  const m = new Map<SectorGroup, bigint>();
  for (const l of props.setup.lines) {
    const g = chosen.value[l.businessLine];
    if (g) m.set(g, (m.get(g) ?? 0n) + dong(l.revenueYearToDate));
  }
  return m;
});
const limit = computed(() => dong(props.setup.allowanceLimit));
const choice = computed(() =>
  allowanceIsAChoice(props.status, groupsChosen.value, pitOf)
);
/** The groups in the allowance part: highest PIT rate first. */
const allowanceGroups = computed(() =>
  [...groupsChosen.value].sort((a, b) => pitOf(b) - pitOf(a))
);
const todaySplit = computed(() =>
  lowestTaxSplit(revenueByGroup.value, limit.value, pitOf)
);

const mode = ref<'lowestTax' | 'own'>(
  props.setup.allowanceMode === 'own' ? 'own' : 'lowestTax'
);
const amounts = ref<Record<string, string>>({});
const fmt = (n: bigint) => new Intl.NumberFormat(lang.value).format(n);
function fillAmounts() {
  const saved = new Map(
    props.setup.allowances.map((a) => [a.sectorGroup, dong(a.amount)])
  );
  const useSaved = props.setup.allowanceMode === 'own' && saved.size > 0;
  for (const g of allowanceGroups.value)
    if (amounts.value[g] === undefined)
      amounts.value[g] = fmt(
        (useSaved ? saved.get(g) : todaySplit.value.get(g)) ?? 0n
      );
}
const prefilledToday = computed(
  () => !(props.setup.allowanceMode === 'own' && props.setup.allowances.length)
);
function setMode(m: 'lowestTax' | 'own') {
  mode.value = m;
  if (m === 'own') fillAmounts();
}
if (mode.value === 'own') fillAmounts();
// A group chosen after "my own amounts" opened starts on today's split too.
watch(allowanceGroups, () => {
  if (mode.value === 'own') fillAmounts();
});

const parsed = computed(() =>
  allowanceGroups.value.map((g) => ({
    group: g,
    value: parseDong(amounts.value[g] ?? ''),
  }))
);
const placed = computed(() =>
  parsed.value.reduce((s, p) => s + (p.value ?? 0n), 0n)
);
const badAmount = computed(() => parsed.value.some((p) => p.value === null));
const overLimit = computed(() => placed.value > limit.value);
const ownActive = computed(() => choice.value && mode.value === 'own');

const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');

function focusId(id: string) {
  void nextTick(() => {
    if (typeof document !== 'undefined') document.getElementById(id)?.focus();
  });
}
onMounted(() => {
  const i = props.setup.lines.findIndex((l) => !chosen.value[l.businessLine]);
  if (props.setup.lines.length) focusId(idOf(i >= 0 ? i : 0));
});

async function save() {
  tried.value = true;
  error.value = '';
  if (ownActive.value && (badAmount.value || overLimit.value)) {
    focusId('household-tax-amount-0');
    return;
  }
  if (!reason.value.trim()) {
    focusId('household-tax-setup-reason');
    return;
  }
  const own = ownActive.value;
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      householdTaxSetup: {
        year: props.setup.year,
        lines: props.setup.lines
          .filter((l) => chosen.value[l.businessLine])
          .map((l) => ({
            businessLine: l.businessLine,
            sectorGroup: chosen.value[l.businessLine] as string,
          })),
        allowanceMode: own ? 'own' : 'lowestTax',
        allowances: own
          ? parsed.value
              .filter((p) => (p.value ?? 0n) > 0n)
              .map((p) => ({
                sectorGroup: p.group,
                amount: String(p.value),
              }))
          : null,
      },
      ...ownerAct(session.name, reason.value),
    });
    // Product/UX hh2 ask 2 S3-2: the same setup again records nothing.
    emit('saved', out.householdTaxSetupRequest?.changed !== false);
  } catch (err) {
    error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <form
    class="space-y-3 border-t border-border pt-3"
    novalidate
    data-test="household-tax-setup-form"
    @submit.prevent="save"
  >
    <h3 class="font-semibold">
      {{ t('householdTax.formTitle', { year: String(setup.year) }) }}
    </h3>
    <details class="text-sm" data-test="household-tax-groups-help">
      <summary class="cursor-pointer">{{ t('householdTax.covers') }}</summary>
      <dl class="mt-2 space-y-2">
        <div v-for="g in setup.groups" :key="g.group">
          <dt class="font-medium">
            <WholeText :text="w(g.words)" />{{ ' '
            }}<span class="text-text-muted font-normal"
              >· {{ ratesOf(g.group) }}</span
            >
          </dt>
          <dd class="text-text-muted"><WholeText :text="w(g.examples)" /></dd>
        </div>
      </dl>
    </details>

    <Notice
      v-if="fromLastYear"
      level="attention"
      data-test="household-tax-last-year"
      >{{
        t('householdTax.lastYear', {
          last: String(setup.lastYear ?? setup.year - 1),
          year: String(setup.year),
        })
      }}</Notice
    >
    <p
      v-if="!setup.lines.length"
      class="text-sm text-text-muted"
      data-test="household-tax-no-lines"
    >
      {{ t('householdTax.noLines') }}
    </p>
    <div
      v-for="(l, i) in setup.lines"
      :key="l.businessLine"
      class="hh-setup-row"
      data-test="household-tax-line"
      :data-line="l.businessLine"
    >
      <div class="min-w-0">
        <Label :for="idOf(i)" class="break-words">{{ l.businessLine }}</Label>
        <p class="text-sm text-text-muted tabular-nums">
          {{
            t('householdTax.lineRevenue', {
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
          data-test="household-tax-line-group"
          @update:model-value="
            (v) => (chosen[l.businessLine] = v as SectorGroup | '')
          "
        >
          <option value="">{{ t('householdTax.chooseGroup') }}</option>
          <option v-for="g in setup.groups" :key="g.group" :value="g.group">
            {{ w(g.short) }}
          </option>
        </Select>
        <p
          v-if="chosen[l.businessLine]"
          class="text-xs text-text-muted"
          data-test="household-tax-line-chosen"
        >
          <WholeText
            :text="w(groupRow(chosen[l.businessLine] as SectorGroup).words)"
          />
          ·
          {{ ratesOf(chosen[l.businessLine] as SectorGroup) }}
        </p>
      </div>
    </div>
    <p
      v-if="setup.noLineRevenue"
      class="text-sm"
      data-test="household-tax-form-no-line"
    >
      {{ t('householdTax.formNoLine', { amount: money(setup.noLineRevenue) }) }}
    </p>

    <fieldset
      v-if="choice"
      class="space-y-2"
      data-test="household-tax-allowance"
    >
      <legend class="text-sm font-medium mb-1">
        {{ t('householdTax.allowance') }}
      </legend>
      <label class="radio break-words">
        <input
          type="radio"
          name="household-tax-allowance"
          value="lowestTax"
          :checked="mode === 'lowestTax'"
          autocomplete="off"
          data-test="household-tax-mode-lowest"
          @change="setMode('lowestTax')"
        />
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          t('householdTax.modeLowest')
        }}</span>
      </label>
      <label class="radio break-words">
        <input
          type="radio"
          name="household-tax-allowance"
          value="own"
          :checked="mode === 'own'"
          autocomplete="off"
          data-test="household-tax-mode-own"
          @change="setMode('own')"
        />
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          t('householdTax.modeOwn')
        }}</span>
      </label>
      <div v-if="mode === 'own'" class="space-y-2 pl-6">
        <p v-if="prefilledToday" class="text-xs text-text-muted">
          {{ t('householdTax.prefilled') }}
        </p>
        <div
          v-for="(g, i) in allowanceGroups"
          :key="g"
          class="hh-setup-row"
          data-test="household-tax-amount-row"
          :data-group="g"
        >
          <Label :for="`household-tax-amount-${i}`" class="break-words">
            <WholeText :text="w(groupRow(g).short)" /> ·
            <WholeText
              :text="
                t('householdTax.amountFor', {
                  pit: percentText(groupRow(g).pitPercent, lang),
                  amount: money(revenueByGroup.get(g) ?? 0n),
                })
              "
            />
          </Label>
          <Input
            :id="`household-tax-amount-${i}`"
            v-model="amounts[g]"
            inputmode="numeric"
            autocomplete="off"
            :aria-invalid="
              tried && (overLimit || parsed[i]?.value === null)
                ? 'true'
                : undefined
            "
            data-test="household-tax-amount"
          />
        </div>
        <p class="text-sm tabular-nums" data-test="household-tax-placed">
          {{
            t('householdTax.placed', {
              placed: money(placed),
              limit: money(limit),
            })
          }}
        </p>
        <FieldError v-if="tried && badAmount" field="householdTaxAllowance">{{
          t('householdTax.amountBad')
        }}</FieldError>
        <FieldError
          v-else-if="tried && overLimit"
          field="householdTaxAllowance"
          >{{
            t('householdTax.overLimit', { limit: money(limit) })
          }}</FieldError
        >
      </div>
    </fieldset>
    <p
      v-else-if="status === 'revenuePercent' && groupsChosen.length"
      class="text-sm text-text-muted"
      data-test="household-tax-allowance-one"
    >
      {{ t('householdTax.allowanceOne') }}
    </p>

    <div class="space-y-1">
      <Label for="household-tax-setup-reason">{{
        t('companies.act.reason')
      }}</Label>
      <Textarea
        id="household-tax-setup-reason"
        v-model="reason"
        rows="2"
        :aria-invalid="tried && !reason.trim()"
        data-test="household-tax-setup-reason"
      />
      <FieldError
        v-if="tried && !reason.trim()"
        field="householdTaxSetupReason"
        >{{ t('credentials.reasonRequired') }}</FieldError
      >
    </div>
    <Alert v-if="error" tone="error" data-test="household-tax-setup-error">{{
      error
    }}</Alert>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" :loading="sending" data-test="household-tax-save">{{
        t('householdTax.save')
      }}</Button>
      <Button
        type="button"
        variant="outline"
        data-test="household-tax-cancel"
        @click="emit('cancel')"
        >{{ t('householdTax.cancel') }}</Button
      >
    </div>
  </form>
</template>

<style>
/* Product/UX hh2 S3-4: stacked below 640 px, one row from 640 (a scoped
   class: Tailwind 2 builds no arbitrary grid values). */
.hh-setup-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.25rem 1rem;
  align-items: start;
}
@media (min-width: 640px) {
  .hh-setup-row {
    grid-template-columns: minmax(0, 1fr) minmax(0, 18rem);
  }
}
</style>
