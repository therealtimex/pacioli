<script setup lang="ts">
/** RealTimeX's Label: a field's name, tied to its control by `for`. */
defineProps<{ for?: string }>();
</script>

<template>
  <label class="ui-label" :for="$props.for"><slot /></label>
</template>

<style>
.ui-label {
  display: block;
  font-size: 0.875rem;
  line-height: 1.25rem;
  font-weight: 500;
  color: var(--color-text);
  overflow-wrap: anywhere;
}
</style>
