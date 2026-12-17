<script setup lang="ts">
/**
 * RealTimeX's FieldError: a required field left empty, said next to the
 * field and announced once.
 */
defineProps<{ field: string }>();
</script>

<template>
  <span
    class="ui-field-error"
    role="alert"
    data-test="field-error"
    :data-field="field"
    ><slot
  /></span>
</template>

<style>
.ui-field-error {
  display: block;
  margin-top: 0.25rem;
  font-size: 0.75rem;
  line-height: 1rem;
  font-weight: 600;
  color: var(--color-status-danger-fg);
  overflow-wrap: break-word;
}
</style>
