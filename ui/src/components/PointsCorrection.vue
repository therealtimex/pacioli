<script setup lang="ts">
/**
 * Issue 290: the owner corrects the points of one sale in another currency,
 * to the program's rule: what it will be, then a reason. No number to type.
 * The sale's button opens it (pages/CustomerLoyalty.vue), which reads the
 * points again on `done`, and when they had changed meanwhile.
 */
import { computed, ref, watch } from 'vue';
import { ApiError } from '../lib/api';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { day, num, today } from '../lib/format';
import type { ForeignSale } from '../lib/lists';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{ sale: ForeignSale | null }>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'done', words: string): void;
  (e: 'changed'): void;
}>();

const reason = ref('');
const why = ref(false);
const missing = ref<'why' | 'reason' | null>(null);
const sending = ref(false);
const error = ref('');
watch(
  () => props.sale?.invoice,
  () => {
    reason.value = '';
    why.value = false;
    missing.value = null;
    error.value = '';
  }
);
const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));
const none = computed(() => props.sale?.reason === 'EARNED_NONE');
const lines = computed(() => {
  const f = props.sale;
  const c = f?.correction;
  if (!f || !c) return [];
  return [
    t('loyalty.correct.what', {
      now: num(f.points),
      points: signed(c.points),
      left: num(f.points + c.points),
    }),
    ...(c.points < 0 && f.used
      ? [t('loyalty.correct.used', { count: num(f.used) })]
      : []),
    ...(c.points > 0 && c.lastDay && c.lastDay < today()
      ? [t('loyalty.correct.expired', { date: day(c.lastDay) })]
      : []),
    ...(c.entries.length > 1
      ? [
          t('loyalty.correct.documents', {
            documents: c.entries.map((e) => e.invoice).join(', '),
          }),
        ]
      : []),
  ];
});

async function send() {
  const f = props.sale;
  if (!f?.correction) return;
  missing.value =
    none.value && !why.value ? 'why' : reason.value.trim() ? null : 'reason';
  if (missing.value) {
    void focusAfter(`#points-correct-${missing.value}`);
    return;
  }
  sending.value = true;
  error.value = '';
  try {
    const out = await api.correctLoyaltyPoints(token(), {
      sale: f.invoice,
      points: f.correction.points,
      ...(none.value ? { currencyWasWhy: true } : {}),
      ...ownerAct(session.name, reason.value),
    });
    emit(
      'done',
      t('loyalty.correct.done', {
        sale: out.sale,
        points: num(out.left),
        id: out.actionId,
      })
    );
  } catch (err) {
    const words = handleError(err);
    const { reason: code } = ((err instanceof ApiError && err.details) ||
      {}) as { reason?: string };
    if (code === 'POINTS_CHANGED') {
      error.value = t('loyalty.correct.changed');
      emit('changed');
    } else error.value = words;
    void focusAfter('#points-correct-error');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <Dialog
    id="points-correct"
    :open="!!sale"
    :dismissal="sending ? 'explicit' : 'quick'"
    data-test="points-correct"
    @close="emit('close')"
  >
    <template #title>{{
      t('loyalty.correct.title', { sale: sale?.invoice ?? '' })
    }}</template>
    <div v-if="sale" class="space-y-3">
      <p v-for="line in lines" :key="line" data-test="points-correct-line">
        {{ line }}
      </p>
      <template v-if="sale.correction">
        <div v-if="none" class="space-y-1">
          <label class="flex items-start gap-2">
            <input
              id="points-correct-why"
              :checked="why"
              type="checkbox"
              class="mt-1"
              :aria-invalid="missing === 'why' ? 'true' : undefined"
              data-test="points-correct-why"
              @change="why = ($event.target as HTMLInputElement).checked"
            />
            {{ t('loyalty.correct.why') }}
          </label>
          <FieldError v-if="missing === 'why'" field="points-correct-why">{{
            t('loyalty.correct.needWhy')
          }}</FieldError>
        </div>
        <div class="space-y-1">
          <Label for="points-correct-reason">{{
            t('loyalty.correct.reason')
          }}</Label>
          <Textarea
            id="points-correct-reason"
            v-model="reason"
            maxlength="2000"
            rows="3"
            :aria-invalid="missing === 'reason' ? 'true' : undefined"
            data-test="points-correct-reason"
          />
          <FieldError
            v-if="missing === 'reason'"
            field="points-correct-reason"
            >{{ t('loyalty.correct.needReason') }}</FieldError
          >
        </div>
      </template>
      <Alert
        v-if="error"
        id="points-correct-error"
        tone="error"
        tabindex="-1"
        data-test="points-correct-error"
        >{{ error }}</Alert
      >
    </div>
    <template #footer>
      <Button
        variant="outline"
        :disabled="sending"
        data-test="points-correct-cancel"
        @click="emit('close')"
        >{{ t('decide.cancel') }}</Button
      >
      <Button
        v-if="sale?.correction"
        :loading="sending"
        data-test="points-correct-send"
        @click="send"
        >{{ t('loyalty.correct.send') }}</Button
      >
    </template>
  </Dialog>
</template>
