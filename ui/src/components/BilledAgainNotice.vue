<script setup lang="ts">
/**
 * Issue 343: a supplier's bill for units that a debit note took off an
 * earlier bill of the same goods receipt. The server words it in the three
 * languages (agent-tools/billedAgainNote.ts). Display only.
 */
import { session } from '../lib/session';
import type { BilledAgain } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval or a draft; a batch's, each with its document. */
defineProps<{ notes: BilledAgain[] }>();
const text = (n: BilledAgain) =>
  (n.name ? `${n.name}. ` : '') + (n.words[session.lang] ?? n.words.en);
const documents = (n: BilledAgain) => [
  { schemaName: 'PurchaseReceipt', name: n.receipt },
  ...[...(n.name ? [n.name] : []), ...n.notes, ...n.before].map((name) => ({
    schemaName: 'PurchaseInvoice',
    name,
  })),
];
</script>

<template>
  <Notice v-if="notes.length" level="note" data-test="billed-again">
    <p
      v-for="(n, i) in notes"
      :key="i"
      :class="['break-words', { 'mt-2': i > 0 }]"
      data-test="billed-again-row"
    >
      <LinkedText :text="text(n)" :documents="documents(n)" />
    </p>
  </Notice>
</template>
