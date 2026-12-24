<script setup lang="ts">
/**
 * Issue 293, part 2: under a bill of the lists beside the returns, the owner
 * or a named approver says how it was paid, or when it was due by contract.
 * It changes no figure and posts nothing. Several bills of one supplier take
 * one rule, "so many days after the invoice": every bill is shown with its
 * date and amount before it is saved.
 */
import { computed, inject, ref } from 'vue';
import { focusAfter } from '../lib/focusHeading';
import { amt, day, isIsoDate, today } from '../lib/format';
import {
  ANSWER_PURCHASE,
  dueAfter,
  HOW_PAID,
  MOST_BILLS,
  needsPapers,
  wholeDays,
} from '../lib/purchaseAnswers';
import type { DueBill, HowPaid } from '../lib/purchaseAnswers';
import { t } from '../lib/session';
import type { NotByBankRow } from '../lib/view';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  row: NotByBankRow;
  about: 'payment' | 'dueDate';
  /** This bill first, then the supplier's others without a due date. */
  bills: DueBill[];
}>();
const emit = defineEmits<{
  (e: 'saved', said: string): void;
  (e: 'cancel'): void;
}>();

const send = inject(ANSWER_PURCHASE, null);
const id = `answer-${props.row.bill.replace(/[^A-Za-z0-9-]/g, '_')}`;
type When = 'date' | 'after' | 'none';
const how = ref<HowPaid | ''>('');
const when = ref<When | ''>('');
const WHENS = computed<When[]>(() => [
  'date',
  'after',
  ...(!props.row.dueDate ? (['none'] as const) : []),
]);
const date = ref('');
const days = ref('');
const inWriting = ref(false);
const papers = ref('');
/** The rule is for all the bills, up to the most at once, but for these. */
const left = ref(props.bills.slice(MOST_BILLS).map((b) => b.invoice));
const saving = ref(false);
const error = ref('');
const wrong = ref<{ field: string; words: string } | null>(null);

const count = computed(() => wholeDays(days.value));
const chosen = computed(() =>
  props.bills.filter((b) => !left.value.includes(b.invoice))
);
const agreed = computed(() => when.value === 'date' || when.value === 'after');
const withPapers = computed(() =>
  props.about === 'payment' ? needsPapers(how.value) : agreed.value
);
const toggle = (invoice: string) =>
  (left.value = left.value.includes(invoice)
    ? left.value.filter((x) => x !== invoice)
    : [...left.value, invoice]);

function check(): { field: string; words: string } | null {
  const say = (field: string, key: string) => ({
    field,
    words: t(`purchaseAnswer.wrong.${key}`, { most: MOST_BILLS }),
  });
  if (props.about === 'payment') {
    if (!how.value) return say('choice', 'choose');
    if (!needsPapers(how.value)) return null;
    if (!isIsoDate(date.value)) return say('date', 'day');
    if (date.value > today()) return say('date', 'dayRange');
  } else {
    if (!when.value) return say('choice', 'choose');
    if (when.value === 'none') return null;
    if (when.value === 'date') {
      if (!isIsoDate(date.value)) return say('date', 'day');
      if (date.value < props.row.day) return say('date', 'dueRange');
    } else {
      if (count.value === null) return say('days', 'days');
      if (!chosen.value.length) return say('bills', 'bills');
      if (chosen.value.length > MOST_BILLS) return say('bills', 'most');
    }
    if (!inWriting.value) return say('writing', 'writing');
  }
  return papers.value.trim() ? null : say('papers', 'papers');
}

async function save() {
  if (saving.value || !send) return;
  error.value = '';
  wrong.value = check();
  if (wrong.value) {
    void focusAfter(`#${id}-${wrong.value.field}`);
    return;
  }
  const one = { invoice: props.row.bill, day: props.row.day };
  const after = when.value === 'after';
  saving.value = true;
  const why = await send({
    about: props.about,
    answer:
      props.about === 'payment'
        ? (how.value as HowPaid)
        : agreed.value
        ? 'agreed'
        : 'noneAgreed',
    bills: after
      ? chosen.value.map((b) => ({
          invoice: b.invoice,
          day: b.day,
          dueDate: dueAfter(b.day, count.value!),
        }))
      : [{ ...one, ...(agreed.value ? { dueDate: date.value } : {}) }],
    ...(after ? { daysAfter: count.value! } : {}),
    ...(props.about === 'payment'
      ? {
          payment: props.row.paidBy[0],
          ...(withPapers.value ? { day: date.value } : {}),
        }
      : {}),
    ...(agreed.value ? { inWriting: true } : {}),
    ...(withPapers.value ? { papers: papers.value.trim() } : {}),
  });
  saving.value = false;
  if (why !== null) {
    error.value = t('purchaseAnswer.notSaved', { why });
    void focusAfter(`#${id}-error`);
    return;
  }
  emit(
    'saved',
    t('purchaseAnswer.saved', {
      bills: after
        ? chosen.value.map((b) => b.invoice).join(', ')
        : props.row.bill,
    })
  );
}
</script>

