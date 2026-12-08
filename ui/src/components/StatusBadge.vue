<script setup lang="ts">
/**
 * An approval's state, in RealTimeX's status colours (docs/design.md,
 * "Meanings"): waiting for a decision is warning; approved and posted is
 * success; rejected, stale, lapsed or invalid is danger; superseded and
 * (r39) unused, an approval that authorises nothing now, are neutral;
 * (#87) unverifiable, approved under a key replaced since, is warning: it
 * is approved again, nothing is wrong with it.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import Badge from './ui/Badge.vue';

const props = defineProps<{
  status: string;
  effectiveStatus?: string;
  /**
   * #87 S3-4 (Product/UX r168): a newer request for the same document
   * exists; an unposted one then reads "Asked again", neutral.
   */
  askedAgainAs?: string | null;
}>();

const shown = computed(() => {
  const e = props.effectiveStatus;
  const s = e && e !== props.status ? e : props.status;
  return props.askedAgainAs && s !== 'posted' ? 'askedAgain' : s;
});

const variant = computed(() => {
  switch (shown.value) {
    case 'pending':
    case 'unverifiable':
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
    case 'unused':
    case 'askedAgain':
      return 'default';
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
