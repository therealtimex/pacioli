<script setup lang="ts">
/**
 * Issue 452: Month end, in every country: a debit note that counts as that of
 * goods which went back at another price (models/inventory/waitingNotes.ts). It
 * asks whether they are the same goods. Once the note for those goods is in too,
 * it asks whether the goods that are left have gone. It stops nothing.
 */
import { amt, day } from '../lib/format';
import type { MatchedAtOtherPrice } from '../lib/periodClose';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ list: MatchedAtOtherPrice; currency: string }>();
type Row = MatchedAtOtherPrice['documents'][number];
/** The amount is left out where it can't be told. */
const how = (x: Row) =>
  !x.amount ? 'unsure' : x.amount.startsWith('-') ? 'low' : 'high';
const GO = { unsure: 'goUnsure', low: 'goLow', high: 'goHigh' };
const line = (x: Row) => {
  const [rate, price] = [x.rate, x.price].map((n) =>
    amt(String(n), props.currency)
  );
  const amount = amt((x.amount ?? '0').replace('-', ''), props.currency);
  // First in, first out: goods sold in between can keep a part of it.
  const after = !x.isFirstIn
    ? 'after'
    : x.amount
    ? 'afterSold'
    : 'afterSoldUnsure';
  return t(`close.matched.${x.other ? GO[how(x)] : how(x)}`, {
    ...{ after: t(`close.matched.${after}`, { amount }), amount },
    ...{ units: String(x.units), units2: String(x.units) },
    ...{ item: x.item, day: day(x.backDate), note: x.note, note2: x.note },
    ...{ price: rate, price2: price, price3: rate, other: x.other ?? '' },
  });
};
const links = (x: Row) => [
  { schemaName: 'PurchaseReceipt', name: x.back },
  { schemaName: 'PurchaseInvoice', name: x.note },
  ...(x.other ? [{ schemaName: 'PurchaseInvoice', name: x.other }] : []),
];
</script>

<template>
  <Notice
    level="attention"
    :title="t('goodsBack.aboveSame')"
    data-test="matched-at-other-price"
  >
    <ul class="mt-2 list-disc space-y-1 pl-5">
      <li v-for="x in list.documents" :key="`${x.note} ${x.back} ${x.item}`">
        <LinkedText :text="line(x)" :documents="links(x)" />
        <p v-if="x.again" class="mt-1">{{ t('close.matched.again') }}</p>
      </li>
    </ul>
  </Notice>
</template>