<template>
  <form
    class="my-2 space-y-3 rounded border border-border bg-bg p-3 text-text"
    data-test="purchase-answer"
    :aria-busy="saving ? 'true' : undefined"
    @submit.prevent="save"
  >
    <fieldset class="space-y-1">
      <legend :id="`${id}-choice`" tabindex="-1" class="font-semibold">
        {{
          t(
            about === 'payment'
              ? 'purchaseAnswer.askPaid'
              : 'purchaseAnswer.askDue',
            { bill: row.bill, document: row.paidBy[0]?.name ?? '' }
          )
        }}
      </legend>
      <template v-if="about === 'payment'">
        <label
          v-for="h in HOW_PAID"
          :key="h"
          class="flex items-start gap-2 py-1"
        >
          <input
            v-model="how"
            type="radio"
            class="mt-1"
            :name="`${id}-how`"
            :value="h"
            :data-answer="h"
          />
          <span>{{ t(`purchaseAnswer.how.${h}`) }}</span>
        </label>
        <p class="text-sm">{{ t('purchaseAnswer.noneFits') }}</p>
      </template>
      <template v-else>
        <label v-for="w in WHENS" :key="w" class="flex items-start gap-2 py-1">
          <input
            v-model="when"
            type="radio"
            class="mt-1"
            :name="`${id}-when`"
            :value="w"
            :data-answer="w"
          />
          <span>{{ t(`purchaseAnswer.when.${w}`) }}</span>
        </label>
      </template>
      <FieldError v-if="wrong?.field === 'choice'" field="choice">{{
        wrong.words
      }}</FieldError>
    </fieldset>

    <p v-if="when === 'none'" class="text-sm">
      {{ t('purchaseAnswer.noneNote') }}
    </p>
    <p
      v-if="about === 'payment' && withPapers"
      class="text-sm"
      data-test="purchase-answer-needs"
    >
      {{ t(`purchaseAnswer.needs.${how}`) }}
      {{ t('purchaseAnswer.needsAll') }}
    </p>

    <div
      v-if="when === 'date' || (about === 'payment' && withPapers)"
      class="space-y-1"
    >
      <Label :for="`${id}-date`">{{
        t(
          when === 'date'
            ? 'purchaseAnswer.dueDate'
            : `purchaseAnswer.day.${how}`
        )
      }}</Label>
      <DateField
        :id="`${id}-date`"
        v-model="date"
        blank-when-invalid
        :error="wrong?.field === 'date' ? wrong.words : null"
        data-test="purchase-answer-date"
      />
    </div>
    <template v-if="when === 'after'">
      <div class="space-y-1">
        <Label :for="`${id}-days`">{{ t('purchaseAnswer.days') }}</Label>
        <Input
          :id="`${id}-days`"
          v-model="days"
          inputmode="numeric"
          class="w-24"
          autocomplete="off"
          data-test="purchase-answer-days"
        />
        <FieldError v-if="wrong?.field === 'days'" field="days">{{
          wrong.words
        }}</FieldError>
      </div>
      <fieldset class="space-y-1" data-test="purchase-answer-bills">
        <legend :id="`${id}-bills`" tabindex="-1" class="font-semibold">
          {{
            t('purchaseAnswer.forBills', {
              party: row.party,
              count: String(chosen.length),
            })
          }}
        </legend>
        <p
          v-if="bills.length > MOST_BILLS"
          class="text-sm"
          data-test="purchase-answer-most"
        >
          {{ t('purchaseAnswer.most', { most: MOST_BILLS }) }}
        </p>
        <label
          v-for="b in bills"
          :key="b.invoice"
          class="flex items-start gap-2 py-1"
        >
          <input
            type="checkbox"
            class="mt-1"
            :checked="!left.includes(b.invoice)"
            :data-bill="b.invoice"
            @change="toggle(b.invoice)"
          />
          <span class="wrap-anywhere">{{
            t(
              count === null ? 'purchaseAnswer.bill' : 'purchaseAnswer.billDue',
              {
                bill: b.invoice,
                day: day(b.day),
                amount: amt(b.total, 'VND'),
                due: count === null ? '' : day(dueAfter(b.day, count)),
              }
            )
          }}</span>
        </label>
        <FieldError v-if="wrong?.field === 'bills'" field="bills">{{
          wrong.words
        }}</FieldError>
      </fieldset>
    </template>

    <div v-if="agreed">
      <label class="flex items-start gap-2">
        <input
          :id="`${id}-writing`"
          v-model="inWriting"
          type="checkbox"
          class="mt-1"
          data-test="purchase-answer-writing"
        />
        <span>{{ t('purchaseAnswer.inWriting') }}</span>
      </label>
      <FieldError v-if="wrong?.field === 'writing'" field="writing">{{
        wrong.words
      }}</FieldError>
    </div>
    <div v-if="withPapers" class="space-y-1">
      <Label :for="`${id}-papers`">{{ t('purchaseAnswer.papers') }}</Label>
      <Textarea
        :id="`${id}-papers`"
        v-model="papers"
        maxlength="2000"
        class="w-full"
        data-test="purchase-answer-papers"
      />
      <FieldError v-if="wrong?.field === 'papers'" field="papers">{{
        wrong.words
      }}</FieldError>
    </div>

    <Alert
      v-if="error"
      :id="`${id}-error`"
      tone="error"
      tabindex="-1"
      data-test="purchase-answer-error"
      >{{ error }}</Alert
    >
    <p class="text-sm">{{ t('purchaseAnswer.changesNothing') }}</p>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" size="sm" :loading="saving">{{
        t('purchaseAnswer.save')
      }}</Button>
      <Button variant="ghost" size="sm" @click="emit('cancel')">{{
        t('purchaseAnswer.cancel')
      }}</Button>
    </div>
  </form>
</template>
