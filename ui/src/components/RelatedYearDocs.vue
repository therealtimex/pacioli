<script setup lang="ts">
/**
 * issue 111 A (task vn11; Product/UX ask 12): the documents behind a figure
 * on the year's related-party page, closed at first, open on paper. The
 * words after each document are the caller's.
 */
import { tn } from '../lib/session';
import { day } from '../lib/format';

defineProps<{
  documents: {
    schemaName: string;
    name: string;
    date: string;
    words: string;
  }[];
  /** The sheet is being printed: every list is open. */
  open?: boolean;
}>();
</script>

<template>
  <details class="text-sm" :open="open || undefined" data-test="rel-year-docs">
    <summary class="cursor-pointer text-text-muted">
      {{ tn('relYear.docs', documents.length, { count: documents.length }) }}
    </summary>
    <ul class="mt-1 space-y-1 pl-4">
      <li v-for="(d, i) in documents" :key="i">
        <router-link
          :to="{
            name: 'document',
            params: { schemaName: d.schemaName, name: d.name },
          }"
          class="link wrap-anywhere"
          >{{ d.name }}</router-link
        >{{ ' ' }}<span class="whitespace-nowrap">{{ day(d.date) }}</span
        >{{ ' ' }}<span class="wrap-anywhere">{{ d.words }}</span>
      </li>
    </ul>
  </details>
</template>
