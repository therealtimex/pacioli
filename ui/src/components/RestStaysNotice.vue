<script setup lang="ts">
/**
 * Issue 440: an amount of a goods return to a supplier can stay on the cost of
 * goods sold (agent-tools/restStays.ts): beside a customer's return, beside
 * the cancel of a sale, and at Month end. The words are the server's.
 * With a `title` of its own also for issue 443: goods returns that left the
 * stock a value outside its prices.
 */
import type { RestStaysView } from '../../../agent-tools/viewTypes';
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import FirstFive from './FirstFive.vue';
import Notice from './ui/Notice.vue';

defineProps<{ rests: RestStaysView; title?: string }>();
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
    <p
      v-for="(p, i) in wordsIn(rests.words, session.lang).split('\n')"
      :key="i"
      class="mt-2"
    >
      {{ p }}
    </p>
  </Notice>
</template>
