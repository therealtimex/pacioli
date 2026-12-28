<script setup lang="ts">
/**
 * Issue 432, Month end: invoices in another currency that Frappe Books recorded
 * a payment on and that were then paid in Pacioli too, for more than they come
 * to (agent-tools/foreignPaidTwice.ts). Only a reminder: it stops nothing. On the
 * invoice's own page also a little too much, that the rate can explain.
 */
import { computed } from 'vue';
import { lineRate } from '../lib/bankRate';
import { amt } from '../lib/format';
import type { ForeignPaidTwiceList } from '../lib/periodClose';
import { session, t } from '../lib/session';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  list: ForeignPaidTwiceList;
  /** On the page of its one invoice. */
  onInvoice?: boolean;
}>();
/** Up to a tenth of what was recorded: more likely only another rate. */
const little = computed(() => {
  const [x] = props.list.invoices;
  return props.onInvoice && !x.exact && !(+x.tooMuch > +x.old / 10);
});
const lines = computed(() =>
  props.list.invoices.map((x) => {
    const money = (amount: string) =>
      `${amt(amount, x.currency)} ${x.currency}`;
    const payments = x.payments.join(', ');
    const inWords = (rate: string) =>
      lineRate(rate, x.currency, session.company?.currency);
    const said = t(`close.paidTwice.${x.exact ? 'all' : 'part'}`, {
      invoice: x.name,
      total: x.sentBack
        ? t('close.paidTwice.lessSentBack', {
            total: money(x.total),
            sentBack: money(x.sentBack),
          })
        : money(x.total),
      payments,
      old: money(x.old),
      entries: x.entries.join(', '),
      paid: money(x.paid),
      tooMuch: money(x.tooMuch),
    });
    const rate =
      x.rates &&
      t('close.paidTwice.rate', {
        payments,
        needed: inWords(x.rates.needed),
        invoice: inWords(x.rates.invoice),
      });
    return {
      text: rate ? `${said} ${rate}` : said,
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
  <Notice v-if="little" level="note" data-test="foreign-paid-twice">
    <LinkedText v-bind="lines[0]" />
  </Notice>
  <Notice
    v-else
    level="attention"
    :title="
      onInvoice
        ? t('close.paidTwice.titleOne')
        : t('close.paidTwice.title', { count: String(list.count) })
    "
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
