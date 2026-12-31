<script setup lang="ts">
/**
 * Issue 440: an amount of a goods return to a supplier can stay on the cost of
 * goods sold (agent-tools/restStays.ts): beside a customer's return, beside
 * the cancel of a sale, and at Month end. The words are the server's.
 * With a `title` of its own also for issue 443: goods returns that left the
 * stock a value outside its prices, for issue 451: a customer's return that
 * was posted the wrong way round, for issue 467: a cancel after sales, and for
 * issues 258 and 462: goods that left after a VAT rate ended.
 */
import { computed } from 'vue';
import type { RestStaysView } from '../../../agent-tools/viewTypes';
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import FirstFive from './FirstFive.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ rests: RestStaysView; title?: string }>();
/** Its paragraphs; lines "1. …", "2. …" after each other are one list. */
const parts = computed(() => {
  const out: (string | string[])[] = [];
  for (const line of wordsIn(props.rests.words, session.lang).split('\n')) {
    const step = /^\d\. (.*)$/.exec(line)?.[1];
    const last = out[out.length - 1];
    if (step === undefined) out.push(line);
    else if (Array.isArray(last)) last.push(step);
    else out.push([step]);
  }
  return out;
});
</script>

<template>
  <Notice
    level="attention"
    :title="title ?? t('restStays.title')"
    data-test="rest-stays"
  >
    <FirstFive v-slot="{ item }" :items="rests.lines">
      {{ wordsIn(item, session.lang) }}
    </FirstFive>
    <template v-for="(p, i) in parts" :key="i">
      <ol v-if="Array.isArray(p)" class="mt-2 list-decimal space-y-1 pl-5">
        <li v-for="step in p" :key="step">{{ step }}</li>
      </ol>
      <p v-else class="mt-2">{{ p }}</p>
    </template>
  </Notice>
</template>
