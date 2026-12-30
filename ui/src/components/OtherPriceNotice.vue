<script setup lang="ts">
/**
 * Issue 460: a supplier's bill has goods at another price than their goods
 * receipt. The server words it in the three languages
 * (agent-tools/otherPriceNote.ts): on the bill's draft and its approval before
 * it is posted, and at Month end one line with the list of what is left, which
 * stands open in the year's last month and on paper. In a batch, what all of
 * its bills say is told once, below them (Product/UX). Display only: nothing is
 * stopped.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { sharedLines } from '../lib/otherPrice';
import { session, t } from '../lib/session';
import type { OtherPrice, OtherPricesLeft } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** One on an approval or a draft; a batch's, each with its document. */
  notes?: OtherPrice[];
  /** At Month end. */
  left?: OtherPricesLeft;
}>();
const inLang = (w: { en: string; vi: string; pl: string }) =>
  w[session.lang] ?? w.en;
/** What it is, and what to do in either case, each a paragraph. */
const lines = (n: OtherPrice) =>
  ((n.name ? `${n.name}. ` : '') + inLang(n.words)).split('\n');
const told = computed(() => sharedLines((props.notes ?? []).map(lines)));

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
const documents = (n: OtherPrice) => [
  ...(n.name && n.schemaName
    ? [{ schemaName: n.schemaName, name: n.name }]
    : []),
  ...[...new Set(n.goods.flatMap((x) => x.receipts))].map((name) => ({
    schemaName: 'PurchaseReceipt',
    name,
  })),
];
</script>

<template>
  <Notice
    v-if="left"
    level="attention"
    :title="inLang(left.summary)"
    data-test="other-prices-left"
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
  <Notice v-else-if="notes?.length" level="attention" data-test="other-price">
    <template #title
      ><span tabindex="-1" data-test="other-price-heading">{{
        t('otherPrice.title')
      }}</span></template
    >
    <div
      v-for="(n, i) in notes"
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
      <p class="font-semibold">{{ t('otherPrice.each') }}</p>
      <p v-for="(line, k) in told.shared" :key="k" class="mt-2">{{ line }}</p>
    </div>
  </Notice>
</template>
