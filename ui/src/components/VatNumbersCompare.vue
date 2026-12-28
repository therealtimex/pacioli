<script setup lang="ts">
/**
 * Issue 419: with the numbers, Pacioli has figures for months that are filed
 * already. What to compare: said before the yes, and to be found after it.
 */
import Notice from './ui/Notice.vue';
import { t } from '../lib/session';

defineProps<{
  /** The accounts have their numbers: the returns can be opened now. */
  now?: boolean;
}>();
</script>

<template>
  <Notice level="attention" data-test="vat-numbers-filed-months">
    <p class="font-medium">{{ t('vatNumbers.filedMonths') }}</p>
    <p class="mt-1">
      {{ t(now ? 'vatNumbers.compareNow' : 'vatNumbers.compare') }}
    </p>
    <ul class="mt-1 list-disc pl-5">
      <li>{{ t('vatNumbers.tooLittle') }}</li>
      <li>{{ t('vatNumbers.tooMuch') }}</li>
    </ul>
    <p class="mt-1">{{ t('vatNumbers.same') }}</p>
  </Notice>
</template>
