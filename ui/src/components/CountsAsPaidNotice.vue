<script setup lang="ts">
/**
 * Issue 420: a payment, or an entry, that pays an invoice of an old file with
 * the nearest whole amount: the invoice counts as paid in full, and the rest is
 * a rounding difference (agent-tools/countsAsPaid.ts). A plain fact above the
 * decision, and on the draft's own page. An entry that moves tax too isn't
 * routine: it asks for attention, before the others. It never refuses.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import type { CountsAsPaid } from '../lib/view';
import CountsAsPaidLine from './CountsAsPaidLine.vue';
import FirstFive from './FirstFive.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** `name` and `schemaName` in a batch: the payment or the entry. */
  documents: {
    schemaName?: string;
    name?: string;
    countsAsPaid: CountsAsPaid;
  }[];
}>();
const groups = computed(() =>
  [true, false]
    .map((tax) => ({
      tax,
      documents: props.documents.filter(
        ({ countsAsPaid }) => countsAsPaid.tax.length > 0 === tax
      ),
    }))
    .filter(({ documents }) => documents.length)
);
const needs = computed(
  () => props.documents.find((x) => x.countsAsPaid.needs)?.countsAsPaid.needs
);
</script>

<template>
  <Notice
    v-for="{ tax, documents: these } in groups"
    :key="String(tax)"
    :level="tax ? 'attention' : 'note'"
    :data-test="tax ? 'counts-as-paid-tax' : 'counts-as-paid'"
  >
    <FirstFive v-if="these[0].name" :items="these">
      <template #default="{ item }"
        ><CountsAsPaidLine v-bind="item"
      /></template>
    </FirstFive>
    <CountsAsPaidLine v-else v-bind="these[0]" />
    <span
      v-if="needs && !tax"
      class="mt-2 block"
      data-test="counts-as-paid-needs"
      >{{ t('countsAsPaid.needs', { needs }) }}</span
    >
  </Notice>
</template>
