<script setup lang="ts">
/** RealTimeX's Textarea: like Input, at least 80 px, the medium radius. */
import { ref } from 'vue';

defineProps<{ modelValue: string }>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
const el = ref<HTMLTextAreaElement | null>(null);
defineExpose({ focus: () => el.value?.focus() });
</script>

<template>
  <textarea
    ref="el"
    class="ui-textarea"
    :value="modelValue"
    @input="
      emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)
    "
  />
</template>

<style>
.ui-textarea {
  min-height: 5rem;
  border-radius: var(--radius-md);
  padding: 0.5rem 0.75rem;
}
</style>
