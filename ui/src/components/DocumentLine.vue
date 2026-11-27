<script setup lang="ts">
/**
 * One document's line in a batch: date, party (a journal entry's remark or
 * first account), what kind, and its total, from the stored snapshot.
 *
 * RULE: a line the Human scans always carries facts from the hashed content;
 * the agent's words are added beside them, never in their place (lineParts
 * in lib/view.ts). A journal entry with no remark shows its party or first
 * account, then "· Agent: <reason>" (the creating call's reason, not hashed),
 * in italics and titled as the agent's.
 */
import { computed } from 'vue';
import { lineParts, type DocumentSummaryLine } from '../lib/view';
import { t } from '../lib/session';
import { amt } from '../lib/format';

const props = defineProps<{
  line: DocumentSummaryLine;
  reason?: string | null;
}>();
const parts = computed(() => lineParts(props.line, props.reason));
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
    <!-- Facts first, always; the agent's words only beside them. -->
    <span data-test="item-facts">{{ parts.facts ?? '' }}</span>
    <template v-if="parts.agent">
      <span v-if="parts.facts" aria-hidden="true"> · </span>
      <span
        class="italic text-gray-700"
        :title="t('summary.agentReasonHint')"
        data-test="item-agent-reason"
        >{{ t('summary.agentReason', { reason: parts.agent }) }}</span
      >
    </template>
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
