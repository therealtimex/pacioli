<script setup lang="ts">
/** A required field left empty: said next to the field, announced once. */
defineProps<{ field: string }>();
</script>

<template>
  <span
    class="block text-sm font-semibold text-red-700 mt-1"
    role="alert"
    data-test="field-error"
    :data-field="field"
    ><slot
  /></span>
</template>
