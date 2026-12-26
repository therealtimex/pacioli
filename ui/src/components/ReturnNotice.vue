<script setup lang="ts">
/**
 * Issue 384: what a return gives back beside what was charged, in the
 * server's words (agent-tools/returnNote.ts). Display only: a plain line where
 * the returns don't add up, which can be meant.
 */
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import type { ReturnNoteView } from '../../../agent-tools/viewTypes';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

defineProps<{ notes: (ReturnNoteView & { name?: string })[] }>();
</script>

<template>
  <Notice
    v-for="(n, i) in notes"
    :key="i"
    :level="n.kind === 'charged' ? 'attention' : 'note'"
    data-test="return-note"
  >
    <template v-if="n.kind === 'charged'" #title
      ><span tabindex="-1" data-test="return-note-heading">{{
        t('returnNote.title')
      }}</span></template
    >
    <LinkedText
      :text="(n.name ? `${n.name}. ` : '') + wordsIn(n.words, session.lang)"
      :documents="
        [n.invoice, ...(n.returns ?? [])].map((name) => ({
          schemaName: n.schemaName,
          name,
        }))
      "
    />
  </Notice>
</template>
