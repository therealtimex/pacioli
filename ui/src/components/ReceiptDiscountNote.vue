<script setup lang="ts">
/**
 * Issue 221 (the lead's condition 3): why a Vietnamese purchase invoice made
 * from a receipt posts to stock and to the cost of goods sold. Its discount
 * before tax clears goods received not yet invoiced at the receipt's price
 * and comes off what those goods cost: off stock for units still in stock,
 * off the cost of goods sold for units already gone. The posting shown and
 * signed holds those rows; this says how they were split. Read live, not
 * part of what is signed. Once posted it is said in the past. Beside a
 * journal entry correcting an invoice posted before issue 221 (`corrects`),
 * it says what it corrects and the stock change of each place. Either way a
 * preview while VN-Q12 is open (the lead's conditions).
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
const total = (field: 'inStock' | 'sold' | 'back') =>
  unitsToString(sumUnits(props.discount.rows.map((r) => r[field] ?? '0')));
/** Issue 221 S3: an invoice's discount on units already sent back. */
const back = computed(() => (props.discount.kind ? '0' : total('back')));
const posted = () => (props.discount.posted ? 'Posted' : '');
/** Issue 221 S3: units counted once per item (a note's rows are by place). */
const once = (field: 'rated' | 'atNet') => {
  const seen = new Map<string, number>();
  for (const r of props.discount.rows) seen.set(r.item, r[field] ?? 0);
  return [...seen.values()].reduce((a, n) => a + n, 0);
};
const lead = computed(() => {
  if (props.discount.kind === 'return')
    return t(`receiptDiscount.return${posted()}`, {
      receipt: props.discount.receipt,
    });
  if (props.discount.kind === 'note') {
    const inStock = total('inStock');
    const sold = total('sold');
    const where =
      Number(sold) === 0 ? 'Stock' : Number(inStock) === 0 ? 'Sold' : 'Both';
    return t(`receiptDiscount.note${posted()}`, {
      rated: once('rated'),
      receipt: props.discount.receipt,
      where: t(`receiptDiscount.where${where}`, {
        inStock: amt(inStock, props.currency),
        sold: amt(sold, props.currency),
      }),
    });
  }
  if (props.discount.corrects)
    return t(
      `receiptDiscount.corrects${props.discount.posted ? 'Posted' : ''}`,
      { invoice: props.discount.corrects, receipt: props.discount.receipt }
    );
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
      <p
        v-if="discount.kind === 'note' && once('atNet')"
        class="mt-1 text-sm"
        data-test="receipt-discount-at-net"
      >
        {{ t('receiptDiscount.noteAtNet', { atNet: once('atNet') }) }}
      </p>
      <ul
        v-if="discount.kind === 'return'"
        class="mt-1 list-disc pl-4 text-sm"
        data-test="receipt-discount-rows"
      >
        <li v-for="(r, i) in discount.rows" :key="i" class="break-words">
          {{
            t('receiptDiscount.returnRow', {
              item: r.item,
              unbilled: r.unbilled ?? 0,
              billed: r.billed ?? 0,
              rate: amt(r.rate ?? '0', currency),
              net: amt(r.net ?? '0', currency),
            })
          }}
        </li>
      </ul>
      <ul
        v-else-if="
          !discount.kind && (discount.corrects || discount.rows.length > 1)
        "
        class="mt-1 list-disc pl-4 text-sm"
        data-test="receipt-discount-rows"
      >
        <li v-for="(r, i) in discount.rows" :key="i" class="break-words">
          {{
            discount.corrects
              ? t('receiptDiscount.correctionRow', {
                  item: r.item,
                  location: r.location,
                  left: r.left,
                  units: r.units,
                  inStock: amt(r.inStock, currency),
                  sold: amt(r.sold, currency),
                })
              : t('receiptDiscount.row', {
                  item: r.item,
                  location: r.location,
                  left: r.left,
                  units: r.units,
                })
          }}
        </li>
      </ul>
      <p
        v-if="Number(back) !== 0"
        class="mt-1 text-sm"
        data-test="receipt-discount-back"
      >
        {{ t('receiptDiscount.back', { back: amt(back, currency) }) }}
      </p>
      <p class="mt-1 text-sm" data-test="receipt-discount-why">
        {{ t('receiptDiscount.why') }}
      </p>
      <p class="mt-1 text-sm" data-test="receipt-discount-preview">
        {{ t('receiptDiscount.preview') }}
      </p>
    </Notice>
  </div>
</template>
