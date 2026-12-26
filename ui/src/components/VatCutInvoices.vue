<script setup lang="ts">
/**
 * Issue 258: 8 % invoices dated after the rate ended: those to check, then
 * the sales kept at 8 % for their delivery day, whose VAT may belong in an
 * earlier period's return. On the VAT return, and on the VAT invoice lists
 * (issue 397).
 */
import { computed } from 'vue';
import { day } from '../lib/format';
import { t } from '../lib/session';
import type { VatReturn } from '../lib/vatReturn';

const props = defineProps<{
  invoices: NonNullable<VatReturn['vatCut']>['invoices'];
}>();
const lists = computed(() =>
  [
    {
      key: 'ended',
      why: 'vatReturn.cutWhy',
      rows: props.invoices.filter((i) => i.ended),
    },
    {
      key: 'kept',
      why: 'vatReturn.cutKept',
      rows: props.invoices.filter((i) => !i.ended),
    },
  ].filter((l) => l.rows.length)
);
</script>

<template>
  <section v-if="lists.length" class="space-y-1" data-test="vat-return-cut">
    <h2 class="text-lg font-semibold">{{ t('vatReturn.cutTitle') }}</h2>
    <template v-for="l in lists" :key="l.key">
      <p class="text-sm">{{ t(l.why) }}</p>
      <ul
        class="list-disc space-y-1 pl-5 text-sm"
        :data-test="`vat-return-cut-${l.key}`"
      >
        <li
          v-for="i in l.rows"
          :key="`${i.schemaName}/${i.name}`"
          class="wrap-anywhere"
        >
          {{ i.name }}, {{ i.party }}, {{ day(i.invoiceDate) }}
        </li>
      </ul>
    </template>
  </section>
</template>
