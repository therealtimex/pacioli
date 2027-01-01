<script setup lang="ts">
/**
 * Issue 460: a supplier's bill has goods at another price than their goods
 * receipt. The server words it in the three languages
 * (agent-tools/otherPriceNote.ts): on the bill's draft and its approval before
 * it is posted, and at Month end one line with the list of what is left, which
 * stands open in the year's last month and on paper. In a batch, what all of
 * its bills say is told once, below them (Product/UX). Display only: nothing is
 * stopped.
 * Issue 474, the same for `orderVats`: goods receipts whose bill was made from
 * the order too (agent-tools/orderVatNote.ts).
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { pricesTitle, sharedLines } from '../lib/otherPrice';
import { session, t } from '../lib/session';
import type { OrderVat, OtherPrice, OtherPricesLeft } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** One on an approval or a draft; a batch's, each with its document. */
  notes?: OtherPrice[];
  /** Issue 474: instead of `notes`. */
  orderVats?: OrderVat[];
  /** At Month end. */
  left?: OtherPricesLeft;
  /** Issue 474: what `left` is of. */
  isOrderVat?: boolean;
  /** Issue 379: the same, for a discount. */
  isOrderDiscount?: boolean;
  /** Issue 434: the name of another such list, for the specs. */
  test?: string;
}>();
const inLang = (w: { en: string; vi: string; pl: string }) =>
  w[session.lang] ?? w.en;
/** What it is, and what to do in either case, each a paragraph. */
const said = computed<(OtherPrice | OrderVat)[]>(
  () => props.orderVats ?? props.notes ?? []
);
const own = computed(() =>
  props.orderVats || props.isOrderVat ? 'order-vat' : 'other-price'
);
const lines = (n: OtherPrice | OrderVat) =>
  ((n.name ? `${n.name}. ` : '') + inLang(n.words)).split('\n');
const told = computed(() => sharedLines(said.value.map(lines)));

const fold = ref<HTMLDetailsElement | null>(null);
let shut = false;
const unfold = () => {
  shut = !!fold.value && !fold.value.open;
  if (shut && fold.value) fold.value.open = true;
};
const refold = () => {
  if (shut && fold.value) fold.value.open = false;
  shut = false;
};
const win = typeof window === 'undefined' ? null : window;
onMounted(() => {
  win?.addEventListener?.('beforeprint', unfold);
  win?.addEventListener?.('afterprint', refold);
});
onBeforeUnmount(() => {
  win?.removeEventListener?.('beforeprint', unfold);
  win?.removeEventListener?.('afterprint', refold);
});
const documents = (n: OtherPrice | OrderVat) => [
  ...(n.name && n.schemaName
    ? [{ schemaName: n.schemaName, name: n.name }]
    : []),
  ...n.goods.flatMap((x) =>
    'bill' in x
      ? [{ schemaName: 'PurchaseInvoice', name: x.bill }]
      : x.receipts.map((name) => ({ schemaName: 'PurchaseReceipt', name }))
  ),
];
</script>

<template>
  <Notice
    v-if="left"
    level="attention"
    :title="inLang(left.summary)"
    :data-test="
      isOrderVat
        ? 'order-vat-left'
        : isOrderDiscount
        ? 'order-discount-left'
        : test ?? 'other-prices-left'
    "
  >
    <p class="break-words">{{ inLang(left.todo) }}</p>
    <details ref="fold" class="mt-2" :open="left.isYearEnd">
      <summary class="cursor-pointer">{{ t('otherPrice.show') }}</summary>
      <ul class="mt-2 space-y-2">
        <li
          v-for="x in left.receipts"
          :key="x.receipt"
          class="break-words"
          data-test="other-price-row"
        >
          <LinkedText :text="inLang(x.words)" :documents="x.documents" />
        </li>
      </ul>
      <p v-if="left.count > left.receipts.length" class="mt-2">
        {{
          t('otherPrice.more', {
            count: String(left.count - left.receipts.length),
          })
        }}
      </p>
    </details>
  </Notice>
  <Notice v-else-if="said.length" level="attention" :data-test="own">
    <template #title
      ><span tabindex="-1" :data-test="`${own}-heading`">{{
        orderVats ? t('orderVat.title') : pricesTitle(notes ?? [], t)
      }}</span></template
    >
    <div
      v-for="(n, i) in said"
      :key="i"
      :class="['break-words', { 'mt-4': i > 0 }]"
      data-test="other-price-row"
    >
      <p v-for="(line, k) in told.own[i]" :key="k" :class="{ 'mt-2': k > 0 }">
        <LinkedText :text="line" :documents="documents(n)" />
      </p>
    </div>
    <div
      v-if="told.shared.length"
      class="mt-4 break-words"
      data-test="other-price-shared"
    >
      <p class="font-semibold">
        {{ t(orderVats ? 'orderVat.each' : 'otherPrice.each') }}
      </p>
      <p v-for="(line, k) in told.shared" :key="k" class="mt-2">{{ line }}</p>
    </div>
  </Notice>
</template>
