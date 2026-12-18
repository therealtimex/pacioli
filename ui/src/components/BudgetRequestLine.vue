<script setup lang="ts">
/**
 * Issue 233 round 2 (Product/UX PRODUCTUX-233, -233b-approval S3-4): a
 * draft budget's approval request on its card: waiting, rejected with the
 * reason, lapsed, or not asked yet; linking the request when there is one.
 * Nothing for a budget that isn't a draft.
 */
import { computed } from 'vue';
import { budgetRequestWords, type BudgetSummary } from '../lib/budgets';
import { t } from '../lib/session';

const props = defineProps<{ budget: BudgetSummary }>();
const words = computed(() => budgetRequestWords(props.budget));
</script>

<template>
  <p
    v-if="words"
    class="text-sm text-text-muted break-words"
    :data-request="words.key"
    data-test="budget-request"
  >
    <router-link
      v-if="words.id"
      class="link"
      :to="{ name: 'detail', params: { id: words.id } }"
      >{{ t(words.key, { reason: words.reason ?? '' }) }}</router-link
    >
    <template v-else>{{ t(words.key) }}</template>
  </p>
</template>
