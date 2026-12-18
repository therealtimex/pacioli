<script setup lang="ts">
/**
 * Issue 221 (the lead's condition 3): why a Vietnamese purchase invoice made
 * from a receipt posts to stock and to the cost of goods sold. Its discount
 * before tax clears goods received not yet invoiced at the receipt's price
 * and comes off what those goods cost: off stock for units still in stock,
 * off the cost of goods sold for units already gone. The posting shown and
 * signed holds those rows; this says how they were split. Read live, not
 * part of what is signed. Once posted it is said in the past.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import { sumUnits, unitsToString } from '../lib/money';
import { t } from '../lib/session';
import type { ReceiptDiscount } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  discount: ReceiptDiscount;
  currency: string | null;
}>();
const total = (field: 'inStock' | 'sold') =>
  unitsToString(sumUnits(props.discount.rows.map((r) => r[field])));
const lead = computed(() => {
  const inStock = total('inStock');
  const sold = total('sold');
  const which =
    Number(sold) === 0 ? 'stock' : Number(inStock) === 0 ? 'sold' : 'both';
  return t(`receiptDiscount.${which}${props.discount.posted ? 'Posted' : ''}`, {
    receipt: props.discount.receipt,
    inStock: amt(inStock, props.currency),
    sold: amt(sold, props.currency),
  });
});
</script>

<template>
  <div data-test="receipt-discount">
    <Notice level="note">
      <p data-test="receipt-discount-lead">{{ lead }}</p>
      <ul
        v-if="discount.rows.length > 1"
        class="mt-1 list-disc pl-4 text-sm"
        data-test="receipt-discount-rows"
      >
        <li v-for="(r, i) in discount.rows" :key="i" class="break-words">
          {{
            t('receiptDiscount.row', {
              item: r.item,
              location: r.location,
              left: r.left,
              units: r.units,
            })
          }}
        </li>
      </ul>
      <p class="mt-1 text-sm" data-test="receipt-discount-why">
        {{ t('receiptDiscount.why') }}
      </p>
    </Notice>
  </div>
</template>
