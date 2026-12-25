<script setup lang="ts">
/**
 * Issue 298: a VAT template on a foreign contractor's bill, in the server's
 * words (agent-tools/contractorVatNote.ts). Display only: the person can still
 * approve.
 */
import { session, t } from '../lib/session';
import type { ContractorVat } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval or a draft; a batch's, each with its document. */
defineProps<{ notes: ContractorVat[] }>();
const text = (n: ContractorVat) =>
  (n.name ? `${n.name}. ` : '') + (n.words[session.lang] ?? n.words.en);
const documents = (n: ContractorVat) =>
  n.name ? [{ schemaName: 'PurchaseInvoice', name: n.name }] : [];
</script>

<template>
  <Notice v-if="notes.length" level="attention" data-test="contractor-vat">
    <template #title
      ><span tabindex="-1" data-test="contractor-vat-heading">{{
        t('contractorVat.title')
      }}</span></template
    >
    <p
      v-for="(n, i) in notes"
      :key="i"
      :class="['break-words', { 'mt-2': i > 0 }]"
      data-test="contractor-vat-row"
    >
      <LinkedText :text="text(n)" :documents="documents(n)" />
    </p>
  </Notice>
</template>
