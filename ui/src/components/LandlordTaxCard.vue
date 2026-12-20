<script setup lang="ts">
/**
 * issue 139 (task hh5, Product/UX hh5 ask 1): card 1 of the Landlord page,
 * the year and one return, a preview (01/BĐS, Circular 50/2026):
 *
 * - the year's rent against 1 billion: the household threshold card's
 *   meter (progressbar, Badge, a text line with the numbers, Q2);
 * - the summary line ({period}: VAT · PIT · pay by), or the revenue
 *   notice's line at or under 1 billion;
 * - the defaults notice, both defaults, one line each, with one button for
 *   the owner (Q4); a named approver and viewers read who chooses;
 * - 01/BĐS's A lines, every box on its own line, a two-cell table as narrow
 *   as its content (S3-1), and the carried-to-next line;
 * - B, payment by location, a small table, cards below 640 (S3-2);
 * - the other notes, then the reading, last;
 * - the owner's form (LandlordYearForm) opens in place of its button; after
 *   a save the saved line is by the button and takes focus.
 * - Task ga9 (Product/UX ga9 answer 1 §5): when the page's reread after a
 *   save fails (`failed`, in words), the error and Try again stand in the
 *   figures' place; the saved line stays, since the save itself worked.
 *   Try again (`retry`) only reads again: it never saves.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import { barWidth, wordsIn } from '../lib/household';
import {
  LANDLORD_LINES,
  percentOfThreshold,
  type LandlordPeriod,
  type LandlordTax,
  type LandlordView,
} from '../lib/landlord';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import LandlordYearForm from './LandlordYearForm.vue';

const props = withDefaults(
  defineProps<{
    view: LandlordView;
    tax: LandlordTax;
    /** The period's name, as the page's Select says it. */
    periodName: string;
    /** The owner's sign-in: the button and the form. */
    canEdit?: boolean;
    open?: boolean;
    saved?: string;
    busy?: boolean;
    /** Task ga9: the reread after a save failed, in words ('' none). */
    failed?: string;
  }>(),
  { canEdit: false, open: false, saved: '', busy: false, failed: '' }
);
const emit = defineEmits<{
  (e: 'open'): void;
  (e: 'close'): void;
  (e: 'saved', changed: boolean): void;
  (e: 'retry'): void;
}>();

const lang = computed(() => session.lang);
const w = (x: { en: string; vi: string; pl: string }) => wordsIn(x, lang.value);
const money = (v: string) => amt(v, 'VND');
const year = computed(() => props.view.figures?.year ?? props.tax);
const percent = computed(() => percentOfThreshold(year.value));
const over = computed(() => year.value.over);
const notice = computed(() => props.tax.box === 'notice');

const DEFAULTS = ['defaultFiling', 'defaultAllowance'];
/** Shown elsewhere: the tenants' note on card 3, the carried line here. */
const ELSEWHERE = [...DEFAULTS, 'tenantFiles', 'carried'];
const defaults = computed(() =>
  props.tax.notes.filter((n) => DEFAULTS.includes(n.key))
);
const carried = computed(
  () => props.tax.notes.find((n) => n.key === 'carried') ?? null
);
const otherNotes = computed(() =>
  props.tax.notes.filter((n) => !ELSEWHERE.includes(n.key))
);
const place = (p: { ward: string | null; province: string }) =>
  p.ward ? `${p.ward} · ${p.province}` : p.province;

const chosen = computed(() => !!props.view.setup?.setup);
const buttonLabel = computed(() =>
  t(chosen.value ? 'landlord.change' : 'landlord.choose')
);
const formOpen = computed(
  () => props.canEdit && props.open && !!props.view.figures
);
/** The form's first focus: the filing choice when it's open (Q4). */
const focusFirst = computed<'filing' | 'allowance'>(() =>
  props.view.setup?.setup ? 'allowance' : 'filing'
);

