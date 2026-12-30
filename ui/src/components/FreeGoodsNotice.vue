<script setup lang="ts">
/**
 * Issue 422: goods that came free and that the supplier's bill leaves out,
 * while more of them is still to come. The server words it in the three
 * languages (agent-tools/freeGoodsNote.ts): on the bill's draft a question, on
 * the draft of the receipt for the rest what it lacks, and at Month end what is
 * left. Issue 425: at Month end also goods that went back before their bill
 * (agent-tools/backBeforeBill.ts). Display only: nothing is stopped.
 */
import { session, t } from '../lib/session';
import type { FreeGoods } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** One on an approval or a draft; a batch's, each with its document. */
  notes: FreeGoods[];
  /** At Month end: how many there are. */
  count?: number;
  isBackBefore?: boolean;
}>();
/** What it is, what to do and what not to do, each on a line of its own. */
const lines = (n: FreeGoods) =>
  ((n.name ? `${n.name}. ` : '') + (n.words[session.lang] ?? n.words.en)).split(
    '\n'
  );
const documents = (n: FreeGoods) => [
  ...(n.name && n.schemaName
    ? [{ schemaName: n.schemaName, name: n.name }]
    : []),
  ...n.documents,
];
const title = () =>
  props.count === undefined
    ? t('freeGoods.title')
    : t(props.isBackBefore ? 'backBefore.left' : 'freeGoods.left', {
        count: String(props.count),
      });
</script>

<template>
  <Notice
    v-if="notes.length"
    level="attention"
    :title="title()"
    :data-test="isBackBefore ? 'back-before' : 'free-goods'"
  >
    <div
      v-for="(n, i) in notes"
      :key="i"
      :class="['break-words', { 'mt-4': i > 0 }]"
      data-test="free-goods-row"
    >
      <p v-for="(line, k) in lines(n)" :key="k" :class="{ 'mt-2': k > 0 }">
        <LinkedText :text="line" :documents="documents(n)" />
      </p>
    </div>
  </Notice>
</template>
