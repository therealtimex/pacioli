<script setup lang="ts">
/**
 * issue 174 (task us6): the owner's form for one 1099 form received, in
 * Received1099Section: where Add was, or in place of the row it changes
 * (Product/UX us6 ask 1, Q2). Only one is open at a time, so its ids are
 * fixed. The section owns the draft, the checks and the POST.
 */
import {
  NOTE_MAX,
  PAYER_MAX,
  RECEIVED_FORMS,
  type ReceivedDraft,
} from '../lib/scheduleC';
import { t } from '../lib/session';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  modelValue: ReceivedDraft;
  /** What the form says it does: "Add a form" or "Change … from …". */
  title: string;
  issues: { payer?: string; amount?: string; note?: string };
  /** A refusal of no field (too many forms, the server unreachable). */
  error?: string;
  sending: boolean;
}>();
const emit = defineEmits<{
  (e: 'update:modelValue', v: ReceivedDraft): void;
  (e: 'save'): void;
  (e: 'cancel'): void;
}>();
const set = (part: Partial<ReceivedDraft>) =>
  emit('update:modelValue', { ...props.modelValue, ...part });

const P = 'sc-rcv';
</script>

<template>
  <form
    class="space-y-3 rounded-md border border-border p-3"
    :aria-label="title"
    novalidate
    data-test="sc-rcv-form"
    @submit.prevent="emit('save')"
    @keydown.esc.prevent="emit('cancel')"
  >
    <fieldset class="space-y-1">
      <legend class="text-sm font-medium">
        {{ t('scheduleC.rcv.formCol') }}
      </legend>
      <div class="flex flex-wrap gap-4">
        <label v-for="f in RECEIVED_FORMS" :key="f" class="radio">
          <input
            :id="`${P}-form-${f}`"
            type="radio"
            name="sc-rcv-form"
            :value="f"
            :checked="modelValue.form === f"
            autocomplete="off"
            :data-test="`sc-rcv-form-${f}`"
            @change="set({ form: f })"
          />
          <span class="whitespace-nowrap">{{ f }}</span>
        </label>
      </div>
    </fieldset>
    <div class="space-y-1 sm:max-w-md">
      <Label :for="`${P}-payer`">{{ t('scheduleC.rcv.payer') }}</Label>
      <Input
        :id="`${P}-payer`"
        :model-value="modelValue.payer"
        :maxlength="PAYER_MAX"
        :aria-invalid="!!issues.payer"
        :aria-describedby="issues.payer ? `${P}-payer-error` : undefined"
        data-test="sc-rcv-payer"
        @update:model-value="(v) => set({ payer: String(v) })"
      />
      <FieldError
        v-if="issues.payer"
        :id="`${P}-payer-error`"
        field="sc-rcv-payer"
        >{{ issues.payer }}</FieldError
      >
    </div>
    <div class="space-y-1 sm:max-w-xs">
      <Label :for="`${P}-amount`">{{ t('scheduleC.rcv.amount') }}</Label>
      <Input
        :id="`${P}-amount`"
        :model-value="modelValue.amount"
        inputmode="decimal"
        :aria-invalid="!!issues.amount"
        :aria-describedby="issues.amount ? `${P}-amount-error` : undefined"
        data-test="sc-rcv-amount"
        @update:model-value="(v) => set({ amount: String(v) })"
      />
      <FieldError
        v-if="issues.amount"
        :id="`${P}-amount-error`"
        field="sc-rcv-amount"
        >{{ issues.amount }}</FieldError
      >
    </div>
    <div class="space-y-1 sm:max-w-md">
      <Label :for="`${P}-note`">{{ t('scheduleC.rcv.note') }}</Label>
      <Input
        :id="`${P}-note`"
        :model-value="modelValue.note"
        :maxlength="NOTE_MAX"
        :aria-invalid="!!issues.note"
        :aria-describedby="issues.note ? `${P}-note-error` : undefined"
        data-test="sc-rcv-note"
        @update:model-value="(v) => set({ note: String(v) })"
      />
      <FieldError
        v-if="issues.note"
        :id="`${P}-note-error`"
        field="sc-rcv-note"
        >{{ issues.note }}</FieldError
      >
    </div>
    <Alert
      v-if="error"
      :id="`${P}-form-error`"
      tone="error"
      tabindex="-1"
      data-test="sc-rcv-form-error"
      >{{ error }}</Alert
    >
    <div class="flex flex-col gap-2 sm:flex-row">
      <Button
        type="submit"
        size="sm"
        class="w-full sm:w-auto"
        :loading="sending"
        data-test="sc-rcv-save"
        >{{ t('scheduleC.rcv.save') }}</Button
      >
      <Button
        variant="outline"
        size="sm"
        class="w-full sm:w-auto"
        :disabled="sending"
        data-test="sc-rcv-cancel"
        @click="emit('cancel')"
        >{{ t('scheduleC.rcv.cancel') }}</Button
      >
    </div>
  </form>
</template>
