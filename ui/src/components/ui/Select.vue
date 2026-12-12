<script setup lang="ts">
/**
 * RealTimeX's Select trigger, on a native <select> (its value, keyboard and
 * change event stay native). For small header controls: language, theme.
 */
defineProps<{ modelValue: string }>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
</script>

<template>
  <select
    class="ui-select"
    :value="modelValue"
    @change="
      emit('update:modelValue', ($event.target as HTMLSelectElement).value)
    "
  >
    <slot />
  </select>
</template>

<style>
.ui-select {
  height: 2.25rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: 0 0.5rem;
  background: var(--color-input);
  color: var(--color-text);
  font: inherit;
  font-size: 0.875rem;
  max-width: 100%;
}
.ui-select:hover {
  border-color: var(--color-accent);
}
.ui-select:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-bg), 0 0 0 4px var(--color-focus);
}
/* Task u126 (Product/UX SG4 S4-2): marked invalid as Input is. */
.ui-select[aria-invalid='true'] {
  border-color: var(--color-status-danger-border);
}
</style>
