<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../lib/session';

const props = defineProps<{ status: string; effectiveStatus?: string }>();

const shown = computed(() => {
  const e = props.effectiveStatus;
  return e && e !== props.status ? e : props.status;
});

const tone = computed(() => {
  switch (shown.value) {
    case 'pending':
      return 'bg-yellow-100 text-yellow-900 border-yellow-300';
    case 'approved':
    case 'posted':
    case 'partly-posted':
      return 'bg-green-100 text-green-900 border-green-300';
    case 'rejected':
      return 'bg-gray-100 text-gray-800 border-gray-300';
    case 'invalid':
    case 'stale':
      return 'bg-red-100 text-red-900 border-red-400';
    default:
      return 'bg-gray-100 text-gray-800 border-gray-300';
  }
});
</script>

<template>
  <span
    class="
      inline-block
      whitespace-nowrap
      rounded
      border
      px-2
      py-0.5
      text-xs
      font-semibold
    "
    :class="tone"
    :data-status="shown"
    >{{ t(`status.${shown}`) }}</span
  >
</template>