const opener = ref<InstanceType<typeof Button> | null>(null);
const savedEl = ref<HTMLElement | null>(null);
function focusOpener() {
  void nextTick(() => {
    const el = (opener.value as unknown as { $el?: HTMLElement } | null)?.$el;
    el?.focus?.();
  });
}
function cancel() {
  emit('close');
  focusOpener();
}
watch(
  () => props.saved,
  (s) => {
    if (s) void nextTick(() => savedEl.value?.focus());
  }
);
const periodKey = (p: LandlordPeriod) => p;
</script>

<template>
  <Card
    class="p-4 space-y-3 ll-tax"
    data-test="landlord-tax-card"
    :data-period="periodKey(tax.period)"
    :aria-busy="busy ? 'true' : undefined"
  >
    <h2 class="text-lg font-semibold" data-test="landlord-tax-heading">
      {{ t('landlord.taxTitle', { period: periodName }) }}
    </h2>

    <Alert v-if="failed" tone="error" data-test="landlord-card-failed">
      <p>{{ failed }}</p>
      <Button
        class="mt-3"
        variant="outline"
        size="sm"
        data-test="landlord-card-retry"
        @click="emit('retry')"
        >{{ t('app.retry') }}</Button
      >
    </Alert>
    <template v-else>
      <div class="space-y-2" data-test="landlord-threshold">
        <p class="flex flex-wrap items-center gap-2">
          <span data-test="landlord-year-rent">{{
            t('landlord.yearRent', {
              year: String(view.year),
              amount: money(year.yearRevenue),
            })
          }}</span>
          <Badge
            :variant="over ? 'danger' : 'success'"
            data-test="landlord-status"
            >{{
              t(over ? 'landlord.status.over' : 'landlord.status.under')
            }}</Badge
          >
        </p>
        <div
          class="h-3 w-full rounded bg-surface-subtle overflow-hidden"
          role="progressbar"
          :aria-valuenow="percent"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="t('landlord.threshold')"
        >
          <div
            class="h-full"
            :class="over ? 'bg-status-danger-fg' : 'bg-status-success-fg'"
            :style="{ width: `${barWidth(percent)}%` }"
          />
        </div>
        <p class="text-sm" data-test="landlord-limit">
          {{
            t('landlord.limit', {
              amount: money(year.threshold.amount),
              percent: new Intl.NumberFormat(lang).format(percent),
            })
          }}
        </p>
      </div>

      <p v-if="notice" class="ll-tax-summary" data-test="landlord-summary">
        {{ w(tax.due.words) }}
      </p>
      <p v-else class="ll-tax-summary" data-test="landlord-summary">
        {{ periodName }}:
        <span
          >{{ t('landlord.vat') }}
          <strong class="tabular-nums">{{
            money(tax.lines['12'])
          }}</strong></span
        >
        ·
        <span
          >{{ t('landlord.pit') }}
          <strong class="tabular-nums">{{
            money(tax.lines['18'])
          }}</strong></span
        >
        · {{ t('landlord.payBy', { date: day(tax.due.date) }) }}
      </p>

      <Notice
        v-if="defaults.length"
        level="attention"
        data-test="landlord-defaults"
      >
        <p v-for="n in defaults" :key="n.key" :data-key="n.key">
          {{ w(n.words) }}
        </p>
        <p v-if="!canEdit" data-test="landlord-owner-chooses">
          {{ t('landlord.ownerChooses') }}
        </p>
        <template v-if="canEdit && !formOpen && view.figures" #action>
          <Button
            ref="opener"
            variant="outline"
            size="sm"
            data-test="landlord-open"
            @click="emit('open')"
            >{{ buttonLabel }}</Button
          >
        </template>
      </Notice>
      <!-- Product/UX hh5 ask 2 S3-1: opened from the defaults notice, the form
         opens right under it, the notice still in view. -->
      <LandlordYearForm
        v-if="formOpen && defaults.length"
        :key="`${view.year}|${view.setup?.setup?.actionId ?? ''}`"
        :view="view"
        :focus-first="focusFirst"
        @cancel="cancel"
        @saved="(changed: boolean) => emit('saved', changed)"
      />

      <table class="tbl ll-lines" data-test="landlord-lines">
        <caption class="text-left font-medium pb-1">
          {{
            t('landlord.linesCaption')
          }}
        </caption>
        <tbody>
          <tr
            v-for="code in LANDLORD_LINES"
            :key="code"
            data-test="landlord-line"
            :data-code="code"
          >
            <th scope="row" class="th-row ll-line-name">
              [{{ code }}] {{ t(`landlord.line.${code}`) }}
            </th>
            <td class="num tabular-nums ll-fig">
              {{ money(tax.lines[code]) }}
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="carried" class="text-sm" data-test="landlord-carried">
        {{ w(carried.words) }}
      </p>

      <template v-if="!notice && tax.payments.length">
        <h3 class="font-medium">{{ t('landlord.paymentsTitle') }}</h3>
        <table
          class="tbl tbl-cards tbl-cards-wide"
          role="table"
          data-test="landlord-payments"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('landlord.col.place') }}</th>
              <th role="columnheader" class="num">{{ t('landlord.vat') }}</th>
              <th role="columnheader" class="num">{{ t('landlord.pit') }}</th>
              <th role="columnheader">{{ t('landlord.col.due') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="p in tax.payments"
              :key="`${p.province}|${p.ward ?? ''}`"
              role="row"
              data-test="landlord-payment"
            >
              <td role="cell" class="ll-place">{{ place(p) }}</td>
              <td
                role="cell"
                class="num ll-fig"
                :data-label="t('landlord.vat')"
              >
                {{ money(p.vat) }}
              </td>
              <td
                role="cell"
                class="num ll-fig"
                :data-label="t('landlord.pit')"
              >
                {{ money(p.pit) }}
              </td>
              <td role="cell" :data-label="t('landlord.col.due')">
                <span class="whitespace-nowrap">{{ day(p.due) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p class="text-sm text-text-muted" data-test="landlord-due-words">
          {{ w(tax.due.words) }}
        </p>
      </template>

      <Notice
        v-for="n in otherNotes"
        :key="n.key"
        level="note"
        data-test="landlord-note"
        :data-key="n.key"
        >{{ w(n.words) }}</Notice
      >
      <Notice level="note" data-test="landlord-reading">{{
        w(tax.reading)
      }}</Notice>
    </template>

    <p
      v-if="saved"
      ref="savedEl"
      role="status"
      tabindex="-1"
      class="text-sm"
      data-test="landlord-saved"
    >
      {{ saved }}
    </p>

    <LandlordYearForm
      v-if="formOpen && !defaults.length"
      :key="`${view.year}|${view.setup?.setup?.actionId ?? ''}`"
      :view="view"
      :focus-first="focusFirst"
      @cancel="cancel"
      @saved="(changed: boolean) => emit('saved', changed)"
    />
    <div v-else-if="canEdit && view.figures && !defaults.length && !failed">
      <Button
        ref="opener"
        variant="outline"
        size="sm"
        data-test="landlord-open"
        @click="emit('open')"
        >{{ buttonLabel }}</Button
      >
    </div>
  </Card>
</template>

<style>
/* Product/UX hh5 ask 2 S2-1: no overflow-wrap on the whole card (it let
   every cell shrink to a letter); only .ll-place and .ll-bk-lead break. */
/* S3-1: as narrow as its content, a table at 390 too. */
.ll-lines {
  width: auto;
  max-width: 100%;
}
.ll-line-name {
  font-weight: normal;
  text-align: left;
  white-space: normal;
}
.ll-fig {
  white-space: nowrap;
}
/* Product/UX hh5 ask 2 S2-2, as hh3's .hh-ret-fig: as cards a figure cell
   carries its column's label in ::before; the label wraps, the figure
   doesn't. ::before has content only in the card layouts. */
.ll-fig::before {
  white-space: normal;
}
.ll-place {
  overflow-wrap: anywhere;
}
.ll-tax[aria-busy='true'] table,
.ll-tax[aria-busy='true'] .ll-tax-summary {
  opacity: 0.6;
}
</style>
