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
 *
 * Issue 302: with units that were issued to an account, or made into other
 * goods still in stock, a discount too is said place by place.
 *
 * Issue 323: a debit note's units still in stock keep their value until they
 * go back, so none of its amounts are for them. It says how many there are.
 *
 * Issue 346: goods that no bill was for carry a part of one that is for units
 * the company keeps. When some of those are gone, it goes to their cost.
 *
 * Issue 337: a debit note can be for another line than the one whose goods
 * went back first. It says what the goods the company kept change by.
 *
 * Issue 358: a bill can leave out other goods than went back, too. That is so
 * in every country, so with no rows it says nothing of Vietnam's rules.
 */
import { computed } from 'vue';
import { amt, amtEach } from '../lib/format';
import { sumUnits, unitsToString } from '../lib/money';
import { t } from '../lib/session';
import type { ReceiptDiscount } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  discount: ReceiptDiscount;
  currency: string | null;
}>();
const total = (field: 'inStock' | 'sold' | 'back' | 'cleared') =>
  unitsToString(sumUnits(props.discount.rows.map((r) => r[field] ?? '0')));
/** Issue 221 S3: an invoice's discount on units already sent back. */
const back = computed(() => (props.discount.kind ? '0' : total('back')));
/** Issue 343: what a debit note left in the goods' cost, as an amount. */
const cleared = computed(() => (props.discount.kind ? '0' : total('cleared')));
const posted = () => (props.discount.posted ? 'Posted' : '');
/** Issue 221 S3: units counted once per item (a note's rows are by place). */
const once = (field: 'rated' | 'atNet') => {
  const seen = new Map<string, number>();
  for (const r of props.discount.rows) seen.set(r.item, r[field] ?? 0);
  return [...seen.values()].reduce((a, n) => a + n, 0);
};
/** Issue 323: a debit note's units still in stock, over all places. */
const noted = computed(() =>
  props.discount.rows.reduce((a, r) => a + (r.noted ?? 0), 0)
);
/** Issue 302: some of it is on an account, or on goods made of the units. */
const elsewhere = computed(() =>
  props.discount.rows.some((r) => r.issued?.length || r.made?.length)
);
/**
 * How the goods' cost changes, by where they are. With VAT (issue 287) an
 * invoice's amounts are taken off the cost and a debit note's put on it, each
 * with its sign; a discount's are said as they are.
 */
const vatWhere = computed(() => {
  const sign = props.discount.kind === 'note' || !props.discount.vat ? 1n : -1n;
  const units = (rows: (string | undefined)[]) =>
    sign * sumUnits(rows.map((r) => r ?? '0'));
  const issued = new Map<string, bigint>();
  for (const r of props.discount.rows)
    for (const x of r.issued ?? [])
      issued.set(x.account, (issued.get(x.account) ?? 0n) + units([x.amount]));
  const made = units(
    props.discount.rows.flatMap((r) => (r.made ?? []).map((x) => x.amount))
  );
  const gone = [...issued.values()].reduce((a, n) => a + n, made);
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
    ...say('vatMade', made),
    ...[...issued].flatMap(([account, n]) => say('vatIssued', n, account)),
  ].join('; ');
});
/** Issue 302: accounts whose schedule or asset doesn't follow by itself. */
const notExpense = computed(() => [
  ...new Set(
    props.discount.rows.flatMap((r) =>
      (r.issued ?? []).filter((x) => x.notExpense).map((x) => x.account)
    )
  ),
]);
/** A return's row names only the units there are: none "0 not yet invoiced". */
const rowKey = (r: ReceiptDiscount['rows'][number]) =>
  !r.unbilled ? 'returnRowBilled' : r.billed ? 'returnRow' : 'returnRowNotYet';
/** Of a row's `sold`, what is on the cost of goods sold. */
const soldOf = (r: ReceiptDiscount['rows'][number]) =>
  unitsToString(
    sumUnits([r.sold]) -
      sumUnits([...(r.issued ?? []), ...(r.made ?? [])].map((x) => x.amount))
  );
