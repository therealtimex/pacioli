<script setup lang="ts">
/**
 * Issue 287, part 2b: what follows from the last day a company stopped or
 * started deducting VAT, under the row that decided it: what the last return
 * left (gone once account 133 is empty), or that what was bought before the
 * day keeps its VAT in the cost. With the way to the accountant's list.
 */
import type { InputVatChange } from '../lib/api';
import { amt, day } from '../lib/format';
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

defineProps<{ change: InputVatChange }>();
</script>

<template>
  <Notice level="note" data-test="input-vat-change">
    <template v-if="change.left">{{
      t('vatMethodRow.left', {
        amount: amt(change.left.amount),
        date: day(change.left.date),
      })
    }}</template>
    <template v-else>{{
      t('vatMethodRow.started', { date: day(change.startedOn) })
    }}</template>
    <template #action>
      <router-link :to="{ name: 'purchase-vat' }" class="link">{{
        t('purchaseVat.title')
      }}</router-link>
    </template>
  </Notice>
</template>
