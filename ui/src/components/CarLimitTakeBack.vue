<script setup lang="ts">
/**
 * Issue 381: before the answer about a car is taken back: what that changes,
 * and, once the period is over, whether a filed return has it already. If one
 * has, the answer stays (agent-tools/carLimitOwner.ts refuses it as well).
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import {
  asAmount,
  inFiled,
  periodName,
  type CarFiled,
  type CarLimitBill,
} from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { amt } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import CarLimitFiled from './CarLimitFiled.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';

const props = defineProps<{ bill: CarLimitBill }>();
const emit = defineEmits<{ (e: 'saved'): void; (e: 'cancel'): void }>();

const filed = ref<CarFiled | null>(null);
const tried = ref(false);
const saving = ref(false);
const error = ref('');
const formId = ['car-limit', props.bill.bill, 'take-back'].join('-');

const before = computed(() => inFiled(props.bill));
const asks = computed(() => props.bill.ended && before.value.off > 0n);
const stays = computed(() => asks.value && filed.value === 'declared');

async function focusFirst(selector: string) {
  await nextTick();
  if (typeof document === 'undefined') return;
  document
    .getElementById(formId)
    ?.querySelector<HTMLElement>(selector)
    ?.focus();
}
async function save() {
  if (saving.value || stays.value) return;
  tried.value = true;
  error.value = '';
  if (asks.value && !filed.value) {
    await focusFirst('[aria-invalid=true]');
    return;
  }
  saving.value = true;
  try {
    await api.setApprovalSettings(token(), {
      vatCarLimit: {
        bill: props.bill.bill,
        period: props.bill.period,
        cars: null,
        ...(asks.value ? { declared: false } : {}),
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
onMounted(() => focusFirst('input, button'));
</script>

<template>
  <form
    :id="formId"
    class="space-y-4"
    novalidate
    data-test="car-limit-take-back-form"
    @submit.prevent="save"
  >
    <p class="text-sm break-words">
      {{
        t('carLimit.takeBackAsk', {
          bill: bill.bill,
          period: periodName(bill.period, session.lang, t),
        })
      }}
    </p>
    <CarLimitFiled
      v-if="asks"
      v-model="filed"
      :bill="bill"
      :missing="tried && !filed"
    />
    <Alert v-if="stays" tone="warn" data-test="car-limit-stays">{{
      t('carLimit.stays', { amount: amt(asAmount(before.off), 'VND') })
    }}</Alert>
    <Alert v-if="error" tone="error" data-test="car-limit-error">{{
      error
    }}</Alert>
    <div class="flex flex-wrap gap-2">
      <Button
        v-if="!stays"
        type="submit"
        :loading="saving"
        data-test="car-limit-take-back-save"
        >{{ t('carLimit.takeBack') }}</Button
      >
      <Button
        type="button"
        variant="outline"
        data-test="car-limit-take-back-cancel"
        @click="emit('cancel')"
        >{{ t(stays ? 'carLimit.keep' : 'householdTax.cancel') }}</Button
      >
    </div>
  </form>
</template>
