<script setup lang="ts">
/**
 * task u104 (issue 104 P6, on P4's rule; words W8; Product/UX
 * PRODUCTUX-1): the association's late-fee rule in Settings, Association,
 * the owner's (POST /api/approvals/settings `lateFeeRule`, recorded as
 * set_late_fee_rule with a reason; null clears it).
 *
 * - The saved rule in words, and W8's note, always (Q4: the line says
 *   what's in force, not what's being typed).
 * - Its own done and refused messages, above its fields, taking focus;
 *   each field's error at the field (S3-3).
 * - No item posting to 4200: no fields, only the way to get one; Clear
 *   stays while a rule exists (S3-4).
 */
import { computed, ref, watch } from 'vue';
import type { AssociationSettings, LateFeeRuleInput } from '../lib/api';
import { lateFeeWords } from '../lib/association';
import { ownerAct } from '../lib/companies';
import { amt, num } from '../lib/format';
import { focusAfter } from '../lib/focusHeading';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{ association: AssociationSettings }>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const money = (v: string) => amt(v);
const rule = computed(() => props.association.lateFeeRule ?? null);
const items = computed(() => props.association.lateFeeItems ?? []);
const note = computed(() => t('lateFee.note'));
const ruleWords = computed(() =>
  rule.value ? lateFeeWords(rule.value, t, tn, money, num) : t('lateFee.none')
);

type Form = {
  graceDays: string;
  amount: string;
  percent: string;
  minimumOverdue: string;
  item: string;
};
const fromRule = (): Form => ({
  graceDays: String(rule.value?.graceDays ?? 0),
  amount: rule.value?.amount ?? '',
  percent: rule.value?.percent ?? '',
  minimumOverdue: rule.value?.minimumOverdue ?? '',
  item: rule.value?.item ?? (items.value.length === 1 ? items.value[0] : ''),
});
const form = ref<Form>(fromRule());
watch(rule, () => (form.value = fromRule()));
const reason = ref('');
const tried = ref(false);
const saving = ref(false);
const done = ref('');
const refused = ref('');

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const PERCENT = /^\d{1,3}(\.\d{1,4})?$/;
const trimmed = computed(() => ({
  graceDays: form.value.graceDays.trim(),
  amount: form.value.amount.trim(),
  percent: form.value.percent.trim(),
  minimumOverdue: form.value.minimumOverdue.trim(),
  item: form.value.item,
}));
/** Each field's error key, as the server would refuse it. */
const errors = computed(() => {
  const f = trimmed.value;
  const out: Partial<Record<keyof Form, string>> = {};
  if (!/^\d{1,3}$/.test(f.graceDays) || Number(f.graceDays) > 365)
    out.graceDays = 'lateFee.err.grace';
  if (f.amount && !MONEY.test(f.amount)) out.amount = 'lateFee.err.amount';
  if (
    f.percent &&
    (!PERCENT.test(f.percent) ||
      Number(f.percent) > 100 ||
      Number(f.percent) <= 0)
  )
    out.percent = 'lateFee.err.percent';
  if (f.minimumOverdue && !MONEY.test(f.minimumOverdue))
    out.minimumOverdue = 'lateFee.err.amount';
  const noAmount = !f.amount || Number(f.amount) === 0;
  const noPercent = !f.percent || Number(f.percent) === 0;
  if (noAmount && noPercent && !out.amount && !out.percent)
    out.amount = 'lateFee.err.fee';
  if (!f.item) out.item = 'lateFee.err.item';
  return out;
});
const ORDER: (keyof Form)[] = [
  'graceDays',
  'amount',
  'percent',
  'minimumOverdue',
  'item',
];
const ID: Record<keyof Form, string> = {
  graceDays: 'late-fee-grace',
  amount: 'late-fee-amount',
  percent: 'late-fee-percent',
  minimumOverdue: 'late-fee-minimum',
  item: 'late-fee-item',
};
const input = computed<LateFeeRuleInput>(() => {
  const f = trimmed.value;
  const opt = (v: string) => (v && Number(v) !== 0 ? v : null);
  return {
    graceDays: Number(f.graceDays),
    amount: opt(f.amount),
    percent: opt(f.percent),
    minimumOverdue: opt(f.minimumOverdue),
    item: f.item,
  };
});
/** Save stays off until something differs from the saved rule (S4). */
const changes = computed(() => {
  const r = rule.value;
  const i = input.value;
  if (!r) return true;
  const same = (a: string | null, b: string | null) =>
    (a === null ? null : Number(a)) === (b === null ? null : Number(b));
  return !(
    r.graceDays === i.graceDays &&
    same(r.amount, i.amount) &&
    same(r.percent, i.percent) &&
    same(r.minimumOverdue, i.minimumOverdue) &&
    r.item === i.item
  );
});
const shown = (k: keyof Form) => tried.value && !!errors.value[k];
const needReason = computed(() => tried.value && !reason.value.trim());

