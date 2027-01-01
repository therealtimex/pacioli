<script setup lang="ts">
/**
 * An approval's state, in RealTimeX's status colours (docs/design.md,
 * "Meanings"): waiting for a decision is warning; approved and posted is
 * success; rejected, stale, lapsed or invalid is danger; superseded and
 * (r39) unused, an approval that authorises nothing now, are neutral;
 * (#87) unverifiable, approved under a key replaced since, is warning: it
 * is approved again, nothing is wrong with it; (issue 328) overruled, an
 * approved cancel that a rejection outweighs, is warning too: the document
 * stays; so is (issue 383) an approval that a rejection took back, or did for
 * some of a batch.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { shownStatus } from '../lib/statusShown';
import type { WontPost } from '../lib/statusShown';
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
  /** ui r167: stale only through a year-end close out of date. */
  outOfDate?: boolean;
  /** Issue 354: it covers all of it still, and one can't be posted now. */
  cantPost?: boolean;
  /** Issue 328: approved, but a rejection counts: it cancels nothing. */
  overruled?: boolean;
  /** Issue 383: approved, but a rejection took that back. */
  wontPost?: WontPost;
  /** Issue 268: a person withdrew it, or the owner stopped it. */
  withdrawn?: 'own' | 'owner';
  /**
   * Issue 233 round 2: a budget's approval; used, it made the budget
   * official, so "Made official" rather than "Posted".
   */
  budget?: boolean;
  /** Issue 403: customs papers: used, it confirmed them. */
  customs?: boolean;
}>();

/**
 * The word shown (lib/statusShown.ts; task 70 v2 shares it with the
 * inbox). A newer request takes over a pending, approved, stale or
 * unverifiable state (lead r171, S4-1 in History); a posted, unused, lapsed
 * or rejected one keeps its own word, which says more ("Not used" names
 * what posted instead).
 */
const shown = computed(() => shownStatus(props));

const variant = computed(() => {
  switch (shown.value) {
    case 'pending':
    case 'unverifiable':
    case 'overruled':
    case 'wontPost':
    case 'wontUse':
    case 'someWontPost':
    case 'withdrawn':
    case 'stopped':
      return 'warning';
    case 'approved':
    case 'posted':
    case 'partly-posted':
      return 'success';
    case 'rejected':
    // Task 70b v2 (S4 7): a cancel request done.
    case 'cancelled':
    case 'invalid':
    case 'stale':
    case 'outOfDate':
    case 'cantPost':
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
    t(
      shown === 'posted' && budget
        ? 'status.madeOfficial'
        : shown === 'posted' && customs
        ? 'status.customsConfirmed'
        : `status.${shown}`,
      { count: Number(wontPost) || 0 }
    )
  }}</Badge>
</template>
