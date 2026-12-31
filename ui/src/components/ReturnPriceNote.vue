<script setup lang="ts">
/**
 * Issue 489: goods go back to a supplier, and the return posts another amount
 * than its units at the prices it states. The posting shown and signed holds
 * the amount; this puts both beside each other. Read live, not part of what is
 * signed.
 */
import { amt } from '../lib/format';
import { t } from '../lib/session';
import type { ReturnPriceView } from '../lib/view';
import FirstFive from './FirstFive.vue';
import Notice from './ui/Notice.vue';

const props =
  defineProps<{ rows: ReturnPriceView[]; currency: string | null }>();
const keyOf = ({ posts }: ReturnPriceView) => {
  if (!Number(posts)) return 'returnPrice.nothing';
  return posts.startsWith('-') ? 'returnPrice.credits' : 'returnPrice.debits';
};
const words = (row: ReturnPriceView) =>
  t(keyOf(row), {
    item: row.item,
    account: row.account,
    posts: amt(row.posts.replace(/^-/, ''), props.currency),
    atPrice: amt(row.atPrice, props.currency),
  });
</script>

<template>
  <Notice
    level="attention"
    :title="t('returnPrice.title')"
    data-test="return-price-note"
  >
    <p v-if="rows.length === 1" class="break-words">{{ words(rows[0]) }}</p>
    <FirstFive v-else :items="rows">
      <template #default="{ item }">{{ words(item) }}</template>
    </FirstFive>
    <p class="mt-1">{{ t('returnPrice.approve') }}</p>
  </Notice>
</template>
