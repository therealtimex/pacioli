<script setup lang="ts">
/**
 * Issue 293: before bills of 5 million đồng or more are paid in cash, what it
 * may cost in tax. Directly above the decision, and on the draft's own page.
 * It never refuses: the cash may be paid already.
 */
import { computed } from 'vue';
import { amt, day } from '../lib/format';
import { cashCostWords, sumCashCosts } from '../lib/notByBank';
import { t } from '../lib/session';
import type { CashCost } from '../lib/view';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ costs: CashCost[] }>();
const bills = computed(() => sumCashCosts(props.costs).bills);
type Bill = CashCost['bills'][number];
const words = (b: Bill) =>
  [
    t('cashCost.bill', {
      bill: b.bill,
      party: b.party,
      day: day(b.day),
      amount: amt(b.amount, 'VND'),
    }),
    ...(b.sameDay.length
      ? [t('cashCost.sameDay', { bills: b.sameDay.join(', ') })]
      : []),
  ].join(' ');
const documents = (b: Bill) =>
  [b.bill, ...b.sameDay].map((name) => ({
    schemaName: 'PurchaseInvoice',
    name,
  }));
</script>

<template>
  <Notice
    v-if="bills.length"
    level="attention"
    :title="t('cashCost.title')"
    data-test="cash-cost"
  >
    <p
      v-for="(line, k) in cashCostWords(costs, t)"
      :key="k"
      class="break-words"
    >
      {{ line }}
    </p>
    <FirstFive :items="bills" class="mt-1">
      <template #default="{ item }">
        <LinkedText :text="words(item)" :documents="documents(item)" />
      </template>
    </FirstFive>
  </Notice>
</template>
