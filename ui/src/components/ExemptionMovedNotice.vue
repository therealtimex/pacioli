<script setup lang="ts">
/**
 * Issue 407 (United States): a draft sale whose customer's mark as exempt from
 * sales tax is another one now. The server words each in the three languages
 * (agent-tools/exemptionMoved.ts). A batch is decided whole, so what to do
 * with one of its sales comes first and once. Display only; that a Delegate
 * can't approve it is the server's check.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import type { ExemptionMoved } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval; a batch's, each with its document. */
const props = defineProps<{ notes: ExemptionMoved[] }>();
const inBatch = computed(() => props.notes.some((n) => n.name));
const said = (n: ExemptionMoved) => n.words[session.lang] ?? n.words.en;
const text = (n: ExemptionMoved) =>
  n.name ? `${n.name}. ${said(n)}` : said(n);
const documents = (n: ExemptionMoved) =>
  n.name ? [{ schemaName: 'SalesInvoice', name: n.name }] : [];
</script>

<template>
  <Notice v-if="notes.length" level="attention" data-test="exemption-moved">
    <template #title
      ><span tabindex="-1" data-test="exemption-moved-heading">{{
        t('exemptionMoved.title')
      }}</span></template
    >
    <p v-if="inBatch" class="mb-2" data-test="exemption-moved-todo">
      {{ t('exemptionMoved.batch') }}
    </p>
    <p
      v-for="(n, i) in notes"
      :key="i"
      :class="['break-words', { 'mt-2': i > 0 }]"
      :data-kind="n.kind"
      data-test="exemption-moved-row"
    >
      <LinkedText :text="text(n)" :documents="documents(n)" />
    </p>
  </Notice>
</template>
