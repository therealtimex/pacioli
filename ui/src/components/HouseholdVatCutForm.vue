<script setup lang="ts">
/**
 * issue 188 (task vn12): the owner enters, for one return period, the
 * revenue of each sector group whose invoices show the temporary VAT cut
 * (Decree 174/2025 Art. 1(2)(b)). Save is the audited settings call (POST
 * /api/approvals/settings `householdVatCut`, recorded as
 * set_household_vat_cut), the owner's alone; agents read the result.
 *
 * - One period at a time, of every period the quarter's VAT covers: the
 *   quarter; the year so far where the year passes 1 billion in it, whatever
 *   the tax status was before (Product/UX 188a S2-1); months for a household
 *   that files by month. What is typed for each stays until Save or Cancel.
 * - It never says a sale can have the cut: the owner says which were
 *   invoiced with it, and each invoice must show it.
 * - A period past its due date stays open (an adjusted return), and says so.
 * - Someone else's save since the page opened: the server refuses and says
 *   what it was; the amounts typed here stay, and Save then names that one.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { ApiError } from '../lib/api';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import { amt, day } from '../lib/format';
import { wordsIn } from '../lib/household';
import {
  dong,
  parseDong,
  percentText,
  vatCutOn,
  type SectorGroup,
  type VatCutEntry,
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
  entry: VatCutEntry;
  /** The period to open on (one the books no longer hold). */
  start?: string;
}>();
const emit = defineEmits<{
  (e: 'saved', changed: boolean): void;
  (e: 'cancel'): void;
}>();

const lang = computed(() => session.lang);
const w = (x: { en: string; vi: string; pl: string }) => wordsIn(x, lang.value);
const money = (v: string | bigint) => amt(String(v), 'VND');
const fmt = (n: bigint) => new Intl.NumberFormat(lang.value).format(n);

/** The periods with revenue, or with an amount to change. */
const open = computed(() => props.entry.periods.filter((p) => p.groups.length));
const key = ref(
  (
    open.value.find((p) => p.key === props.start) ??
    open.value.find((p) => !p.enteredBy) ??
    open.value[open.value.length - 1]
  )?.key ?? ''
);
const period = computed(
  () => open.value.find((p) => p.key === key.value) ?? null
);

type Period = VatCutEntry['periods'][number];
const asEntered = (p: Period): Record<string, string> =>
  Object.fromEntries(
    p.groups.map((g) => [
      g.group,
      g.entered === null ? '' : fmt(dong(g.entered)),
    ])
  );
/** What is typed, by period; the server's amounts until then. */
const typed = ref<Record<string, Record<string, string>>>(
  Object.fromEntries(open.value.map((p) => [p.key, asEntered(p)]))
);
const amounts = computed(() => typed.value[key.value] ?? {});
/** The rows this page showed: the server refuses a save over a later one. */
const seen = ref<Record<string, string | null>>(
  Object.fromEntries(open.value.map((p) => [p.key, p.seen]))
);
/** Other periods with something typed: Save is for this one only. */
const others = computed(() =>
  open.value
    .filter((p) => {
      if (p.key === key.value) return false;
      const was = asEntered(p);
      return p.groups.some((g) => typed.value[p.key][g.group] !== was[g.group]);
    })
    .map((p) => w(p.words))
);
const tried = ref(false);
const error = ref('');
/** The amount the server refused, said under it (Product/UX 188a S3-2). */
const refused = ref<{ group: string; words: string } | null>(null);
watch(key, () => {
  tried.value = false;
  error.value = '';
  refused.value = null;
});

const parsed = computed(() =>
  (period.value?.groups ?? []).map((g) => ({
    group: g.group,
    value: parseDong(amounts.value[g.group] ?? ''),
    vatPercent: g.vatPercent,
  }))
);
const bad = computed(() => parsed.value.findIndex((p) => p.value === null));
const cut = computed(() =>
  parsed.value.reduce((s, p) => s + vatCutOn(p.value ?? 0n, p.vatPercent), 0n)
);
/** Why an amount is marked: not an amount, or the server's refusal of it. */
const wrong = (group: string, i: number): string =>
  refused.value?.group === group
    ? refused.value.words
    : tried.value && parsed.value[i]?.value === null
    ? t('householdTax.amountBad')
    : '';
function fillAll(group: string, revenue: string) {
  amounts.value[group] = fmt(dong(revenue));
  if (refused.value?.group === group) refused.value = null;
}
const reason = ref('');
const sending = ref(false);

function focusId(id: string) {
  void nextTick(() => {
    if (typeof document !== 'undefined') document.getElementById(id)?.focus();
  });
}
onMounted(() =>
  focusId(
    open.value.length > 1 ? 'household-vat-cut-period' : 'household-vat-cut-0'
  )
);

