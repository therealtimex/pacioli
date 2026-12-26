<script setup lang="ts">
/**
 * Issue 381: whether the return of a car's bill is filed, and with what in
 * [25]. An answer that took something off [25] can be older than the filed
 * return or younger, and only the owner knows whether a filed return has it:
 * that decides whether it can still be changed or taken back.
 */
import { computed } from 'vue';
import {
  asAmount,
  inFiled,
  periodName,
  type CarFiled,
  type CarLimitBill,
} from '../lib/carLimit';
import { amt } from '../lib/format';
import { session, t } from '../lib/session';
import FieldError from './ui/FieldError.vue';

const props = defineProps<{
  bill: CarLimitBill;
  modelValue: CarFiled | null;
  /** Saved without a choice. */
  missing: boolean;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: CarFiled): void }>();

const before = computed(() => inFiled(props.bill));
const options = computed((): { value: CarFiled; text: string }[] => {
  const amount = amt(asAmount(before.value.off), 'VND');
  return [
    { value: 'no', text: t('carLimit.filed.no') },
    ...(before.value.off
      ? [
          { value: 'yes' as const, text: t('carLimit.filed.all') },
          {
            value: 'declared' as const,
            text: t(
              before.value.late
                ? 'carLimit.filed.supplement'
                : 'carLimit.filed.less',
              { amount }
            ),
          },
        ]
      : [{ value: 'yes' as const, text: t('carLimit.filed.yes') }]),
  ];
});
const name = computed(() => ['car-limit', props.bill.bill, 'filed'].join('-'));
</script>

<template>
  <fieldset class="space-y-2" data-test="car-limit-filed">
    <legend class="font-medium">
      {{
        t(before.off ? 'carLimit.filedBefore' : 'carLimit.filed', {
          period: periodName(bill.period, session.lang, t),
        })
      }}
    </legend>
    <label v-for="o in options" :key="o.value" class="radio break-words">
      <input
        type="radio"
        :name="name"
        :value="o.value"
        :checked="modelValue === o.value"
        :aria-invalid="missing ? 'true' : undefined"
        autocomplete="off"
        data-test="car-limit-filed-answer"
        @change="emit('update:modelValue', o.value)"
      />
      <span class="min-w-0 flex-1">{{ o.text }}</span>
    </label>
    <FieldError v-if="missing" field="vatCarLimit">{{
      t('carLimit.answerNeeded')
    }}</FieldError>
  </fieldset>
</template>
