<script setup lang="ts">
/**
 * One document's line in a batch: date, party (a journal entry's remark or
 * first account), what kind, and its total, from the stored snapshot.
 */
import { computed } from 'vue';
import type { DocumentSummaryLine } from '../lib/view';
import { t } from '../lib/session';
import { amt } from '../lib/format';

const props = defineProps<{ line: DocumentSummaryLine }>();
const total = computed(() =>
  props.line.total === null
    ? ''
    : [amt(props.line.total, props.line.currency), props.line.currency]
        .filter(Boolean)
        .join(' ')
);
</script>

<template>
  <span class="whitespace-nowrap text-gray-700" data-test="item-date">{{
    line.date ?? ''
  }}</span>
  <span class="min-w-0 break-words" data-test="item-what">
    {{ line.what ?? '' }}
    <span v-if="line.tag" class="text-xs text-gray-600"
      >({{ t(line.tag) }})</span
    >
  </span>
  <!-- Totals line up on the right, before "Show content". -->
  <span
    class="ml-auto num whitespace-nowrap font-medium"
    data-test="item-total"
    >{{ total }}</span
  >
</template>
