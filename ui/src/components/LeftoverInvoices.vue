<script setup lang="ts">
/**
 * Issue 388: invoices from Frappe Books whose sums at each VAT rate, or line
 * of business, are wrong by a discount that was never charged. On the VAT
 * lists and a household's tax and returns; no figure is changed. Issue 133:
 * also, on the VAT lists, invoices with a rate and no VAT in the books.
 */
import Notice from './ui/Notice.vue';

defineProps<{
  words: string;
  schemaName: 'SalesInvoice' | 'PurchaseInvoice';
  invoices: string[];
}>();
</script>

<template>
  <Notice level="attention" data-test="leftover-invoices">
    <p>{{ words }}</p>
    <p class="mt-1 flex flex-wrap gap-x-3 gap-y-1">
      <router-link
        v-for="name in invoices"
        :key="name"
        :to="{ name: 'document', params: { schemaName, name } }"
        class="link wrap-anywhere"
        >{{ name }}</router-link
      >
    </p>
  </Notice>
</template>
