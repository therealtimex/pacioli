<script setup lang="ts">
/**
 * Issue 308: one recurring document with the periods that nobody billed or
 * booked: why, and what to do; and a person's word on them. Entered another
 * way, or not needed: finance-architect keeps the two apart, as "not billed"
 * of a sale billed by hand would look like lost income. It changes nothing in
 * the books, and can be taken back.
 */
import { computed, ref } from 'vue';
import type {
  RecurringAnswerView,
  RecurringOpenTemplate,
} from '../../../agent-tools/viewTypes';
import { focusAfter } from '../lib/focusHeading';
import { amt, day, num, today, when } from '../lib/format';
import { byWhy, mayBeFiled, MIN_WHY, templateLine } from '../lib/recurringOpen';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  value: RecurringOpenTemplate;
  /** Unique on the page. */
  id: string;
  /** The owner and named approvers answer; a viewer reads. */
  canAnswer: boolean;
}>();
const emit = defineEmits<{ (e: 'answered'): void }>();

const groups = computed(() => byWhy(props.value, t, day));
const each = computed(() => {
  const { each: e, documentType } = props.value;
  return (
    e &&
    t(
      documentType === 'JournalEntry'
        ? 'recurringOpen.eachEntry'
        : 'recurringOpen.each',
      { amount: amt(e.amount, e.currency) }
    )
  );
});
/**
 * Of several none is chosen at first: an answer closes a period for good, so
 * a person points at each (finance-architect, Product/UX). One needs no choice.
 */
const picked = ref(new Set<string>());
const chosen = computed(() =>
  props.value.open
    .map((o) => o.period)
    .filter((p, _, all) => all.length === 1 || picked.value.has(p))
);
function choose(period: string, on: boolean) {
  const next = new Set(picked.value);
  if (on) next.add(period);
  else next.delete(period);
  picked.value = next;
}
function chooseAll() {
  picked.value = new Set(props.value.open.map((o) => o.period));
  void focusAfter(`#${props.id}-elsewhere`);
}

const how = ref<'elsewhere' | 'notNeeded' | null>(null);
const document = ref('');
const why = ref('');
const tooShort = ref(false);
const sending = ref(false);
const error = ref('');
function start(as: 'elsewhere' | 'notNeeded') {
  how.value = as;
  why.value = '';
  tooShort.value = false;
  error.value = '';
  const only = props.value.open.find((o) => o.period === chosen.value[0]);
  document.value =
    chosen.value.length === 1 && only?.maybe.length === 1
      ? only.maybe[0].name
      : '';
  void focusAfter(
    as === 'notNeeded'
      ? `#${props.id}-why`
      : chosen.value.length === 1
      ? `#${props.id}-document`
      : `#${props.id}-save`
  );
}
function stop() {
  const was = how.value;
  how.value = null;
  void focusAfter(`#${props.id}-${was ?? ''}`);
}

type Body = Omit<
  Parameters<typeof api.recurringPeriodAnswer>[1],
  'template' | 'approverId' | 'approverKind'
>;
async function send(body: Body) {
  if (sending.value) return;
  sending.value = true;
  error.value = '';
  try {
    await api.recurringPeriodAnswer(token(), {
      template: props.value.template,
      ...body,
      approverId: session.name.trim(),
      approverKind: 'human',
    });
    how.value = null;
    picked.value = new Set();
    emit('answered');
  } catch (err) {
    error.value = handleError(err);
    void focusAfter(`#${props.id}-error`);
  } finally {
    sending.value = false;
  }
}
function save() {
  tooShort.value =
    how.value === 'notNeeded' && why.value.trim().length < MIN_WHY;
  if (tooShort.value) return void focusAfter(`#${props.id}-why`);
  const doc = chosen.value.length === 1 ? document.value.trim() : '';
  void send({
    periods: chosen.value,
    answer: 'dismissed',
    how: how.value!,
    ...(how.value === 'elsewhere' && doc ? { document: doc } : {}),
    ...(how.value === 'notNeeded' ? { note: why.value.trim() } : {}),
  });
}
const takeBack = (a: RecurringAnswerView) =>
  send({
    answer: 'undone',
    ...(a.period ? { periods: [a.period] } : { stopped: a.auditRecord! }),
  });
const saidOf = (a: RecurringAnswerView) =>
  [
    a.period ? day(a.period) : '',
    t(`recurringOpen.${a.how ?? 'right'}`),
    a.document ?? (a.how === 'notNeeded' ? a.note : ''),
  ]
    .filter(Boolean)
    .join(' · ');
</script>

