<script setup lang="ts">
/**
 * Task ac1 (#245): a payment with a write-off, by its three figures
 * (lib/paymentMoney.ts): the money that moved in the place and weight the
 * amount had, then what was written off and the debt settled, quieter. No
 * part breaks inside; the line breaks between them on a narrow screen. A
 * payment with no write-off doesn't come here: it reads as it always did.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { amt } from '../lib/format';
import { paymentParts } from '../lib/paymentMoney';
import type { PaymentMoney } from '../lib/view';

const props = defineProps<{
  payment: PaymentMoney;
  /** Written after the first figure; null: none is said. */
  currency: string | null;
}>();
const parts = computed(() =>
  paymentParts(
    t,
    props.payment,
    (a) => [amt(a, props.currency), props.currency].filter(Boolean).join(' '),
    (a) => amt(a, props.currency)
  )
);
</script>

<template>
  <span class="tnum" data-test="payment-money">
    <template v-for="(p, i) in parts" :key="p.key"
      ><span
        class="whitespace-nowrap"
        :class="i ? 'text-sm font-normal text-text-muted' : ''"
        :data-test="`payment-${p.key}`"
        >{{ p.text }}{{ i < parts.length - 1 ? ' ·' : '' }}</span
      >{{ i < parts.length - 1 ? ' ' : '' }}</template
    >
  </span>
</template>
