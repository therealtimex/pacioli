<script setup lang="ts">
/**
 * Issue 419: with the numbers, Pacioli has figures for months that are filed
 * already. What to compare: folded before the yes, open after it.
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
    <p v-if="!now" class="mt-1">{{ t('vatNumbers.compareAfter') }}</p>
    <component :is="now ? 'div' : 'details'" class="mt-1">
      <summary v-if="!now" class="cursor-pointer">
        {{ t('vatNumbers.compareHow') }}
      </summary>
      <p class="mt-1">
        {{ t(now ? 'vatNumbers.compareNow' : 'vatNumbers.compare') }}
      </p>
      <ul class="mt-1 list-disc pl-5">
        <li>{{ t('vatNumbers.tooLittle') }}</li>
        <li>{{ t('vatNumbers.tooMuch') }}</li>
      </ul>
      <p class="mt-1">{{ t('vatNumbers.same') }}</p>
    </component>
  </Notice>
</template>
