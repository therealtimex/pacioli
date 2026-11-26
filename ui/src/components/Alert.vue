<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ tone: 'error' | 'warn' | 'info' | 'ok' }>();

const classes = computed(
  () =>
    ({
      error: 'border-red-600 bg-red-50 text-red-900 border-l-8',
      warn: 'border-yellow-500 bg-yellow-50 text-yellow-900 border-l-8',
      info: 'border-blue-300 bg-blue-50 text-blue-900 border-l-4',
      ok: 'border-green-500 bg-green-50 text-green-900 border-l-4',
    }[props.tone])
);
</script>

<template>
  <div
    class="rounded-md border px-3 py-2"
    :class="classes"
    :role="tone === 'error' || tone === 'warn' ? 'alert' : 'status'"
    :data-tone="tone"
  >
    <slot />
  </div>
</template>
