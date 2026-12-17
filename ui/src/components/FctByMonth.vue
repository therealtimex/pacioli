<script setup lang="ts">
/**
 * issue 109 (task vn11; Product/UX vn11 ask 7, S3-1, and the lead): how the
 * company declares its contractor tax, under the contractor tax return. For
 * each payment unless the owner says it registered to declare by month, and
 * then in which months: everyone who reads the page sees them.
 *
 * The owner's only (`fctDeclareByMonth` on POST /api/approvals/settings,
 * agent-tools/fctDeclareByMonth.ts). The whole answer is sent: a wrong month
 * is corrected in place, and starting again adds a stretch, so the earlier
 * one keeps its dates. It moves due dates, never a figure.
 */
import { computed, nextTick, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ApiError } from '../lib/api';
import { NO_REASON_GIVEN, runWords } from '../lib/fctTerms';
import {
  BY_MONTH_ID,
  byMonthBody,
  byMonthIssue,
  byMonthMonths,
  step,
  type ByMonth,
} from '../lib/fctReturn';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  value: ByMonth;
  owner: boolean;
  /** The company's today, YYYY-MM-DD. */
  today: string;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const ID = 'fct-by-month';
const name = (m: string) => {
  const words = runWords({ from: m, to: m }, session.lang, t);
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const inWords = (m: string) => runWords({ from: m, to: m }, session.lang, t);
/** The stretches, the last month of each in words, not the month after it. */
const stretches = computed(() =>
  props.value.periods.map((p) =>
    p.stop
      ? runWords({ from: p.from, to: step(p.stop, -1) }, session.lang, t)
      : t('fctReturn.byMonth.since', { month: inWords(p.from) })
  )
);

const open = ref(false);
const sending = ref(false);
const notice = ref('');
const error = ref('');
const issue = ref<{ row: number; key: string } | null>(null);
const rows = ref<{ from: string; stop: string }[]>([]);
const months = computed(() => byMonthMonths(props.today));

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
async function start() {
  notice.value = '';
  error.value = '';
  issue.value = null;
  rows.value = props.value.periods.map((p) => ({
    from: p.from,
    stop: p.stop ?? '',
  }));
  // The first time, straight to the months (ask 9, S4-2).
  if (!rows.value.length) rows.value.push({ from: '', stop: '' });
  open.value = true;
  await focus(`${ID}-from-0`);
}
/** It can start again only once it has stopped (ask 9, S3-2). */
const canAdd = computed(
  () => !rows.value.length || !!rows.value[rows.value.length - 1].stop
);
async function add() {
  rows.value.push({ from: '', stop: '' });
  await focus(`${ID}-from-${rows.value.length - 1}`);
}
async function remove(i: number) {
  rows.value.splice(i, 1);
  issue.value = null;
  await focus(
    canAdd.value ? `${ID}-add` : `${ID}-from-${rows.value.length - 1}`
  );
}
async function close() {
  open.value = false;
  await focus(`${ID}-change`);
}
async function save() {
  if (sending.value) return;
  error.value = '';
  issue.value = byMonthIssue(rows.value);
  if (issue.value) return focus(`${ID}-from-${issue.value.row}`);
  sending.value = true;
  let failed = false;
  try {
    const out = await api.setApprovalSettings(token(), {
      fctDeclareByMonth: { periods: byMonthBody(rows.value) },
      ...ownerAct(session.name, NO_REASON_GIVEN),
    });
    const r = out.fctDeclareByMonthRequest;
    notice.value = r?.changed
      ? t('fctReturn.byMonth.saved', { id: r.actionId ?? '' })
      : t('fctReturn.byMonth.same');
    open.value = false;
    if (r?.changed) emit('saved');
    await focus(`${ID}-notice`);
  } catch (err) {
    const m = /periods\[(\d+)\]/.exec(
      String(
        (err instanceof ApiError &&
          (err.details as { field?: string } | undefined)?.field) ||
          ''
      )
    );
    if (m) {
      issue.value = { row: Number(m[1]), key: 'fctReturn.byMonth.r.months' };
      await focus(`${ID}-from-${m[1]}`);
    } else {
      error.value = handleError(err);
      failed = true;
    }
  } finally {
    sending.value = false;
  }
  if (failed) await focus(`${ID}-save`);
}
</script>

<template>
  <section
    class="space-y-2"
    :aria-labelledby="BY_MONTH_ID"
    data-test="fct-by-month"
  >
    <h2 :id="BY_MONTH_ID" tabindex="-1" class="text-lg font-semibold">
      {{ t('fctReturn.byMonth.title') }}
    </h2>
    <Alert
      v-if="notice"
      :id="`${ID}-notice`"
      tone="ok"
      tabindex="-1"
      data-test="fct-by-month-notice"
      >{{ notice }}</Alert
    >
    <p v-if="!stretches.length" data-test="fct-by-month-now">
      {{ t('fctReturn.byMonth.each') }}
    </p>
    <div v-else data-test="fct-by-month-now">
      <p>{{ t('fctReturn.byMonth.in') }}</p>
      <ul class="list-disc pl-5">
        <li v-for="w in stretches" :key="w">{{ w }}</li>
      </ul>
      <p class="text-sm text-text-muted">
        {{ t('fctReturn.byMonth.others') }}
      </p>
    </div>
    <Button
      v-if="owner && !open"
      :id="`${ID}-change`"
      variant="outline"
      size="sm"
      :aria-label="t('fctReturn.byMonth.changeFor')"
      data-test="fct-by-month-change"
      @click="start"
      >{{ t('fctTerms.change') }}</Button
    >
    <form
      v-if="owner && open"
      class="space-y-3"
      novalidate
      :aria-labelledby="BY_MONTH_ID"
      data-test="fct-by-month-form"
      @submit.prevent="save"
      @keydown.esc.prevent="close"
    >
      <p class="text-sm">{{ t('fctReturn.byMonth.help') }}</p>
      <p v-if="!rows.length" class="text-sm" data-test="fct-by-month-none">
        {{ t('fctReturn.byMonth.none') }}
      </p>
      <fieldset
        v-for="(r, i) in rows"
        :key="i"
        class="space-y-2"
        :data-test="`fct-by-month-row-${i}`"
      >
        <legend class="sr-only">
          {{ t('fctReturn.byMonth.row', { n: String(i + 1) }) }}
        </legend>
        <div class="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div class="space-y-1">
            <Label :for="`${ID}-from-${i}`">{{
              t('fctReturn.byMonth.from')
            }}</Label>
            <Select
              :id="`${ID}-from-${i}`"
              v-model="r.from"
              class="w-full"
              :aria-invalid="issue?.row === i ? true : undefined"
              :aria-describedby="
                issue?.row === i ? `${ID}-issue-${i}` : undefined
              "
              :data-test="`fct-by-month-from-${i}`"
            >
              <option value="">{{ t('fctReturn.byMonth.pick') }}</option>
              <option v-for="m in months" :key="m" :value="m">
                {{ name(m) }}
              </option>
            </Select>
          </div>
          <div class="space-y-1">
            <Label :for="`${ID}-stop-${i}`">{{
              t('fctReturn.byMonth.stop')
            }}</Label>
            <Select
              :id="`${ID}-stop-${i}`"
              v-model="r.stop"
              class="w-full"
              :data-test="`fct-by-month-stop-${i}`"
            >
              <option value="">{{ t('fctReturn.byMonth.still') }}</option>
              <option
                v-for="m in months.slice(0, -1)"
                :key="m"
                :value="step(m, 1)"
              >
                {{ name(m) }}
              </option>
            </Select>
          </div>
          <Button
            type="button"
            variant="outline"
            :aria-label="t('fctReturn.byMonth.removeFor', { n: String(i + 1) })"
            :data-test="`fct-by-month-remove-${i}`"
            @click="remove(i)"
            >{{ t('fctReturn.byMonth.remove') }}</Button
          >
        </div>
        <FieldError
          v-if="issue?.row === i"
          :id="`${ID}-issue-${i}`"
          :field="`periods-${i}`"
          data-test="fct-by-month-issue"
          >{{ t(issue.key) }}</FieldError
        >
      </fieldset>
      <Button
        v-if="canAdd"
        :id="`${ID}-add`"
        type="button"
        variant="outline"
        size="sm"
        data-test="fct-by-month-add"
        @click="add"
        >{{
          t(rows.length ? 'fctReturn.byMonth.again' : 'fctReturn.byMonth.add')
        }}</Button
      >
      <Alert v-if="error" tone="error" data-test="fct-by-month-error">{{
        error
      }}</Alert>
      <div class="flex flex-col gap-2 sm:flex-row">
        <Button
          :id="`${ID}-save`"
          type="submit"
          variant="outline"
          class="w-full sm:w-auto"
          :loading="sending"
          data-test="fct-by-month-save"
          >{{ t('fctTerms.f.save') }}</Button
        >
        <Button
          type="button"
          variant="outline"
          class="w-full sm:w-auto"
          :disabled="sending"
          data-test="fct-by-month-cancel"
          @click="close"
          >{{ t('fctTerms.f.cancel') }}</Button
        >
      </div>
    </form>
  </section>
</template>
