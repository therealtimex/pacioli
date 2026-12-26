<script setup lang="ts">
/**
 * Issue 258: a draft sale that may bill its customer twice for one period of a
 * recurring sale. The server words it in the three languages
 * (agent-tools/billedTwice.ts). In a batch what to do comes first and once, as
 * it is for the whole batch, and two drafts of it that name each other are
 * said on one line. Display only.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import type { BilledTwice } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval or a draft; a batch's, each with its document. */
const props = defineProps<{ notes: BilledTwice[] }>();
const said = (w: BilledTwice['words']) => w[session.lang] ?? w.en;
const inBatch = computed(() => props.notes.some((n) => n.name));
const isSaid = (name: string) =>
  props.notes.some((n) => n.recurring && n.name === name);
const rows = computed(() =>
  props.notes.filter(
    (n) => n.recurring || !n.others.every((o) => isSaid(o.name))
  )
);
const text = (n: BilledTwice) =>
  n.name ? `${n.name}. ${said(n.words)}` : `${said(n.words)} ${said(n.todo)}`;
const documents = (n: BilledTwice) => [
  ...[...(n.name ? [n.name] : []), ...n.others.map((o) => o.name)].map(
    (name) => ({ schemaName: 'SalesInvoice', name })
  ),
  ...(n.requests ?? []).map((name) => ({ schemaName: 'AgentApproval', name })),
];
</script>

<template>
  <Notice v-if="notes.length" level="attention" data-test="billed-twice">
    <template #title
      ><span tabindex="-1" data-test="billed-twice-heading">{{
        t('billedTwice.title')
      }}</span></template
    >
    <p v-if="inBatch" class="mb-2" data-test="billed-twice-todo">
      {{ said(notes[0].todo) }}
    </p>
    <p
      v-for="(n, i) in rows"
      :key="i"
      :class="['break-words', { 'mt-2': i > 0 }]"
      data-test="billed-twice-row"
    >
      <LinkedText :text="text(n)" :documents="documents(n)" />
    </p>
  </Notice>
</template>
