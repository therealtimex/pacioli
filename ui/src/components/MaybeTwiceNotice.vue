<script setup lang="ts">
/**
 * Issue 405: a draft invoice made from a shipment, or a shipment made from an
 * invoice, whose goods a posted document of its own may have already. The
 * server words each (agent-tools/maybeTwice.ts). Display only: a customer may
 * buy the same item again.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import type { MaybeTwice } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval; a batch's, each with its document. */
const props = defineProps<{ notes: MaybeTwice[] }>();
const rows = computed(() =>
  props.notes.flatMap((n) => {
    const own = n.name ? [{ schemaName: n.of, name: n.name }] : [];
    const before = n.name ? `${n.name}. ` : '';
    const rest = n.count - n.documents.length;
    return [
      ...n.documents.map((d) => ({
        text: before + (d.words[session.lang] ?? d.words.en),
        documents: [...own, { schemaName: n.of, name: d.name }],
      })),
      ...(rest > 0
        ? [
            {
              text: before + t('maybeTwice.more', { count: rest }),
              documents: own,
            },
          ]
        : []),
    ];
  })
);
</script>

<template>
  <Notice v-if="rows.length" level="attention" data-test="maybe-twice">
    <template #title
      ><span tabindex="-1" data-test="maybe-twice-heading">{{
        t('maybeTwice.title')
      }}</span></template
    >
    <p
      v-for="(r, i) in rows"
      :key="i"
      :class="['break-words', { 'mt-2': i > 0 }]"
      data-test="maybe-twice-row"
    >
      <LinkedText :text="r.text" :documents="r.documents" />
    </p>
  </Notice>
</template>
