<script setup lang="ts">
/**
 * Task small75: a shipment has its invoice's date, because the agent gave no
 * other. A plain note: most goods do leave on that day.
 */
import { computed } from 'vue';
import { day } from '../lib/format';
import { t } from '../lib/session';
import type { DatedAsInvoice } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval; a batch's, each with its shipment. */
const props = defineProps<{ notes: DatedAsInvoice[] }>();
const NAMED = 10;
const batch = computed(() => props.notes.some((n) => n.name));
const names = computed(() => props.notes.map((n) => n.name ?? n.invoice));
const text = computed(() => {
  if (!batch.value)
    return t('datedAsInvoice.single', {
      date: day(props.notes[0].date),
      name: props.notes[0].invoice,
    });
  // Each with its day: which of them left on another?
  const shown = props.notes
    .slice(0, NAMED)
    .map((n) => `${n.name ?? ''} (${day(n.date)})`)
    .join(', ');
  const count = names.value.length - NAMED;
  return t('datedAsInvoice.batch', {
    names: count > 0 ? t('notesChanged.more', { names: shown, count }) : shown,
  });
});
const links = computed(() =>
  names.value.slice(0, NAMED).map((name) => ({
    schemaName: batch.value ? 'Shipment' : 'SalesInvoice',
    name,
  }))
);
</script>

<template>
  <Notice v-if="notes.length" level="note" data-test="dated-as-invoice">
    <LinkedText :text="text" :documents="links" />
  </Notice>
</template>
