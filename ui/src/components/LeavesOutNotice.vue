<script setup lang="ts">
/**
 * A draft invoice made from a shipment that has fewer units than are left to
 * invoice of it (agent-tools/leavesOut.ts words it). In a batch each draft is
 * named, and what to do comes once, at the end. Display only.
 */
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import type { LeavesOut } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval; a batch's, each with its document. */
defineProps<{ notes: LeavesOut[] }>();
const links = (n: LeavesOut) => [
  ...(n.name ? [{ schemaName: 'SalesInvoice', name: n.name }] : []),
  { schemaName: 'Shipment', name: n.shipment },
];
</script>

<template>
  <Notice v-if="notes.length" level="attention" data-test="leaves-out">
    <template #title
      ><span tabindex="-1" data-test="leaves-out-heading">{{
        t('leavesOut.title')
      }}</span></template
    >
    <p
      v-for="(n, i) in notes"
      :key="i"
      :class="['wrap-anywhere', { 'mt-2': i > 0 }]"
      data-test="leaves-out-row"
    >
      <LinkedText
        :text="
          n.name
            ? t('leavesOut.inBatch', {
                name: n.name,
                fact: wordsIn(n.fact, session.lang),
              })
            : wordsIn(n.fact, session.lang)
        "
        :documents="links(n)"
      />
    </p>
    <p class="mt-2" data-test="leaves-out-todo">
      {{ wordsIn(notes[0].todo, session.lang) }}
    </p>
  </Notice>
</template>
