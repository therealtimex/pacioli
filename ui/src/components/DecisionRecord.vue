<script setup lang="ts">
import { computed } from 'vue';
import { decisionLabel, type Decision } from '../lib/view';
import { t } from '../lib/session';
import { when } from '../lib/format';
import Alert from './ui/Alert.vue';
import DeciderLabel from './DeciderLabel.vue';
import Card from './ui/Card.vue';
import Badge from './ui/Badge.vue';

const props = defineProps<{
  decision: Decision;
  posted?: { at: string; by: string } | null;
}>();
const label = computed(() => decisionLabel(props.decision));
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-2" data-test="decision">
    <div class="flex flex-wrap items-center gap-2">
      <h2 class="font-semibold text-lg">{{ t('decision.title') }}</h2>
      <DeciderLabel :decision="decision" />
      <Badge
        v-if="decision.selfApproved"
        variant="outline"
        data-test="decision-self-approved"
        >{{ t('decision.selfBadge') }}</Badge
      >
    </div>
    <!-- #11: the drafter approved it themselves; always said so. -->
    <p
      v-if="decision.selfApproved"
      class="font-semibold"
      data-test="decision-self-text"
    >
      {{ t('decision.selfApproved', { name: decision.approverId }) }}
    </p>
    <p>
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
    <p v-else class="text-text-muted">{{ t('decision.signatureUnknown') }}</p>
    <p v-if="posted" class="text-text-muted">
      {{ t('decision.posted', { at: when(posted.at), by: posted.by }) }}
    </p>
  </Card>
</template>
