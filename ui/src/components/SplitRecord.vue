<script setup lang="ts">
/**
 * Issue 265 (task co1 round 2 step 5): the foot of each question about a
 * cooperative's year: why, then Record. It sends what the question above it
 * gives (`write`), as the signed-in owner, and says a refusal in place.
 * `write` returns null while the answer isn't whole: nothing is sent, and
 * the question marks what is missing (`tried`).
 */
import { inject, nextTick, ref } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import { coopRefusal } from '../lib/coopRefusal';
import { day, num } from '../lib/format';
import {
  LAST_REASON,
  shortReason,
  type SplitSaved,
  type SplitWrite,
} from '../lib/splitQuestions';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  id: string;
  write: () => SplitWrite | null;
  /** The button's words, when not "Record". */
  label?: string;
  cancel?: boolean;
}>();
const emit = defineEmits<{
  (e: 'saved', answer: SplitSaved): void;
  (e: 'tried'): void;
  (e: 'cancel'): void;
}>();

const reason = ref('');
/** Offered, never filled in by itself: each answer has its own reason. */
const last = inject(LAST_REASON, ref(''));
function useLast() {
  reason.value = last.value;
  void focus(`${props.id}-reason`);
}
const tried = ref(false);
const sending = ref(false);
const error = ref<{ text: string; en: boolean } | null>(null);

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
async function save() {
  if (sending.value) return;
  tried.value = true;
  error.value = null;
  emit('tried');
  const write = props.write();
  if (!write) return;
  if (!reason.value.trim()) return focus(`${props.id}-reason`);
  sending.value = true;
  try {
    const answer = await api.setApprovalSettings(token(), {
      ...write,
      ...ownerAct(session.name, reason.value),
    });
    last.value = reason.value.trim();
    reason.value = '';
    tried.value = false;
    emit('saved', answer as SplitSaved);
  } catch (e) {
    error.value = coopRefusal(e, t, { day, num }) ?? {
      text: handleError(e),
      en: false,
    };
    await focus(`${props.id}-error`);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <form
    class="max-w-md space-y-3"
    :data-test="`${id}-form`"
    @submit.prevent="save"
  >
    <div class="space-y-1">
      <Label :for="`${id}-reason`">{{ t('companies.act.reason') }}</Label>
      <Textarea
        :id="`${id}-reason`"
        v-model="reason"
        rows="2"
        maxlength="2000"
        :aria-invalid="tried && !reason.trim() ? true : undefined"
        :data-test="`${id}-reason`"
      />
      <FieldError v-if="tried && !reason.trim()" field="splitReason">{{
        t('decide.needReason')
      }}</FieldError>
      <button
        v-if="last && !reason"
        type="button"
        class="link text-left text-sm wrap-anywhere"
        :data-test="`${id}-last-reason`"
        @click="useLast"
      >
        {{ t('dist.q.lastReason', { reason: shortReason(last) }) }}
      </button>
    </div>
    <Alert
      v-if="error"
      :id="`${id}-error`"
      tone="error"
      tabindex="-1"
      :lang="error.en ? 'en' : undefined"
      :data-test="`${id}-error`"
      >{{ error.text }}</Alert
    >
    <div class="flex flex-wrap gap-2">
      <Button type="submit" :loading="sending" :data-test="`${id}-save`">{{
        label ?? t('dist.q.record')
      }}</Button>
      <Button
        v-if="cancel"
        type="button"
        variant="outline"
        :data-test="`${id}-cancel`"
        @click="emit('cancel')"
        >{{ t('sCorp.form.cancel') }}</Button
      >
    </div>
  </form>
</template>
