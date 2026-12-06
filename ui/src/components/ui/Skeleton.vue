<script setup lang="ts">
/**
 * RealTimeX's Skeleton: grey blocks where content is loading. `lines` blocks
 * of the given height class; one "Loading…" status for screen readers.
 */
withDefaults(defineProps<{ lines?: number; label: string }>(), { lines: 3 });
</script>

<template>
  <div class="space-y-3" data-test="loading">
    <p role="status" class="sr-only">{{ label }}</p>
    <div
      v-for="i in lines"
      :key="i"
      class="ui-skeleton h-12 w-full"
      aria-hidden="true"
    />
  </div>
</template>

<style>
.ui-skeleton {
  border-radius: var(--radius-lg);
  background: var(--color-skeleton);
  animation: ui-pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
}
@keyframes ui-pulse {
  50% {
    opacity: 0.5;
  }
}
</style>
