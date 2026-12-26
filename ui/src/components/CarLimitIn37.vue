<script setup lang="ts">
/**
 * Issue 381: whether a filed return has in its [37] what the answer about a
 * car left for it. Asked before the answer is changed or taken back, once that
 * return can be filed and nobody marked it: only the owner knows.
 */
import { computed, ref } from 'vue';
import { periodName, type CarIn37, type CarLimitBill } from '../lib/carLimit';
import { amt } from '../lib/format';
import { session, t } from '../lib/session';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  bill: CarLimitBill;
  /** Undefined: not said, or without the return. */
  modelValue: CarIn37;
  /** Saved without a choice. */
  missing: boolean;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: CarIn37): void }>();

const name = (p: string) => periodName(p, session.lang, t);
const id = (part: string) =>
  ['car-limit', props.bill.bill, 'in37', part].join('-');
const said = ref<'no' | 'yes' | null>(
  props.modelValue === undefined ? null : props.modelValue ? 'yes' : 'no'
);
const question = computed(() => {
  const { period, amount } = props.bill.unsaid37!;
  return t('carLimit.in37Filed', {
    amount: amt(amount, 'VND'),
    period: name(period),
  });
});
function say(v: 'no' | 'yes') {
  said.value = v;
  emit('update:modelValue', v === 'no' ? null : undefined);
}
</script>

<template>
  <fieldset class="space-y-2" data-test="car-limit-in37">
    <legend class="font-medium break-words">{{ question }}</legend>
    <label
      v-for="v in (['no', 'yes'] as const)"
      :key="v"
      class="radio break-words"
    >
      <input
        type="radio"
        :name="id('said')"
        :value="v"
        :checked="said === v"
        :aria-invalid="missing && !said ? 'true' : undefined"
        autocomplete="off"
        data-test="car-limit-in37-answer"
        @change="say(v)"
      />
      <span class="min-w-0 flex-1">{{ t(`carLimit.in37Filed.${v}`) }}</span>
    </label>
    <FieldError v-if="missing && !said" field="vatCarLimit">{{
      t('carLimit.answerNeeded')
    }}</FieldError>
    <div v-if="said === 'yes'" class="space-y-1 pl-6">
      <Label :for="id('which')">{{ t('carLimit.enteredIn') }}</Label>
      <Select
        :id="id('which')"
        :model-value="modelValue ?? ''"
        :aria-invalid="missing && !modelValue ? 'true' : undefined"
        data-test="car-limit-in37-which"
        @update:model-value="(v) => emit('update:modelValue', v)"
      >
        <option value="" disabled>{{ t('carLimit.chooseReturn') }}</option>
        <option v-for="p in bill.later" :key="p" :value="p">
          {{ name(p) }}
        </option>
      </Select>
      <FieldError v-if="missing && !modelValue" field="vatCarLimit">{{
        t('carLimit.chooseReturn')
      }}</FieldError>
    </div>
  </fieldset>
</template>
