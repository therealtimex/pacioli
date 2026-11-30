<script setup lang="ts">
/**
 * An approval's state, in the kit's status colours (docs/design.md,
 * "Meanings"): waiting for a decision is warning; approved and posted is
 * success; rejected, stale, lapsed or invalid is danger; superseded is
 * neutral.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import Badge from './ui/Badge.vue';

const props = defineProps<{ status: string; effectiveStatus?: string }>();

const shown = computed(() => {
  const e = props.effectiveStatus;
  return e && e !== props.status ? e : props.status;
});

const variant = computed(() => {
  switch (shown.value) {
    case 'pending':
      return 'warning';
    case 'approved':
    case 'posted':
    case 'partly-posted':
      return 'success';
    case 'rejected':
    case 'invalid':
    case 'stale':
    case 'lapsed':
      return 'danger';
    default:
      return 'default';
  }
});
</script>

<template>
  <Badge :variant="variant" class="whitespace-nowrap" :data-status="shown">{{
    t(`status.${shown}`)
  }}</Badge>
</template>
