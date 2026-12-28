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
import { rateHeading } from '../lib/rateCheck';
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

defineProps<{
  rates: RateCheckView[];
  /** It couldn't be worked out. */
  unavailable?: boolean;
  /** Its place in a batch, for the jump from above the decision. */
  position?: number;
  /** The books' currency. */
  currency: string | null;
}>();
</script>

<template>
  <div class="text-sm space-y-2 min-w-0" data-test="rate-check">
    <p class="font-semibold">
      <span tabindex="-1" :data-test="rateHeading(position)">{{
        t('rateCheck.title')
      }}</span>
    </p>
    <Notice
      v-if="unavailable"
      level="attention"
      data-test="rate-check-unavailable"
      >{{ t('rateCheck.unavailable') }}</Notice
    >
    <div v-for="r in rates" :key="r.currency" class="space-y-1 break-words">
      <p>{{ t('rateCheck.own', { rate: rateInWords(r.own) }) }}</p>
      <Notice v-if="r.isOne" level="attention" data-test="rate-check-one">{{
        t('rateCheck.atOne', { currency: r.currency, books: currency ?? '' })
      }}</Notice>
      <p v-if="r.books" data-test="rate-check-books">
        {{
          t(
            r.books.approved === false
              ? 'rateCheck.notApproved'
              : r.books.counts === false
              ? 'rateCheck.notCounted'
              : 'rateCheck.books',
            {
              rate: rateInWords(r.books),
              currency: r.currency,
              date: day(r.books.document.date),
            }
          )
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
      <Notice
        v-if="r.books?.isOne && !r.isOne"
        level="attention"
        data-test="rate-check-books-one"
        >{{ t('rateCheck.booksOne', { name: r.books.document.name }) }}</Notice
      >
      <Notice
        v-else-if="r.direction"
        level="attention"
        data-test="rate-check-far"
        >{{
          t(`rateCheck.${r.direction}`, { currency: currency ?? '' })
        }}</Notice
      >
    </div>
  </div>
</template>
