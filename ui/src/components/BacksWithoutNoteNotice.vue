<script setup lang="ts">
/**
 * Issue 379: Month end, in every country: goods that went back to the supplier
 * after their bill, with no debit note yet (models/inventory/waitingNotes.ts).
 * The amount is with VAT: what the supplier owes. It stops nothing.
 * Issue 425: of goods that a bill may not have, it says so (`ifOn`).
 * Issue 459: an average is "about" that amount (`isAverage`).
 */
import { amt, day } from '../lib/format';
import type { BacksWithoutNote } from '../lib/periodClose';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ list: BacksWithoutNote; currency: string }>();
type Row = BacksWithoutNote['documents'][number];
const amount = (x: Row) => {
  const owed = amt(x.owed, props.currency);
  return x.isAverage ? t('close.withoutNote.about', { amount: owed }) : owed;
};
const line = (x: Row) =>
  t(`close.withoutNote.${x.isPaid ? 'paid' : x.open ? 'part' : 'unpaid'}`, {
    back: x.name,
    party: x.party,
    goods: x.goods
      .map((g) =>
        t('close.waiting.goods', { units: String(g.units), item: g.item })
      )
      .join(', '),
    amount: amount(x),
    ...(x.open ? { open: amt(x.open, props.currency) } : {}),
  });
const links = (x: Row) => [
  { schemaName: 'PurchaseReceipt', name: x.name },
  ...x.later.map((n) => ({ schemaName: 'PurchaseInvoice', name: n.name })),
  ...(x.ifOn ?? []).map((n) => ({
    schemaName: 'PurchaseInvoice',
    name: n.bill,
  })),
];
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.withoutNote.title', { count: String(list.count) })"
    data-test="backs-without-note"
  >
    <ul class="mt-2 list-disc space-y-1 pl-5">
      <li v-for="x in list.documents" :key="x.name">
        <LinkedText :text="line(x)" :documents="links(x)" />
        <p v-if="x.isAverage" class="mt-1">
          {{ t('close.withoutNote.average') }}
        </p>
        <p v-for="n in x.ifOn ?? []" :key="n.bill + n.item" class="mt-1">
          <LinkedText
            :text="t('close.withoutNote.ifOn', n)"
            :documents="links(x)"
          />
        </p>
        <p v-for="n in x.later" :key="n.name" class="mt-1">
          <LinkedText
            :text="
              t('close.withoutNote.laterNote', {
                note: n.name,
                date: day(n.date),
              })
            "
            :documents="links(x)"
          />
        </p>
      </li>
    </ul>
    <p class="mt-3">{{ t('close.withoutNote.ask') }}</p>
  </Notice>
</template>
