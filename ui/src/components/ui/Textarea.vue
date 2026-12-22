<script setup lang="ts">
/** RealTimeX's Textarea: like Input, at least 80 px, the medium radius. */
import { ref } from 'vue';

defineProps<{ modelValue: string }>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
const el = ref<HTMLTextAreaElement | null>(null);
const height = ref<string>();
/** Tall enough for the text it was given, so that it is read without scrolling. */
function grow() {
  const box = el.value;
  if (box && box.scrollHeight > box.clientHeight)
    height.value = `${
      box.scrollHeight + box.offsetHeight - box.clientHeight
    }px`;
}
defineExpose({ focus: () => el.value?.focus(), grow });
</script>

<template>
  <textarea
    ref="el"
    class="ui-textarea"
    :value="modelValue"
    :style="{ height }"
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
