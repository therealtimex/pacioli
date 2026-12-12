<script setup lang="ts">
/**
 * ui r184 (issue 104 P6, on core2 r178; Product/UX words-104 P2, words-r184 B):
 * an association's fund transfer says what it does on its approval page:
 * the amount, from which fund to which, and that nothing is spent. The
 * reverse transfer is the same sentence the other way round.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import { session, t } from '../lib/session';
import type { FundTransfer } from '../lib/view';

const props = defineProps<{
  transfer: FundTransfer;
  currency: string | null;
}>();
/** In an English sentence the fund is "the operating fund". */
const fund = (name: string) =>
  session.lang === 'en' ? name.charAt(0).toLowerCase() + name.slice(1) : name;
const words = computed(() =>
  t('fundTransfer.moves', {
    amount: props.transfer.amountValue
      ? amt(props.transfer.amountValue, props.currency)
      : props.transfer.amount,
    from: fund(props.transfer.from),
    to: fund(props.transfer.to),
  })
);
</script>

<template>
  <section
    class="rounded-md border border-border p-3 space-y-2"
    data-test="fund-transfer-card"
  >
    <h3 class="font-semibold break-words">{{ t('fundTransfer.title') }}</h3>
    <p class="break-words" data-test="fund-transfer-words">{{ words }}</p>
  </section>
</template>