async function send(body: LateFeeRuleInput | null) {
  saving.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      lateFeeRule: body,
      ...ownerAct(session.name, reason.value),
    });
    const changed = out.lateFeeRuleRequest?.changed ?? out.changed;
    done.value = !body
      ? t('lateFee.cleared')
      : changed
      ? t('lateFee.done', {
          rule: lateFeeWords(body, t, tn, money, num),
        })
      : t('lateFee.done', { rule: ruleWords.value });
    reason.value = '';
    tried.value = false;
    emit('saved');
    await focusAfter('[data-test="late-fee-done"]');
  } catch (err) {
    refused.value = handleError(err);
    await focusAfter('[data-test="late-fee-refused"]');
  } finally {
    saving.value = false;
  }
}

async function save() {
  tried.value = true;
  done.value = '';
  refused.value = '';
  const first = ORDER.find((k) => errors.value[k]);
  if (first) return focusAfter(`#${ID[first]}`);
  if (!reason.value.trim()) return focusAfter('#late-fee-reason');
  await send(input.value);
}
async function clear() {
  tried.value = true;
  done.value = '';
  refused.value = '';
  if (!reason.value.trim()) return focusAfter('#late-fee-reason');
  await send(null);
}
const described = (k: keyof Form, help?: string) =>
  [help, shown(k) ? `${ID[k]}-error` : ''].filter(Boolean).join(' ') ||
  undefined;
</script>