/** Issue 287: the VAT on units already sent back, as an amount. */
const backAmount = computed(() =>
  amt(back.value.replace(/^-/, ''), props.currency)
);
/** Issue 358: it only moves an amount between the goods of its lines. */
const onlyMoves = computed(
  () =>
    Boolean(props.discount.otherLine || props.discount.rounding) &&
    !props.discount.rows.length
);
const lead = computed(() => {
  if (onlyMoves.value)
    return t(`receiptDiscount.${props.discount.kind ?? 'bill'}For${posted()}`, {
      receipt: props.discount.receipt,
    });
  // Issue 379: at what they left the stock, not the receipt's price.
  const leftAt = props.discount.rows.map((r) => r.leftAt);
  if (leftAt.some((x) => x))
    return t(
      `receiptDiscount.${
        leftAt.every((x) => x === 'average') ? 'returnAtAverage' : 'returnFor'
      }${posted()}`,
      { receipt: props.discount.receipt }
    );
  if (props.discount.kind === 'return')
    return t(
      `receiptDiscount.${
        props.discount.vat ? 'vatReturn' : 'return'
      }${posted()}`,
      { receipt: props.discount.receipt }
    );
  if (props.discount.kind === 'note' && !once('rated'))
    return t(`receiptDiscount.noteFor${posted()}`, {
      receipt: props.discount.receipt,
    });
  // Issue 343: all of it clears what a debit note left.
  if (
    !props.discount.corrects &&
    Number(cleared.value) !== 0 &&
    !vatWhere.value
  )
    return t(
      `receiptDiscount.${
        props.discount.vat ? 'vatBillNone' : 'none'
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
  if (props.discount.kind === 'note' && elsewhere.value)
    return t(`receiptDiscount.note${posted()}`, {
      rated: once('rated'),
      receipt: props.discount.receipt,
      where: vatWhere.value,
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
  if (elsewhere.value)
    return t(`receiptDiscount.follows${posted()}`, {
      receipt: props.discount.receipt,
      where: vatWhere.value,
    });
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
        v-if="discount.kind === 'note' && noted"
        class="mt-1 text-sm"
        data-test="receipt-discount-noted"
      >
        {{ t(`receiptDiscount.noteStays${posted()}`, { noted }) }}
      </p>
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
            t(`receiptDiscount.${rowKey(r)}`, {
              item: r.item,
              unbilled: r.unbilled ?? 0,
              billed: r.billed ?? 0,
              rate: amtEach(r.rate ?? '0', currency),
              net: amtEach(r.net ?? '0', currency),
            })
          }}
        </li>
      </ul>
      <p
        v-if="discount.otherLine && discount.ownOut"
        class="mt-1 text-sm"
        data-test="receipt-discount-own-out"
      >
        {{
          t(
            `receiptDiscount.${
              discount.atAverage ? 'ownOutAverage' : 'ownOutStock'
            }${posted()}`,
            {
              out: amt(discount.ownOut, currency),
              posted: amt(discount.ownCost ?? '0', currency),
            }
          )
        }}
        {{
          t(
            `receiptDiscount.kept${
              discount.otherLine.startsWith('-') ? 'Less' : 'More'
            }`,
            { amount: amt(discount.otherLine.replace(/^-/, ''), currency) }
          )
        }}
      </p>
      <p
        v-else-if="discount.otherLine"
        class="mt-1 text-sm"
        data-test="receipt-discount-other-line"
      >
        {{
          t(
            `receiptDiscount.${
              discount.ownCost
                ? 'ownCost'
                : discount.kind === 'return'
                ? 'returnLine'
                : discount.kind === 'note'
                ? 'otherLine'
                : 'billLine'
            }${discount.otherLine.startsWith('-') ? 'Less' : 'More'}`,
            {
              amount: amt(discount.otherLine.replace(/^-/, ''), currency),
              posted: amt(discount.ownCost ?? '0', currency),
            }
          )
        }}
      </p>
      <p
        v-if="discount.rounding"
        class="mt-1 text-sm"
        data-test="receipt-discount-rounding"
      >
        {{
          t(
            `receiptDiscount.rounding${
              ['USD', 'EUR'].includes(discount.rounding.currency)
                ? 'Cent'
                : 'Unit'
            }`,
            {
              amount: `${amt(
                discount.rounding.amount,
                currency
              )}\u00a0${currency}`,
              currency: discount.rounding.currency,
            }
          )
        }}
      </p>
      <p
        v-if="discount.kind === 'return' && discount.carried"
        class="mt-1 text-sm"
        data-test="receipt-discount-carried"
      >
        {{
          t(
            `receiptDiscount.${
              discount.carriedOff ? 'carriedOff' : 'carriedOn'
            }${posted()}`,
            { amount: amt(discount.carried, currency) }
          )
        }}
      </p>
      <ul
        v-if="!discount.kind && (discount.corrects || discount.rows.length > 1)"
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
                  sold: amt(soldOf(r), currency),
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
        v-if="Number(cleared) !== 0"
        class="mt-1 text-sm"
        data-test="receipt-discount-cleared"
      >
        {{
          t(`receiptDiscount.${discount.vat ? 'vatCleared' : 'cleared'}`, {
            cleared: amt(cleared.replace(/^-/, ''), currency),
          })
        }}
      </p>
      <p
        v-if="discount.corrects && elsewhere"
        class="mt-1 text-sm"
        data-test="receipt-discount-where"
      >
        {{ t('receiptDiscount.where', { where: vatWhere }) }}
      </p>
      <p
        v-for="account in notExpense"
        :key="account"
        class="mt-1 text-sm"
        data-test="receipt-discount-not-expense"
      >
        {{ t('receiptDiscount.notExpense', { account }) }}
      </p>
      <template v-if="!discount.vat && !onlyMoves">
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
