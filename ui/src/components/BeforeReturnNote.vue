<script setup lang="ts">
/**
 * Issue 478: a stock document dated before goods went back to the supplier,
 * with that return in the books already, can cost its goods at the price of
 * units that went back. This names the returns. Read live, not part of what is signed.
 */
import { day } from '../lib/format';
import { t } from '../lib/session';
import type { BeforeReturnView } from '../lib/view';
import FirstFive from './FirstFive.vue';
import Notice from './ui/Notice.vue';

defineProps<{ rows: BeforeReturnView[] }>();
const words = (row: BeforeReturnView) =>
  t('beforeReturn.line', {
    item: row.item,
    date: day(row.date),
    return: row.return,
    returnDate: day(row.returnDate),
  });
</script>

<template>
  <!-- In a box of its own: a Notice is as wide as its parent, so a margin set
       on it (a batch's row) would push it out of the card. -->
  <div>
    <Notice
      level="attention"
      :title="t('beforeReturn.title')"
      data-test="before-return-note"
    >
      <p v-if="rows.length === 1" class="break-words">{{ words(rows[0]) }}</p>
      <FirstFive v-else :items="rows">
        <template #default="{ item }">{{ words(item) }}</template>
      </FirstFive>
      <p class="mt-1">{{ t('beforeReturn.approve') }}</p>
    </Notice>
  </div>
</template>
