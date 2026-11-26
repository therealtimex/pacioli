<script setup lang="ts">
import type { Decision } from '../lib/view';
import { t } from '../lib/session';
import { when } from '../lib/format';
import Alert from './Alert.vue';

defineProps<{
  decision: Decision;
  posted?: { at: string; by: string } | null;
}>();
</script>

<template>
  <section class="card p-4 space-y-2" data-test="decision">
    <h2 class="font-semibold text-lg">{{ t('decision.title') }}</h2>
    <p>
      <strong>{{
        t('decision.by', {
          decision: t(`decision.${decision.decision}`),
          who: decision.approverId,
          kind: decision.approverKind,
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
    <p v-else class="text-gray-600">{{ t('decision.signatureUnknown') }}</p>
    <p v-if="posted" class="text-gray-700">
      {{ t('decision.posted', { at: when(posted.at), by: posted.by }) }}
    </p>
  </section>
</template>
