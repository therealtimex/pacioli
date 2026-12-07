<script setup lang="ts">
import { computed } from 'vue';
import { decisionLabel, type Decision } from '../lib/view';
import { t } from '../lib/session';
import { draftedByText } from '../lib/cashierNames';
import { when } from '../lib/format';
import Alert from './ui/Alert.vue';
import DeciderLabel from './DeciderLabel.vue';
import Card from './ui/Card.vue';
import Badge from './ui/Badge.vue';

const props = defineProps<{
  decision: Decision;
  posted?: { at: string; by: string } | null;
  /** #11: who drafted it in the approval UI (the record's, signed). */
  draftedBy?: string | null;
  /**
   * #87: the approval's or batch's effectiveStatus; `unverifiable` (approved
   * under a key today's can't check, not posted) says to approve it again.
   */
  effectiveStatus?: string;
}>();
const label = computed(() => decisionLabel(props.decision));
/**
 * #11: a self-approval is always said as one ("Drafted and approved by …
 * (self-approved)"), never as an approval by someone else.
 */
const self = computed(() => props.decision.selfApproved === true);
/**
 * #87 (lead r164): signed with an earlier approver key (or none recorded):
 * today's key can't check it, which isn't tampering. Approved and not
 * posted (`unverifiable`), it doesn't post: it says to approve it again.
 */
const uncheckableText = computed(() => {
  const check = props.decision.signatureCheck;
  if (check !== 'earlierKey' && check !== 'noKey') return '';
  const words = t(
    check === 'earlierKey'
      ? 'decision.signatureEarlierKey'
      : 'decision.signatureNoKey'
  );
  return props.effectiveStatus === 'unverifiable'
    ? `${words} ${t('decision.approveAgain')}`
    : words;
});
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-2" data-test="decision">
    <div class="flex flex-wrap items-center gap-2">
      <h2 class="font-semibold text-lg">{{ t('decision.title') }}</h2>
      <DeciderLabel :decision="decision" />
      <Badge v-if="self" variant="outline" data-test="decision-self-approved">{{
        t('decision.selfBadge')
      }}</Badge>
    </div>
    <!-- #11: the drafter approved it themselves: said so, in the place of
         "Approved by …", in the same style. -->
    <p v-if="self" data-test="decision-self-text">
      <strong>{{
        t('decision.selfApproved', {
          name: draftedBy || decision.approverId,
          kind: t(label.key),
          at: when(decision.decidedAt),
        })
      }}</strong>
    </p>
    <p v-else-if="draftedBy" data-test="decision-drafted-by">
      {{ draftedByText(draftedBy) }}
    </p>
    <p v-if="!self">
      <strong>{{
        t('decision.by', {
          decision: t(`decision.${decision.decision}`),
          who: label.id,
          kind: t(label.key),
          at: when(decision.decidedAt),
        })
      }}</strong>
    </p>
    <p class="whitespace-pre-wrap break-words">
      {{ t('decision.reason', { reason: decision.reason }) }}
    </p>
    <Alert v-if="decision.signatureValid === true" tone="ok">{{
      t('decision.signatureValid')
    }}</Alert>
    <Alert v-else-if="decision.signatureValid === false" tone="error">{{
      t('decision.signatureInvalid')
    }}</Alert>
    <!-- #87: an earlier approver key, or none recorded (uncheckableText). -->
    <Alert
      v-else-if="uncheckableText"
      tone="warn"
      data-test="decision-signature-uncheckable"
      :data-check="decision.signatureCheck"
      >{{ uncheckableText }}</Alert
    >
    <p v-else class="text-text-muted">{{ t('decision.signatureUnknown') }}</p>
    <p v-if="posted" class="text-text-muted">
      {{ t('decision.posted', { at: when(posted.at), by: posted.by }) }}
    </p>
  </Card>
</template>