async function save() {
  tried.value = true;
  error.value = '';
  refused.value = null;
  if (!period.value) return;
  if (bad.value >= 0) {
    focusId(`household-vat-cut-${bad.value}`);
    return;
  }
  if (!reason.value.trim()) {
    focusId('household-vat-cut-reason');
    return;
  }
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      householdVatCut: {
        period: period.value.key,
        seen: seen.value[key.value] ?? null,
        lines: parsed.value
          .filter((p) => (p.value ?? 0n) > 0n)
          .map((p) => ({ sectorGroup: p.group, revenue: String(p.value) })),
      },
      ...ownerAct(session.name, reason.value),
    });
    emit('saved', out.householdVatCutRequest?.changed !== false);
  } catch (err) {
    const d = (err instanceof ApiError ? err.details : null) as {
      reason?: string;
      sectorGroup?: string;
      entered?: { name: string } | null;
      /** The refusal in the reader's languages. */
      words?: { en: string; vi: string; pl: string };
    } | null;
    const at = parsed.value.findIndex((p) => p.group === d?.sectorGroup);
    if (d?.words && at >= 0) {
      refused.value = { group: parsed.value[at].group, words: w(d.words) };
      focusId(`household-vat-cut-${at}`);
    } else error.value = d?.words ? w(d.words) : handleError(err);
    if (d?.reason === 'VAT_CUT_ENTERED_MEANWHILE')
      seen.value[key.value] = d.entered?.name ?? null;
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <form
    class="space-y-3 border-t border-border pt-3"
    novalidate
    data-test="household-vat-cut-form"
    @submit.prevent="save"
  >
    <h3 class="font-semibold">
      {{
        t('householdTax.cut.title', { period: period ? w(period.words) : '' })
      }}
    </h3>
    <p class="text-sm" data-test="household-vat-cut-intro">
      <WholeText :text="t('householdTax.cut.intro')" />
    </p>
    <div v-if="open.length > 1" class="space-y-1">
      <Label for="household-vat-cut-period">{{
        t(
          entry.kind === 'month'
            ? 'householdTax.cut.month'
            : 'householdTax.quarter'
        )
      }}</Label>
      <Select
        id="household-vat-cut-period"
        :model-value="key"
        data-test="household-vat-cut-period"
        @update:model-value="(v) => (key = v)"
      >
        <option v-for="p in open" :key="p.key" :value="p.key">
          {{ w(p.words) }}
        </option>
      </Select>
    </div>
    <template v-if="period">
      <Notice
        v-if="period.late"
        level="attention"
        data-test="household-vat-cut-late"
        ><WholeText
          :text="
            t('householdTax.cut.late', {
              period: w(period.returnWords),
              date: day(period.due),
            })
          "
      /></Notice>
      <Notice
        v-if="period.beforeVat"
        level="attention"
        data-test="household-vat-cut-before"
        ><WholeText
          :text="t('householdTax.cut.before', { period: w(period.words) })"
      /></Notice>
      <div
        v-for="(g, i) in period.groups"
        :key="g.group"
        class="hh-setup-row"
        data-test="household-vat-cut-row"
        :data-group="g.group"
      >
        <div class="min-w-0">
          <Label :for="`household-vat-cut-${i}`" class="break-words"
            ><WholeText :text="w(g.words)"
          /></Label>
          <p
            :id="`household-vat-cut-${i}-help`"
            class="text-sm text-text-muted tabular-nums"
          >
            {{
              t('householdTax.cut.row', {
                amount: money(g.revenue),
                full: percentText(g.vatPercent, lang),
                after: percentText(g.vatPercentAfter, lang),
              })
            }}
          </p>
        </div>
        <div class="min-w-0 space-y-1">
          <Input
            :id="`household-vat-cut-${i}`"
            v-model="amounts[g.group]"
            inputmode="numeric"
            autocomplete="off"
            :aria-describedby="`household-vat-cut-${i}-help household-vat-cut-${i}-error`"
            :aria-invalid="wrong(g.group, i) ? 'true' : undefined"
            @update:model-value="refused?.group === g.group && (refused = null)"
            data-test="household-vat-cut-amount"
          />
          <FieldError
            v-if="wrong(g.group, i)"
            :id="`household-vat-cut-${i}-error`"
            field="householdVatCut"
            data-test="household-vat-cut-wrong"
            >{{ wrong(g.group, i) }}</FieldError
          >
          <Button
            v-if="dong(g.revenue) > 0n"
            type="button"
            variant="outline"
            size="sm"
            :aria-label="t('householdTax.cut.allOf', { group: w(g.words) })"
            data-test="household-vat-cut-all"
            @click="fillAll(g.group, g.revenue)"
            >{{ t('householdTax.cut.all') }}</Button
          >
        </div>
      </div>
      <p class="text-sm tabular-nums" data-test="household-vat-cut-off">
        {{ t('householdTax.cut.off', { amount: money(cut) }) }}
      </p>
      <p
        v-if="period.enteredBy"
        class="text-sm text-text-muted"
        data-test="household-vat-cut-by"
      >
        {{ t('householdTax.cut.enteredBy', { who: period.enteredBy }) }}
      </p>
      <p
        v-if="others.length"
        class="text-sm"
        data-test="household-vat-cut-others"
      >
        {{
          t('householdTax.cut.others', {
            period: w(period.words),
            others: others.join(', '),
          })
        }}
      </p>
    </template>

    <div class="space-y-1">
      <Label for="household-vat-cut-reason">{{
        t('companies.act.reason')
      }}</Label>
      <Textarea
        id="household-vat-cut-reason"
        v-model="reason"
        rows="2"
        :aria-invalid="tried && !reason.trim()"
        data-test="household-vat-cut-reason"
      />
      <FieldError
        v-if="tried && !reason.trim()"
        field="householdVatCutReason"
        >{{ t('credentials.reasonRequired') }}</FieldError
      >
    </div>
    <Alert v-if="error" tone="error" data-test="household-vat-cut-error">{{
      error
    }}</Alert>
    <div class="flex flex-wrap gap-2">
      <Button
        type="submit"
        :loading="sending"
        data-test="household-vat-cut-save"
        >{{ t('householdTax.cut.save') }}</Button
      >
      <Button
        type="button"
        variant="outline"
        data-test="household-vat-cut-cancel"
        @click="emit('cancel')"
        >{{ t('householdTax.cancel') }}</Button
      >
    </div>
  </form>
</template>
