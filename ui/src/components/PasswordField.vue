<script setup lang="ts">
/**
 * Issue 414: one password, typed or pasted, with a labelled Show button. The
 * browser's own password manager can fill it (`autocomplete`), and nothing
 * here keeps it.
 */
import { ref } from 'vue';
import { t } from '../lib/session';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

defineProps<{
  id: string;
  modelValue: string;
  label: string;
  autocomplete: 'current-password' | 'new-password';
  help?: string;
  error?: string;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
const shown = ref(false);
</script>

<template>
  <div class="space-y-1">
    <Label :for="id">{{ label }}</Label>
    <div class="flex items-center gap-2">
      <Input
        :id="id"
        class="min-w-0 flex-1"
        :model-value="modelValue"
        :type="shown ? 'text' : 'password'"
        :name="id"
        :autocomplete="autocomplete"
        autocapitalize="none"
        autocorrect="off"
        spellcheck="false"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="
          [help && `${id}-help`, error && `${id}-error`]
            .filter(Boolean)
            .join(' ') || undefined
        "
        :data-test="id"
        @update:model-value="(v: string) => emit('update:modelValue', v)"
      />
      <Button
        variant="outline"
        :aria-pressed="shown ? 'true' : 'false'"
        :aria-label="t('password.showOf', { label })"
        :data-test="`${id}-show`"
        @click="shown = !shown"
        >{{ t(shown ? 'password.hide' : 'password.show') }}</Button
      >
    </div>
    <HelpText v-if="help" :id="`${id}-help`">{{ help }}</HelpText>
    <FieldError v-if="error" :id="`${id}-error`" :field="id">{{
      error
    }}</FieldError>
  </div>
</template>
