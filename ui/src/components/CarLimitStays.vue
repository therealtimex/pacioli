<script setup lang="ts">
/**
 * Issue 381: the answer about a car can't be lowered or taken back, because a
 * filed return goes by it: why, and what to do. In [37] it can be put right
 * here: it isn't in that return after all, or it is and that is saved.
 */
import { ref } from 'vue';
import {
  markedIn,
  periodName,
  type CarIn37,
  type CarLimitBill,
} from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { amt } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';

const props = defineProps<{
  bill: CarLimitBill;
  /** What the filed returns have more than the answer would, in đồng. */
  amount: string;
  /** The filed return whose [37] has it, said just now. */
  in37: CarIn37;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const marked = markedIn(props.bill);
const saving = ref(false);
const error = ref('');

async function mark(enteredIn: string | null) {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    await api.setApprovalSettings(token(), {
      vatCarLimit: {
        bill: props.bill.bill,
        period: props.bill.period,
        enteredIn,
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
  <div class="space-y-4">
    <Alert tone="warn" data-test="car-limit-stays">{{
      t('carLimit.stays', { amount: amt(amount, 'VND') })
    }}</Alert>
    <Alert v-if="error" tone="error" data-test="car-limit-stays-error">{{
      error
    }}</Alert>
    <div class="flex flex-wrap gap-2">
      <Button
        v-if="in37"
        type="button"
        :loading="saving"
        data-test="car-limit-mark"
        @click="mark(in37)"
        >{{ t('carLimit.markIn37') }}</Button
      >
      <Button
        v-else-if="marked.length"
        type="button"
        variant="outline"
        :loading="saving"
        data-test="car-limit-unmark"
        @click="mark(null)"
        >{{
          marked.length > 1
            ? t('carLimit.notEnteredOf', {
                period: periodName(marked[0], session.lang, t),
              })
            : t('carLimit.notEntered')
        }}</Button
      >
      <!-- The form's own way back. -->
      <slot />
    </div>
  </div>
</template>
