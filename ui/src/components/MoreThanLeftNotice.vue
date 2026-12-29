<script setup lang="ts">
/**
 * A draft invoice made from a shipment that has more units than its whole
 * order has left to invoice (agent-tools/moreThanLeft.ts words it). In a batch
 * each draft is named, and what to do comes once, at the end. Display only.
 */
import { wordsIn } from '../lib/household';
import { moreThanLeftTitle } from '../lib/moreThanLeft';
import { session, t } from '../lib/session';
import type { MoreThanLeft } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval; a batch's, each with its document. */
defineProps<{ notes: MoreThanLeft[] }>();
const links = (n: MoreThanLeft) => [
  ...(n.name ? [{ schemaName: 'SalesInvoice', name: n.name }] : []),
  { schemaName: 'SalesOrder', name: n.order },
  ...n.notes.map((name) => ({ schemaName: 'SalesInvoice', name })),
];
</script>

<template>
  <Notice v-if="notes.length" level="attention" data-test="more-than-left">
    <template #title
      ><span tabindex="-1" data-test="more-than-left-heading">{{
        t(moreThanLeftTitle(notes))
      }}</span></template
    >
    <p
      v-for="(n, i) in notes"
      :key="i"
      :class="['wrap-anywhere', { 'mt-2': i > 0 }]"
      data-test="more-than-left-row"
    >
      <LinkedText
        :text="
          n.name
            ? t('moreThanLeft.inBatch', {
                name: n.name,
                fact: wordsIn(n.fact, session.lang),
              })
            : wordsIn(n.fact, session.lang)
        "
        :documents="links(n)"
      />
    </p>
    <p class="mt-2" data-test="more-than-left-todo">
      {{ wordsIn(notes[0].todo, session.lang) }}
    </p>
  </Notice>
</template>
