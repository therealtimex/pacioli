<script setup lang="ts">
/**
 * Issue 381: before the answer about a car is taken back: what that changes,
 * and, once a period is over, whether a filed return has it already. If one
 * has, the answer stays (agent-tools/carLimitOwner.ts refuses it as well).
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import {
  asAmount,
  inFiled,
  periodName,
  type CarFiled,
  type CarIn37,
  type CarLimitBill,
} from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import CarLimitFiled from './CarLimitFiled.vue';
import CarLimitIn37 from './CarLimitIn37.vue';
import CarLimitStays from './CarLimitStays.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';

const props = defineProps<{ bill: CarLimitBill }>();
const emit = defineEmits<{ (e: 'saved'): void; (e: 'cancel'): void }>();

const filed = ref<CarFiled | null>(null);
const in37 = ref<CarIn37>();
const tried = ref(false);
const saving = ref(false);
const error = ref('');
const formId = ['car-limit', props.bill.bill, 'take-back'].join('-');

const before = computed(() => inFiled(props.bill));
// Marked as in [37] of a filed return: it stays, whatever else is said.
const asks = computed(
  () => props.bill.ended && before.value.off > 0n && !before.value.entered
);
const asks37 = computed(
  () => before.value.unsaid > 0n && !before.value.entered
);
/** What filed returns have, by the owner. */
const kept = computed(
  () =>
    before.value.entered +
    (asks.value && filed.value === 'declared' ? before.value.off : 0n) +
    (asks37.value && in37.value ? before.value.unsaid : 0n)
);
const stays = computed(() => kept.value > 0n);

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
  if (
    (asks.value && !filed.value) ||
    (asks37.value && in37.value === undefined)
  ) {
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
        ...(asks37.value ? { in37: null } : {}),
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
    <CarLimitIn37
      v-if="asks37"
      v-model="in37"
      :bill="bill"
      :missing="tried && in37 === undefined"
    />
    <CarLimitStays
      v-if="stays"
      :bill="bill"
      :amount="asAmount(kept)"
      :in37="in37"
      @saved="emit('saved')"
    >
      <Button
        type="button"
        variant="outline"
        data-test="car-limit-take-back-cancel"
        @click="emit('cancel')"
        >{{ t('carLimit.keep') }}</Button
      >
    </CarLimitStays>
    <Alert v-if="error" tone="error" data-test="car-limit-error">{{
      error
    }}</Alert>
    <div v-if="!stays" class="flex flex-wrap gap-2">
      <Button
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
        >{{ t('householdTax.cancel') }}</Button
      >
    </div>
  </form>
</template>
