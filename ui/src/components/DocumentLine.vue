<script setup lang="ts">
/**
 * One document's line in a batch: date, party (a journal entry's remark or
 * first account), what kind, and its total, from the stored snapshot.
 *
 * RULE: a line the Human scans always carries facts from the hashed content;
 * the agent's words are added beside them, never in their place (lineParts
 * in lib/view.ts). A journal entry with no remark shows its party or first
 * account, then, under it, "Agent: <reason>" (the creating call's reason, not
 * hashed) in the agent's role style: italic, violet, with a rule on its left,
 * and titled as the agent's. The facts are never cut; the agent's words are
 * cut to two lines until the document is opened (`full`), and read in full
 * then (a screen reader always reads them whole).
 */
import { computed } from 'vue';
import { lineParts, type DocumentSummaryLine } from '../lib/view';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import PaymentMoney from './PaymentMoney.vue';

const props = defineProps<{
  line: DocumentSummaryLine;
  reason?: string | null;
  full?: boolean;
}>();
const parts = computed(() => lineParts(props.line, props.reason));
const total = computed(() =>
  props.line.total === null
    ? ''
    : [amt(props.line.total, props.line.currency), props.line.currency]
        .filter(Boolean)
        .join(' ')
);
const agentTitle = computed(() =>
  props.full
    ? t('summary.agentReasonHint')
    : `${t('summary.agentReasonHint')} ${t('summary.agentReasonMore')}`
);
</script>

<template>
  <span class="whitespace-nowrap text-text-muted tnum" data-test="doc-date">{{
    day(line.date)
  }}</span>
  {{ ' ' }}
  <span class="min-w-0 break-words" data-test="item-what">
    <!-- Facts first, always; the agent's words only beside them. -->
    <span data-test="doc-party">{{ parts.facts ?? '' }}</span>
    <template v-if="line.tag"
      >{{ ' '
      }}<span class="text-xs text-text-muted"
        >({{ t(line.tag) }})</span
      ></template
    >
    {{ ' ' }}
    <span
      v-if="parts.agent"
      class="agent-words"
      :data-clamped="full ? undefined : ''"
      :title="agentTitle"
      data-test="item-agent-reason"
      >{{ t('summary.agentReason', { reason: parts.agent }) }}</span
    >
  </span>
  {{ ' ' }}
  <!-- Totals line up on the right, before "Show content". -->
  <span
    class="ml-auto num font-medium"
    :class="line.payment ? '' : 'whitespace-nowrap'"
    data-test="doc-amount"
    ><PaymentMoney
      v-if="line.payment"
      :payment="line.payment"
      :currency="line.currency"
    /><template v-else
      ><span
        v-if="line.supplierCredit"
        class="font-normal text-text-muted"
        data-test="supplier-credit"
        >{{ t('summary.supplierCredit') }}{{ ' ' }}</span
      >{{ total }}</template
    ></span
  >
</template>

<style>
/* The agent's words: its role colour, apart from the hashed facts. */
.agent-words {
  display: block;
  margin-top: 0.125rem;
  border-left: 2px solid var(--color-role-agent-border);
  padding-left: 0.5rem;
  font-style: italic;
  color: var(--color-role-agent-fg);
  overflow-wrap: anywhere;
}
.agent-words[data-clamped] {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
</style>
