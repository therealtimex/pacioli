<script setup lang="ts">
/**
 * Issue 321 (Product/UX): directly above the decision, that VAT is added to a
 * sale, with a jump to the whole notice (VatOnDirectSaleNotice.vue). On a wide
 * screen the decision stands beside the documents, where the notice can be
 * missed; on a narrow one this comes after them, right before the decision.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import { sumUnits, unitsToString } from '../lib/money';
import { t } from '../lib/session';
import type { VatOnDirectSale } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** One on an approval; a batch's, all of them. */
  notes: VatOnDirectSale[];
  currency: string | null;
}>();
const books = computed(() => {
  const amount = amt(
    unitsToString(sumUnits(props.notes.map((n) => n.amount))),
    props.currency
  );
  return props.notes.length === 1
    ? t('vatOnSale.books', { amount })
    : t('vatOnSale.booksMany', { count: String(props.notes.length), amount });
});

function jump() {
  const heading = document.querySelector<HTMLElement>(
    '[data-test=vat-on-sale-heading]'
  );
  heading
    ?.closest('[data-test=vat-on-sale]')
    ?.scrollIntoView({ block: 'center' });
  heading?.focus({ preventScroll: true });
}
</script>

<template>
  <Notice
    v-if="notes.length"
    level="attention"
    :title="t('vatOnSale.title')"
    data-test="vat-on-sale-above"
  >
    <p class="break-words">
      {{ books }}
      <button
        type="button"
        class="link"
        data-test="vat-on-sale-jump"
        @click="jump"
      >
        {{ t('vatOnSale.see') }}
      </button>
    </p>
  </Notice>
</template>
