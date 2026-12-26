<script setup lang="ts">
/**
 * Issue 258: a draft sale that may bill its customer twice for one period of a
 * recurring sale. The server words it in the three languages
 * (agent-tools/billedTwice.ts). Display only.
 */
import { session, t } from '../lib/session';
import type { BilledTwice } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval or a draft; a batch's, each with its document. */
defineProps<{ notes: BilledTwice[] }>();
const text = (n: BilledTwice) =>
  (n.name ? `${n.name}. ` : '') + (n.words[session.lang] ?? n.words.en);
const documents = (n: BilledTwice) =>
  [...(n.name ? [n.name] : []), ...n.others.map((o) => o.name)].map((name) => ({
    schemaName: 'SalesInvoice',
    name,
  }));
</script>

<template>
  <Notice v-if="notes.length" level="attention" data-test="billed-twice">
    <p
      v-for="(n, i) in notes"
      :key="i"
      :class="['break-words', { 'mt-2': i > 0 }]"
      data-test="billed-twice-row"
    >
      <LinkedText :text="text(n)" :documents="documents(n)" />
    </p>
    <p v-if="notes[0].name" class="mt-2" data-test="billed-twice-batch">
      {{ t('billedTwice.batch') }}
    </p>
  </Notice>
</template>
