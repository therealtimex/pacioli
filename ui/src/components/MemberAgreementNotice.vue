<script setup lang="ts">
/**
 * Issue 265: a cooperative's sale to a member counts as business with
 * members only under the member's written agreement (Law 17/2023 Art. 4), so
 * whoever approves the sale sees the agreement that covers its day, or that
 * none does. The server's facts, read when the page is
 * (agent-tools/linePurpose.ts): nothing signed, and Approve stays.
 */
import { t } from '../lib/session';
import { day } from '../lib/format';
import Notice from './ui/Notice.vue';

defineProps<{
  party: string;
  /** The sale's day. */
  date: string;
  agreement: { began: string; ended: string | null } | null;
  /** In a batch: the sale it is about. */
  name?: string;
  /** A credit note: the sale it takes back, whose day `date` then is. */
  original?: string;
}>();
</script>

<template>
  <Notice v-if="agreement" level="note" data-test="member-agreement"
    ><template v-if="original"
      >{{ t('review.memberAgreement.returned', { original, date: day(date) }) }}
    </template>
    {{
      t(
        agreement.ended
          ? 'review.memberAgreement.fromTo'
          : 'review.memberAgreement.from',
        {
          party,
          began: day(agreement.began),
          ended: agreement.ended ? day(agreement.ended) : '',
        }
      )
    }}</Notice
  >
  <Notice
    v-else
    level="attention"
    :title="
      t(
        name
          ? 'review.memberAgreement.missingIn'
          : 'review.memberAgreement.missing',
        { name: name ?? '', party, date: day(date) }
      )
    "
    data-test="member-agreement-missing"
  >
    <p v-if="original">
      {{ t('review.memberAgreement.returned', { original, date: day(date) }) }}
    </p>
    <p>{{ t('review.memberAgreement.rule') }}</p>
  </Notice>
</template>
