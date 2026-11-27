<script setup lang="ts">
/**
 * One document's line in a batch: date, party (a journal entry's remark or
 * first account), what kind, and its total, from the stored snapshot.
 * A journal entry with no remark shows `reason` (the agent's, from the call
 * that created it) when given, marked as the agent's words: it is not part
 * of the snapshot that was hashed.
 */
import { computed } from 'vue';
import type { DocumentSummaryLine } from '../lib/view';
import { t } from '../lib/session';
import { amt } from '../lib/format';

const props = defineProps<{
  line: DocumentSummaryLine;
  reason?: string | null;
}>();
const agentReason = computed(() =>
  props.line.needsReason && props.reason ? props.reason : null
);
const total = computed(() =>
  props.line.total === null
    ? ''
    : [amt(props.line.total, props.line.currency), props.line.currency]
        .filter(Boolean)
        .join(' ')
);
</script>

<template>
  <span class="whitespace-nowrap text-gray-700" data-test="item-date">{{
    line.date ?? ''
  }}</span>
  <span class="min-w-0 break-words" data-test="item-what">
    <span
      v-if="agentReason"
      class="italic text-gray-700"
      :title="t('summary.agentReasonHint')"
      data-test="item-agent-reason"
      >{{ t('summary.agentReason', { reason: agentReason }) }}</span
    >
    <template v-else>{{ line.what ?? '' }}</template>
    <span v-if="line.tag" class="text-xs text-gray-600"
      >({{ t(line.tag) }})</span
    >
  </span>
  <!-- Totals line up on the right, before "Show content". -->
  <span
    class="ml-auto num whitespace-nowrap font-medium"
    data-test="item-total"
    >{{ total }}</span
  >
</template>
