<script setup lang="ts">
/**
 * Issue 378: the rate of a document in another currency beside the books'
 * rate, on its request and in a batch, before it is approved. More than 5
 * percent apart: a notice that says which way, and what to check it against.
 * Said by the amount, not by the rate: a đồng rate as the bank prints it goes
 * up when the đồng is worth less.
 */
import type { RateCheckView } from '../../../agent-tools/viewTypes';
import { rateInWords } from '../lib/bankRate';
import { documentTypeName } from '../lib/docTypes';
import { day } from '../lib/format';
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

defineProps<{
  rates: RateCheckView[];
  /** The books' currency. */
  currency: string | null;
}>();
</script>

<template>
  <div class="text-sm space-y-2 min-w-0" data-test="rate-check">
    <div v-for="r in rates" :key="r.currency" class="space-y-1 break-words">
      <p>{{ t('rateCheck.own', { rate: rateInWords(r.own) }) }}</p>
      <p v-if="r.books" data-test="rate-check-books">
        {{
          t('rateCheck.books', {
            rate: rateInWords(r.books),
            date: day(r.books.document.date),
          })
        }}
        <router-link
          :to="{
            name: 'document',
            params: {
              schemaName: r.books.document.schemaName,
              name: r.books.document.name,
            },
          }"
          class="link"
          >{{ documentTypeName(t, r.books.document.schemaName) }}
          {{ r.books.document.name }}</router-link
        >
      </p>
      <p v-else data-test="rate-check-none">
        {{ t('rateCheck.none', { currency: r.currency }) }}
      </p>
      <Notice v-if="r.direction" level="attention" data-test="rate-check-far">{{
        t(`rateCheck.${r.direction}`, { currency: currency ?? '' })
      }}</Notice>
    </div>
  </div>
</template>