<template>
  <section
    class="space-y-3"
    aria-labelledby="late-fee-heading"
    data-test="late-fee"
  >
    <h3 id="late-fee-heading" class="font-semibold">
      {{ t('lateFee.title') }}
    </h3>
    <Alert v-if="done" tone="ok" tabindex="-1" data-test="late-fee-done">{{
      done
    }}</Alert>
    <Alert
      v-if="refused"
      tone="error"
      tabindex="-1"
      data-test="late-fee-refused"
      >{{ refused }}</Alert
    >
    <p
      id="late-fee-rule"
      tabindex="-1"
      class="text-sm font-medium"
      data-test="late-fee-rule"
    >
      {{ ruleWords }}
    </p>
    <Alert tone="info" data-test="late-fee-note">{{ note }}</Alert>
    <p v-if="!items.length" class="text-sm" data-test="late-fee-no-item">
      {{ t('lateFee.noItem') }}
    </p>
    <form
      v-if="items.length || rule"
      class="space-y-3"
      novalidate
      aria-labelledby="late-fee-heading"
      data-test="late-fee-form"
      @submit.prevent="save"
    >
      <fieldset :disabled="saving" class="min-w-0 space-y-3">
        <template v-if="items.length">
          <div class="space-y-1">
            <Label :for="ID.graceDays">{{ t('lateFee.field.grace') }}</Label>
            <Input
              :id="ID.graceDays"
              v-model="form.graceDays"
              inputmode="numeric"
              class="tnum w-24"
              :aria-invalid="shown('graceDays') || undefined"
              :aria-describedby="described('graceDays')"
              data-test="late-fee-grace"
            />
            <FieldError
              v-if="shown('graceDays')"
              :id="`${ID.graceDays}-error`"
              field="lateFeeRule.graceDays"
              >{{ t(errors.graceDays!) }}</FieldError
            >
          </div>
          <div class="space-y-1">
            <Label :for="ID.amount">{{ t('lateFee.field.amount') }}</Label>
            <Input
              :id="ID.amount"
              v-model="form.amount"
              inputmode="decimal"
              class="tnum w-32"
              :aria-invalid="shown('amount') || undefined"
              :aria-describedby="described('amount', 'late-fee-amount-help')"
              data-test="late-fee-amount"
            />
            <HelpText id="late-fee-amount-help">{{
              t('lateFee.help.optional')
            }}</HelpText>
            <FieldError
              v-if="shown('amount')"
              :id="`${ID.amount}-error`"
              field="lateFeeRule.amount"
              >{{ t(errors.amount!) }}</FieldError
            >
          </div>
          <div class="space-y-1">
            <Label :for="ID.percent">{{ t('lateFee.field.percent') }}</Label>
            <div class="flex items-center gap-1">
              <Input
                :id="ID.percent"
                v-model="form.percent"
                inputmode="decimal"
                class="tnum w-24"
                :aria-invalid="shown('percent') || undefined"
                :aria-describedby="
                  described('percent', 'late-fee-percent-help')
                "
                data-test="late-fee-percent"
              />
              <span aria-hidden="true">%</span>
            </div>
            <HelpText id="late-fee-percent-help">{{
              t('lateFee.help.percent')
            }}</HelpText>
            <FieldError
              v-if="shown('percent')"
              :id="`${ID.percent}-error`"
              field="lateFeeRule.percent"
              >{{ t(errors.percent!) }}</FieldError
            >
          </div>
          <div class="space-y-1">
            <Label :for="ID.minimumOverdue">{{
              t('lateFee.field.minimum')
            }}</Label>
            <Input
              :id="ID.minimumOverdue"
              v-model="form.minimumOverdue"
              inputmode="decimal"
              class="tnum w-32"
              :aria-invalid="shown('minimumOverdue') || undefined"
              :aria-describedby="
                described('minimumOverdue', 'late-fee-minimum-help')
              "
              data-test="late-fee-minimum"
            />
            <HelpText id="late-fee-minimum-help">{{
              t('lateFee.help.optional')
            }}</HelpText>
            <FieldError
              v-if="shown('minimumOverdue')"
              :id="`${ID.minimumOverdue}-error`"
              field="lateFeeRule.minimumOverdue"
              >{{ t(errors.minimumOverdue!) }}</FieldError
            >
          </div>
          <div class="min-w-0 space-y-1 max-w-md">
            <Label :for="ID.item">{{ t('lateFee.field.item') }}</Label>
            <Select
              :id="ID.item"
              v-model="form.item"
              class="w-full max-w-full"
              :aria-invalid="shown('item') || undefined"
              :aria-describedby="described('item', 'late-fee-item-help')"
              data-test="late-fee-item"
            >
              <option value="" disabled>{{ t('lateFee.err.item') }}</option>
              <option v-for="i in items" :key="i" :value="i">{{ i }}</option>
            </Select>
            <HelpText id="late-fee-item-help">{{
              t('lateFee.help.item')
            }}</HelpText>
            <FieldError
              v-if="shown('item')"
              :id="`${ID.item}-error`"
              field="lateFeeRule.item"
              >{{ t(errors.item!) }}</FieldError
            >
          </div>
        </template>
        <div class="space-y-1">
          <Label for="late-fee-reason">{{ t('settings.reason') }}</Label>
          <Textarea
            id="late-fee-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            :aria-invalid="needReason || undefined"
            :aria-describedby="needReason ? 'late-fee-reason-error' : undefined"
            data-test="late-fee-reason"
          />
          <FieldError
            v-if="needReason"
            id="late-fee-reason-error"
            field="lateFeeReason"
            >{{ t('decide.needReason') }}</FieldError
          >
          <HelpText>{{
            t('settings.reasonHelp', { name: session.name })
          }}</HelpText>
        </div>
        <div class="flex flex-wrap gap-2">
          <Button
            v-if="items.length"
            type="submit"
            :disabled="saving || !changes"
            data-test="late-fee-save"
            >{{ t('lateFee.save') }}</Button
          >
          <Button
            v-if="rule"
            type="button"
            variant="outline"
            :disabled="saving"
            data-test="late-fee-clear"
            @click="clear"
            >{{ t('lateFee.clear') }}</Button
          >
        </div>
      </fieldset>
    </form>
  </section>
</template>
