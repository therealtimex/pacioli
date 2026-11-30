<script setup lang="ts">
/**
 * A statutory form whose own check does not tie (B01a: 200 ≠ 500), said
 * before the form. Presentational: the page gives the words (lib/reports
 * tieLines); this shows them, or nothing when there are none. Rendered in
 * ui/tests/testApprovalUi.spec.ts.
 */
import Alert from './ui/Alert.vue';

defineProps<{ title: string; lines: string[]; linkText: string }>();
const emit = defineEmits<{ (e: 'show'): void }>();
</script>

<template>
  <Alert v-if="lines.length" tone="error" data-test="form-tie">
    <p class="font-semibold">{{ title }}</p>
    <p v-for="(l, i) in lines" :key="i" class="mt-1" data-test="form-tie-line">
      {{ l }}
    </p>
    <button
      type="button"
      class="link mt-1"
      data-test="form-tie-left-out"
      @click="emit('show')"
    >
      {{ linkText }}
    </button>
  </Alert>
</template>
