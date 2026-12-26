<script setup lang="ts">
/**
 * Issue 258: sales delivered in one period and invoiced in another, and goods
 * delivered without an invoice. On which return their VAT belongs is the
 * accountant's to say: named here, and in no figure.
 */
import { computed } from 'vue';
import { amt, day } from '../lib/format';
import { t } from '../lib/session';
import type { SalesAcross, SalesAcrossPeriods } from '../lib/vatReturn';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ across: SalesAcrossPeriods }>();
/** How many a sentence names; it gives the count of the others. */
const SHOWN = 20;

function said(
  schemaName: string,
  rows: { name: string; date: string }[],
  count: number
) {
  const named = rows.slice(0, SHOWN);
  const more = count - named.length;
  return {
    names:
      named.map((r) => `${r.name} (${day(r.date)})`).join(', ') +
      (more > 0
        ? ` ${t('vatReturn.acrossMore', { count: String(more) })}`
        : ''),
    documents: named.map((r) => ({ schemaName, name: r.name })),
  };
}
function ofSales(key: string, x: SalesAcross) {
  const { names, documents } = said(
    'SalesInvoice',
    x.sales.map((s) => ({ name: s.name, date: s.invoiceDate })),
    x.count
  );
  const vars = { count: String(x.count), vat: amt(x.vat, x.currency), names };
  return { key, text: t(`vatReturn.${key}`, vars), documents };
}
const notices = computed(() => {
  const { invoicedLater, deliveredEarlier, notInvoiced } = props.across;
  const goods =
    notInvoiced && said('Shipment', notInvoiced.shipments, notInvoiced.count);
  return [
    ...(invoicedLater ? [ofSales('invoicedLater', invoicedLater)] : []),
    ...(deliveredEarlier
      ? [ofSales('deliveredEarlier', deliveredEarlier)]
      : []),
    ...(goods
      ? [
          {
            key: 'notInvoiced',
            text: t('vatReturn.notInvoiced', { names: goods.names }),
            documents: goods.documents,
          },
        ]
      : []),
  ];
});
</script>

<template>
  <Notice
    v-for="n in notices"
    :key="n.key"
    level="attention"
    :data-test="`vat-return-${n.key}`"
  >
    <LinkedText :text="n.text" :documents="n.documents" />
  </Notice>
</template>
