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
   * exists; one still waiting on a request then reads "Asked again",
   * neutral.
   */
  askedAgainAs?: string | null;
}>();

/**
 * The states a newer request takes over (lead r171, S4-1 in History): a
 * posted, unused, lapsed or rejected one keeps its own word, which says
 * more ("Not used" names what posted instead).
 */
const ASKED_AGAIN_OVER = ['pending', 'approved', 'stale', 'unverifiable'];

const shown = computed(() => {
  const e = props.effectiveStatus;
  const s = e && e !== props.status ? e : props.status;
  return props.askedAgainAs && ASKED_AGAIN_OVER.includes(s) ? 'askedAgain' : s;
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
