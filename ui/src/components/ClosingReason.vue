<script setup lang="ts">
/**
 * ui r168 (core2 r167; Product/UX words-r167): why a year-end close is out
 * of date. English, or a close without facts (any US close, an older
 * server), or a side that can't be told: the server's clause, marked
 * English. A Vietnamese close in vi or pl: the reason in the page's words
 * from its facts, several accounts as a real list of five at most.
 */
import { computed } from 'vue';
import { session } from '../lib/session';
import { sinceSentence, type ClosingStale } from '../lib/view';
import { vnCloseWords } from '../lib/vnClose';

const props = defineProps<{
  stale: ClosingStale;
  /**
   * ui r170 (words-r170 Q1): the reason is this other entry's, after "…
   * is out of date:": named where it said "this entry", lowercase.
   */
  named?: string;
}>();

const words = computed(() =>
  session.lang === 'en'
    ? null
    : vnCloseWords(props.stale.facts, { named: props.named })
);
/** The server's clause: a sentence, or after a colon as it comes. */
const english = computed(() =>
  props.named
    ? `${props.stale.since}${/[.!?]$/.test(props.stale.since) ? '' : '.'}`
    : sinceSentence(props.stale.since)
);
</script>

<template>
  <span
    v-if="!words"
    lang="en"
    data-test="closing-reason"
    data-words="server"
    >{{ english }}</span
  >
  <span
    v-else-if="!words.lines.length"
    data-test="closing-reason"
    data-words="facts"
    >{{ words.lead }}</span
  >
  <div v-else data-test="closing-reason" data-words="facts">
    <p>{{ words.lead }}</p>
    <ul class="list-disc pl-5">
      <li
        v-for="(line, i) in words.lines"
        :key="i"
        data-test="closing-reason-line"
      >
        {{ line }}
      </li>
    </ul>
    <p v-if="words.more" data-test="closing-reason-more">{{ words.more }}</p>
  </div>
</template>
