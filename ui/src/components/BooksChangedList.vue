<script setup lang="ts">
/**
 * Issue 361: which documents, accounts, settings and the like another program
 * changed, their dates and what was found, closed at first: kept with a closing or with what the owner
 * accepted, and for whoever may only look. The first 50.
 */
import {
  dateWords,
  nameWords,
  whatWords,
  type ChangedOutside,
} from '../lib/booksCheck';
import { num, when } from '../lib/format';
import { t } from '../lib/session';

defineProps<{ documents: ChangedOutside[]; count: number }>();
</script>

<template>
  <details class="text-sm" data-test="books-changed-list">
    <summary class="cursor-pointer text-text-muted">
      {{ t('booksCheck.list') }}
    </summary>
    <ul class="mt-1 space-y-1 pl-4">
      <li v-for="(d, i) in documents" :key="i" class="break-words">
        <router-link
          v-if="d.schemaName && d.name && !d.basic"
          :to="{
            name: 'document',
            params: { schemaName: d.schemaName, name: d.name },
          }"
          class="link wrap-anywhere"
          >{{ d.name }}</router-link
        ><template v-else>{{ nameWords(d) }}</template
        >:<template v-if="!d.basic || d.date || d.now">
          {{ dateWords(d) }}.</template
        >
        {{ whatWords(d) }}.
        <span class="text-text-muted">{{
          t('booksCheck.since', { at: when(d.since) })
        }}</span>
      </li>
    </ul>
    <p v-if="count > documents.length">
      {{
        t('booksCheck.first50', {
          count: num(count),
          shown: num(documents.length),
        })
      }}
    </p>
  </details>
</template>
