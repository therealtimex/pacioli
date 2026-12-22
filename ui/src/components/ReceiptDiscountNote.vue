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
 *
 * Issue 287 (`vat`): the invoice's VAT can't be deducted, so it is added to
 * what the goods cost, the same way. The amounts are then said as changes of
 * the cost, with their sign, for stock, the cost of goods sold and any
 * account units were issued to.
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
/**
 * Issue 287: how the goods' cost changes, by where they are. An invoice's
 * amounts are taken off the cost, a debit note's are put on it.
 */
const vatWhere = computed(() => {
  const sign = props.discount.kind === 'note' ? 1n : -1n;
  const units = (rows: (string | undefined)[]) =>
    sign * sumUnits(rows.map((r) => r ?? '0'));
  const issued = new Map<string, bigint>();
  for (const r of props.discount.rows)
    for (const x of r.issued ?? [])
      issued.set(x.account, (issued.get(x.account) ?? 0n) + units([x.amount]));
  const gone = [...issued.values()].reduce((a, n) => a + n, 0n);
  const say = (key: string, n: bigint, account = '') =>
    n === 0n
      ? []
      : [
          t(`receiptDiscount.${key}`, {
            amount: amt(unitsToString(n), props.currency),
            account,
          }),
        ];
  return [
    ...say('vatInStock', units(props.discount.rows.map((r) => r.inStock))),
    ...say('vatSold', units(props.discount.rows.map((r) => r.sold)) - gone),
    ...[...issued].flatMap(([account, n]) => say('vatIssued', n, account)),
  ].join('; ');
});
const made = computed(() =>
  props.discount.rows.reduce((a, r) => a + (r.made ?? 0), 0)
);
/** Issue 287: the VAT on units already sent back, as an amount. */
const backAmount = computed(() =>
  amt(back.value.replace(/^-/, ''), props.currency)
);
const lead = computed(() => {
  if (props.discount.kind === 'return')
    return t(
      `receiptDiscount.${
        props.discount.vat ? 'vatReturn' : 'return'
      }${posted()}`,
      { receipt: props.discount.receipt }
    );
  if (props.discount.vat)
    return t(
      `receiptDiscount.${
        props.discount.kind === 'note' ? 'vatNote' : 'vatBill'
      }${posted()}`,
      {
        receipt: props.discount.receipt,
        rated: once('rated'),
        where: vatWhere.value,
      }
    );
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
        {{
          t(`receiptDiscount.${discount.vat ? 'vatNoteAtNet' : 'noteAtNet'}`, {
            atNet: once('atNet'),
          })
        }}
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
        {{
          discount.vat
            ? t('receiptDiscount.vatBack', { back: backAmount })
            : t('receiptDiscount.back', { back: amt(back, currency) })
        }}
      </p>
      <p
        v-if="discount.vat && made"
        class="mt-1 text-sm"
        data-test="receipt-discount-made"
      >
        {{ t('receiptDiscount.vatMade', { count: made }) }}
      </p>
      <template v-if="!discount.vat">
        <p class="mt-1 text-sm" data-test="receipt-discount-why">
          {{ t('receiptDiscount.why') }}
        </p>
        <p class="mt-1 text-sm" data-test="receipt-discount-preview">
          {{ t('receiptDiscount.preview') }}
        </p>
      </template>
    </Notice>
  </div>
</template>
