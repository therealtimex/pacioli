<script setup lang="ts">
/**
 * Issue 256: the taxes Pacioli chose on an invoice drafted from a receipt or
 * a shipment, because the item's own tax is for the other side. One line
 * each: what was chosen, from what, and what to check it against. Read from
 * the recorded call; not part of what is signed.
 */
import { t } from '../lib/session';
import type { TaxChosen } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = defineProps<{ chosen?: TaxChosen[]; schemaName: string }>();
const words = (c: TaxChosen) => {
  const side = props.schemaName === 'PurchaseInvoice' ? 'bill' : 'sale';
  return t(`taxChosen.${c.from}.${side}`, {
    line: String(c.line),
    item: c.item,
    tax: c.tax,
    itemTax: c.itemTax,
    order: c.order ?? '',
    orderTax: c.orderTax ?? '',
  });
};
</script>

<template>
  <!-- In a box of its own: a Notice is as wide as its parent, so a margin set
       on it (a batch's row) would push it out of the card. -->
  <div v-if="chosen?.length" data-test="tax-chosen">
    <Notice level="attention" :title="t('taxChosen.title')">
      <p
        v-for="(c, i) in chosen"
        :key="c.row"
        :class="{ 'mt-2': i > 0 }"
        data-test="tax-chosen-line"
      >
        {{ words(c) }}
      </p>
    </Notice>
  </div>
</template>
