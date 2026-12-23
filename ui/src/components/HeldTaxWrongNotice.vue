<script setup lang="ts">
/**
 * Issue 353: Month end, Vietnam: invoices paid in full whose payments moved
 * something else than their held VAT, before the correction
 * (agent-tools/heldTaxWrong.ts). A line for each invoice, with the entry that
 * puts it right when no payment can, then what to do, once. It stops nothing.
 */
import { amt } from '../lib/format';
import type { HeldTaxWrong } from '../lib/periodClose';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  list: { count: number; invoices: HeldTaxWrong[] };
  currency: string;
}>();
const line = (x: HeldTaxWrong) =>
  t('close.heldVat.row', {
    invoice: x.name,
    moved: amt(x.moved, props.currency),
    held: x.held,
    account: x.account,
    right: amt(x.right, props.currency),
    amount: amt(x.amount, props.currency),
    debit: x.debit,
    credit: x.credit,
  });
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.heldVat.title', { count: String(list.count) })"
    data-test="held-vat-wrong"
  >
    <ul class="mt-1 list-disc space-y-1 pl-5">
      <li v-for="x in list.invoices" :key="`${x.name}-${x.held}`">
        <LinkedText :text="line(x)" :documents="[x, ...x.settledBy]" />
      </li>
    </ul>
    <div class="mt-3 space-y-2" data-test="held-vat-steps">
      <p>{{ t('close.heldVat.first') }}</p>
      <p>{{ t('close.heldVat.again') }}</p>
      <p>{{ t('close.heldVat.entry') }}</p>
    </div>
  </Notice>
</template>