<template>
  <Card class="space-y-3 p-4" data-test="recurring-open-card">
    <div v-if="value.open.length || value.stopped">
      <h2 :id="id" tabindex="-1" class="break-words font-semibold">
        {{ templateLine(value, t, day, num) }}
      </h2>
      <p class="break-words text-sm text-text-muted">
        {{ t('recurringOpen.from', { template: value.template })
        }}<template v-if="each">, {{ each }}</template>
      </p>
    </div>
    <h2 v-else :id="id" tabindex="-1" class="break-words font-semibold">
      {{ value.template }}
    </h2>
    <p v-if="value.open.length && value.isOwed" data-test="recurring-open-owed">
      {{ t('recurringOpen.owed') }}
    </p>
    <section
      v-for="g in groups"
      :key="g.key"
      class="space-y-2"
      data-test="recurring-open-why"
    >
      <p class="break-words">{{ g.words }}</p>
      <ul class="space-y-1">
        <li v-for="p in g.periods" :key="p.period" class="break-words">
          <label class="inline-flex items-center gap-2">
            <input
              v-if="canAnswer && value.open.length > 1"
              type="checkbox"
              :checked="picked.has(p.period)"
              :disabled="sending"
              :aria-label="t('recurringOpen.choose', { day: day(p.period) })"
              data-test="recurring-open-choose"
              @change="
                choose(p.period, ($event.target as HTMLInputElement).checked)
              "
            />
            <span>{{ day(p.period) }}</span>
          </label>
          <router-link
            v-if="p.document && p.why !== 'discarded'"
            :to="{
              name: 'document',
              params: { schemaName: value.documentType, name: p.document },
            }"
            class="link ml-2"
            >{{ p.document }}</router-link
          >
          <span
            v-for="m in p.maybe.slice(0, 3)"
            :key="m.name"
            class="block text-sm"
            :class="canAnswer && value.open.length > 1 ? 'ml-6' : ''"
            data-test="recurring-open-maybe"
            >{{
              t('recurringOpen.maybe', { doc: m.name, date: day(m.date) })
            }}</span
          >
        </li>
      </ul>
    </section>
    <p v-if="mayBeFiled(value, today())" data-test="recurring-open-filed">
      {{ t('recurringOpen.filed') }}
    </p>
    <div v-if="canAnswer && value.open.length" class="space-y-3">
      <div
        v-if="value.open.length > 1"
        class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
      >
        <p aria-live="polite" data-test="recurring-open-chosen">
          {{
            chosen.length
              ? t('recurringOpen.chosen', { n: num(chosen.length) })
              : t('recurringOpen.chooseFirst')
          }}
        </p>
        <Button
          v-if="chosen.length < value.open.length"
          variant="outline"
          size="sm"
          :disabled="sending"
          data-test="recurring-open-all"
          @click="chooseAll"
          >{{ t('recurringOpen.chooseAll') }}</Button
        >
      </div>
      <div v-if="!how" class="flex flex-wrap gap-2">
        <Button
          v-for="as in ['elsewhere', 'notNeeded'] as const"
          :id="`${id}-${as}`"
          :key="as"
          variant="outline"
          :disabled="!chosen.length || sending"
          :data-test="`recurring-open-${as}`"
          @click="start(as)"
          >{{ t(`recurringOpen.${as}`) }}</Button
        >
      </div>
      <form v-else class="space-y-2" @submit.prevent="save">
        <p class="font-medium">{{ t(`recurringOpen.${how}`) }}</p>
        <template v-if="how === 'notNeeded'">
          <Label :for="`${id}-why`">{{ t('recurringOpen.why') }}</Label>
          <Textarea
            :id="`${id}-why`"
            v-model="why"
            rows="2"
            maxlength="2000"
            :aria-invalid="tooShort ? 'true' : undefined"
            data-test="recurring-open-reason"
          />
          <FieldError v-if="tooShort" :field="`${id}-why`">{{
            t('recurringOpen.whyShort', { n: num(MIN_WHY) })
          }}</FieldError>
        </template>
        <template v-else-if="chosen.length === 1">
          <Label :for="`${id}-document`">{{
            t('recurringOpen.document')
          }}</Label>
          <Input
            :id="`${id}-document`"
            v-model="document"
            maxlength="140"
            data-test="recurring-open-document"
          />
        </template>
        <div class="flex flex-wrap gap-2">
          <Button
            :id="`${id}-save`"
            type="submit"
            :loading="sending"
            :disabled="!chosen.length"
            data-test="recurring-open-save"
            >{{ t('recurringOpen.save') }}</Button
          >
          <Button variant="outline" :disabled="sending" @click="stop">{{
            t('recurringOpen.cancel')
          }}</Button>
        </div>
      </form>
    </div>
    <div
      v-if="value.stopped"
      class="space-y-2"
      data-test="recurring-open-ended"
    >
      <p class="break-words">
        {{
          t(`recurringOpen.${value.stopped.how}`, {
            when: day(value.stopped.day),
            last: value.stopped.lastDate ? day(value.stopped.lastDate) : '',
            reason: value.stopped.reason ?? '',
          })
        }}
      </p>
      <p data-test="recurring-open-if-not">
        {{
          t(
            value.stopped.how === 'switchedOff'
              ? 'recurringOpen.ifNotOff'
              : 'recurringOpen.ifNotEnded'
          )
        }}
      </p>
      <Button
        v-if="canAnswer"
        variant="outline"
        :disabled="sending"
        data-test="recurring-open-right"
        @click="
          send({ stopped: value.stopped.auditRecord, answer: 'dismissed' })
        "
        >{{ t('recurringOpen.right') }}</Button
      >
    </div>
    <Notice
      v-if="error"
      :id="`${id}-error`"
      tabindex="-1"
      level="attention"
      data-test="recurring-open-error"
      >{{ error }}</Notice
    >
    <details v-if="value.answered.length" data-test="recurring-open-answered">
      <summary class="cursor-pointer">
        {{ t('recurringOpen.answered', { n: num(value.answered.length) }) }}
      </summary>
      <ul class="mt-2 space-y-2">
        <li
          v-for="a in value.answered"
          :key="a.period ?? a.auditRecord ?? a.at"
          class="break-words text-sm"
        >
          {{ saidOf(a) }}
          <span class="block text-text-muted">{{
            t('recurringOpen.answeredBy', { by: a.by, when: when(a.at) })
          }}</span>
          <Button
            v-if="canAnswer"
            variant="outline"
            size="sm"
            :disabled="sending"
            data-test="recurring-open-back"
            @click="takeBack(a)"
            >{{ t('recurringOpen.takeBack') }}</Button
          >
        </li>
      </ul>
    </details>
  </Card>
</template>
