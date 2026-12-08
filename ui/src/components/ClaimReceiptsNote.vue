<script setup lang="ts">
/**
 * #96: an expense claim's lines without a receipt, on the approval card and
 * the batch page: "2 of 4 lines have no receipt (the remark says why)". The
 * claimant marked them (`noReceipt`, with why in the entry's remark); read
 * from the claim's records, so not part of what is signed. Nothing when
 * every line has a receipt.
 */
import { computed } from 'vue';
import { t, tn } from '../lib/session';

const props = defineProps<{
  claim: { lines: number; withoutReceipt: number } | null | undefined;
}>();
const text = computed(() => {
  const c = props.claim;
  if (!c || c.withoutReceipt <= 0) return '';
  return c.lines === 1
    ? t('claimReceipts.onlyLine')
    : tn('claimReceipts.without', c.withoutReceipt, { lines: c.lines });
});
</script>

<template>
  <p
    v-if="text"
    class="text-sm text-status-warn-fg"
    data-test="claim-without-receipt"
    :data-without="claim?.withoutReceipt"
    :data-lines="claim?.lines"
  >
    {{ text }}
  </p>
</template>
