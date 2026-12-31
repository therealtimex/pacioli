<script setup lang="ts">
/**
 * Issue 440: an amount of a goods return to a supplier can stay on the cost of
 * goods sold (agent-tools/restStays.ts): beside a customer's return, beside
 * the cancel of a sale, and at Month end. The words are the server's.
 * With a `title` of its own also for issue 443: goods returns that left the
 * stock a value outside its prices, for issue 451: a customer's return that
 * was posted the wrong way round, for issue 467: a cancel after sales, and for
 * issues 258 and 462: goods that left after a VAT rate ended.
 * `folds`: the first paragraph, what to do, stays in sight, and the others are
 * one press away; on paper they stand open.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { RestStaysView } from '../../../agent-tools/viewTypes';
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import FirstFive from './FirstFive.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  rests: RestStaysView;
  title?: string;
  folds?: boolean;
}>();
const heading = computed(
  () =>
    props.title ??
    (props.rests.title
      ? wordsIn(props.rests.title, session.lang)
      : t('restStays.title'))
);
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
const inSight = computed(() =>
  props.folds ? parts.value.slice(0, 1) : parts.value
);
const folded = computed(() => (props.folds ? parts.value.slice(1).flat() : []));

const fold = ref<HTMLDetailsElement | null>(null);
let shut = false;
const unfold = () => {
  shut = !!fold.value && !fold.value.open;
  if (shut && fold.value) fold.value.open = true;
};
const refold = () => {
  if (shut && fold.value) fold.value.open = false;
  shut = false;
};
const win = typeof window === 'undefined' ? null : window;
onMounted(() => {
  win?.addEventListener?.('beforeprint', unfold);
  win?.addEventListener?.('afterprint', refold);
});
onBeforeUnmount(() => {
  win?.removeEventListener?.('beforeprint', unfold);
  win?.removeEventListener?.('afterprint', refold);
});
</script>

<template>
  <Notice level="attention" :title="heading" data-test="rest-stays">
    <FirstFive v-slot="{ item }" :items="rests.lines">
      {{ wordsIn(item, session.lang) }}
    </FirstFive>
    <template v-for="(p, i) in inSight" :key="i">
      <ol v-if="Array.isArray(p)" class="mt-2 list-decimal space-y-1 pl-5">
        <li v-for="step in p" :key="step">{{ step }}</li>
      </ol>
      <p v-else class="mt-2">{{ p }}</p>
    </template>
    <details
      v-if="folded.length"
      ref="fold"
      class="mt-2"
      data-test="rest-stays-more"
    >
      <summary class="cursor-pointer">{{ t('close.stockDetails') }}</summary>
      <p v-for="p in folded" :key="p" class="mt-2">{{ p }}</p>
    </details>
  </Notice>
</template>
