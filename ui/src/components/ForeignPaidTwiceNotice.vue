<script setup lang="ts">
/**
 * Issue 432, Month end: invoices in another currency that Frappe Books recorded
 * a payment on and that were then paid in Pacioli too, for more than they come
 * to (agent-tools/foreignPaidTwice.ts). Only a reminder: it stops nothing.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import type { ForeignPaidTwiceList } from '../lib/periodClose';
import { t } from '../lib/session';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ list: ForeignPaidTwiceList }>();
const lines = computed(() =>
  props.list.invoices.map((x) => {
    const money = (amount: string) => `${amt(amount, x.currency)} ${x.currency}`;
    return {
      text: t(`close.paidTwice.${x.exact ? 'all' : 'part'}`, {
        invoice: x.name,
        total: money(x.total),
        payments: x.payments.join(', '),
        old: money(x.old),
        entries: x.entries.join(', '),
        paid: money(x.paid),
        tooMuch: money(x.tooMuch),
      }),
      documents: [
        { schemaName: x.schemaName, name: x.name },
        ...x.payments.map((name) => ({ schemaName: 'Payment', name })),
        ...x.entries.map((name) => ({ schemaName: 'JournalEntry', name })),
      ],
    };
  })
);
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.paidTwice.title', { count: String(list.count) })"
    data-test="foreign-paid-twice"
  >
    <p v-if="lines.length === 1" class="break-words">
      <LinkedText v-bind="lines[0]" />
    </p>
    <FirstFive v-else :items="lines">
      <template #default="{ item }"><LinkedText v-bind="item" /></template>
    </FirstFive>
    <p class="mt-2">{{ t('close.paidTwice.next') }}</p>
  </Notice>
</template>
