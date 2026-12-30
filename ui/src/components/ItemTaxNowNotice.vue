<script setup lang="ts">
/**
 * Lines of a draft sale or bill that have no tax, though their item has one
 * now: the tax may have been forgotten. The server words it
 * (agent-tools/itemTaxNow.ts). In a batch each document is named. Display only:
 * the person can still approve.
 */
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import type { ItemTaxNow } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval or a draft; a batch's, each with its document. */
defineProps<{ notes: ItemTaxNow[] }>();
const said = (n: ItemTaxNow) => {
  const fact = wordsIn(n.fact, session.lang);
  return n.name ? `${n.name}. ${fact}` : fact;
};
const documents = (n: ItemTaxNow) =>
  n.name && n.schemaName ? [{ schemaName: n.schemaName, name: n.name }] : [];
</script>

<template>
  <Notice v-if="notes.length" level="attention" data-test="item-tax-now">
    <template #title
      ><span tabindex="-1" data-test="item-tax-now-heading">{{
        t('itemTaxNow.title')
      }}</span></template
    >
    <div
      v-for="(n, i) in notes"
      :key="i"
      :class="['wrap-anywhere', { 'mt-3': i > 0 }]"
      data-test="item-tax-now-row"
    >
      <p><LinkedText :text="said(n)" :documents="documents(n)" /></p>
      <p class="mt-1" data-test="item-tax-now-question">
        {{ wordsIn(n.question, session.lang) }}
      </p>
    </div>
  </Notice>
</template>
