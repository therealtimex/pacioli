<script setup lang="ts">
/**
 * Issue 381: what the owner is asked after the answer about a car: how the
 * accountant shares an amount between two returns (`split`), in which return's
 * [37] it was filed (`entered`), or what a later debit note left of the price
 * (`note`). Each is one save; the server checks it again.
 */
import { computed, nextTick, ref } from 'vue';
import {
  asAmount,
  periodName,
  wholeDong,
  type CarLimitBill,
  type CarLimitBody,
} from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { amt } from '../lib/format';
import { parseDong } from '../lib/householdTax';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  bill: CarLimitBill;
  step: 'split' | 'entered' | 'note';
  /** The return on the page: a debit note is on it. */
  period: string;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const money = (v: string) => amt(v, 'VND');
const id = (...parts: (string | number)[]) =>
  ['car-limit', props.bill.bill, props.step, ...parts].join('-');
const name = (p: string) => periodName(p, session.lang, t);
const car = computed(() => props.bill.car!);

const open = computed(() => wholeDong(car.value.open ?? '0'));
/** `split`: what belongs in the bill's own return. */
const here = ref('');
/** Never chosen for them: it says what a filed return has. */
const which = ref('');
/** `note`: the cars with the limit, in the answer's order. */
const cars = computed(() =>
  car.value.cars.map((c, i) => ({ ...c, i })).filter((c) => c.answer === 'limited')
);
const left = ref<string[]>(car.value.cars.map(() => ''));
const tried = ref(false);
const saving = ref(false);
const error = ref('');

const hereWrong = computed(() => {
  const v = here.value.trim() ? parseDong(here.value) : null;
  if (v === null) return t('householdTax.amountBad');
  return v > open.value
    ? t('carLimit.splitTooMuch', { amount: money(car.value.open!) })
    : '';
});
const later = computed(() =>
  hereWrong.value ? null : open.value - parseDong(here.value)!
);
const before = (i: number) => {
  const c = car.value.cars[i];
  return wholeDong(c.left ?? c.price);
};
const leftWrong = (i: number) => {
  const v = left.value[i].trim() ? parseDong(left.value[i]) : null;
  if (v === null) return t('householdTax.amountBad');
  return v > before(i) ? t('carLimit.leftTooMuch') : '';
};
const asksWhich = computed(
  () => props.step === 'entered' || (props.step === 'split' && !!later.value)
);
const wrong = computed(
  () =>
    (props.step === 'split' && !!hereWrong.value) ||
    (props.step === 'note' && cars.value.some((c) => leftWrong(c.i))) ||
    (asksWhich.value && !which.value)
);
const body = (): Partial<CarLimitBody> => {
  if (props.step === 'entered') return { enteredIn: which.value };
  if (props.step === 'note')
    return {
      period: props.period,
      afterNote: {
        left: car.value.cars.map((c, i) =>
          asAmount(
            c.answer === 'limited' ? parseDong(left.value[i])! : before(i)
          )
        ),
      },
    };
  return {
    split: {
      here: asAmount(parseDong(here.value)!),
      later: asAmount(later.value!),
      ...(later.value ? { laterPeriod: which.value } : {}),
    },
  };
};
async function save() {
  if (saving.value) return;
  tried.value = true;
  error.value = '';
  if (wrong.value) {
    await nextTick();
    if (typeof document !== 'undefined')
      document
        .getElementById(id('form'))
        ?.querySelector<HTMLElement>('[aria-invalid=true]')
        ?.focus();
    return;
  }
  saving.value = true;
  try {
    await api.setApprovalSettings(token(), {
      vatCarLimit: {
        bill: props.bill.bill,
        period: props.bill.period,
        ...body(),
      },
      ...ownerAct(session.name, t('carLimit.reason')),
    });
    emit('saved');
  } catch (err) {
    error.value = handleError(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form
    :id="id('form')"
    class="space-y-3"
    novalidate
    :data-test="`car-limit-${step}`"
    @submit.prevent="save"
  >
    <template v-if="step === 'split'">
      <div class="space-y-1">
        <Label :for="id('here')">{{
          t('carLimit.splitHere', { period: name(bill.period) })
        }}</Label>
        <Input
          :id="id('here')"
          v-model="here"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="tried && hereWrong ? 'true' : undefined"
          data-test="car-limit-split-here"
        />
        <FieldError v-if="tried && hereWrong" field="vatCarLimit">{{
          hereWrong
        }}</FieldError>
      </div>
      <p
        v-if="here.trim() && later !== null"
        class="text-sm tabular-nums"
        role="status"
        data-test="car-limit-split-later"
      >
        {{ t('carLimit.splitLater', { amount: money(asAmount(later)) }) }}
      </p>
    </template>
    <template v-if="step === 'note'">
      <div v-for="c in cars" :key="c.i" class="space-y-1">
        <Label :for="id(c.i)">{{
          t('carLimit.leftAfterNote', { price: money(asAmount(before(c.i))) })
        }}</Label>
        <Input
          :id="id(c.i)"
          v-model="left[c.i]"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="tried && leftWrong(c.i) ? 'true' : undefined"
          data-test="car-limit-note-left"
        />
        <FieldError v-if="tried && leftWrong(c.i)" field="vatCarLimit">{{
          leftWrong(c.i)
        }}</FieldError>
      </div>
    </template>
    <div v-if="asksWhich" class="space-y-1">
      <Label :for="id('which')">{{
        t(step === 'entered' ? 'carLimit.enteredIn' : 'carLimit.splitWhich')
      }}</Label>
      <Select
        :id="id('which')"
        :model-value="which"
        :aria-invalid="tried && !which ? 'true' : undefined"
        data-test="car-limit-which"
        @update:model-value="(v) => (which = v)"
      >
        <option value="" disabled>{{ t('carLimit.chooseReturn') }}</option>
        <option v-for="p in bill.later" :key="p" :value="p">
          {{ name(p) }}
        </option>
      </Select>
      <FieldError v-if="tried && !which" field="vatCarLimit">{{
        t('carLimit.chooseReturn')
      }}</FieldError>
    </div>
    <Alert v-if="error" tone="error" data-test="car-limit-error">{{
      error
    }}</Alert>
    <Button
      type="submit"
      size="sm"
      :loading="saving"
      data-test="car-limit-follow-save"
      >{{ t('carLimit.save') }}</Button
    >
  </form>
</template>
