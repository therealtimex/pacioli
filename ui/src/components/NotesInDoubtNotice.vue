<script setup lang="ts">
/**
 * Issue 413: above a balance that a note from Frappe Books may make wrong, for
 * everybody who sees that balance. Only the owner can settle it.
 */
import { computed } from 'vue';
import type { NotesInDoubt } from '../../../agent-tools/viewTypes';
import { day } from '../lib/format';
import { isOwnerSignIn, t } from '../lib/session';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  doubt?: NotesInDoubt | null;
  /** A list of several parties: their names stand beside the notes. */
  list?: boolean;
}>();
type Its = NotesInDoubt['notes'];
const notes = computed<Its>(() => props.doubt?.notes ?? []);
const open = computed(() => notes.value.filter((n) => !n.correctedOn));
const names = (its: Its) =>
  its
    .map(({ note, party }) => (props.list ? `${note} (${party})` : note))
    .join(', ');
/** Corrected after the day of this balance: a sentence for each such day. */
const later = computed(() => {
  const days = new Set(notes.value.map((n) => n.correctedOn));
  return [...days].flatMap((date) =>
    date
      ? [
          t('noteTotals.doubt.corrected', {
            date: day(date),
            notes: names(notes.value.filter((n) => n.correctedOn === date)),
          }),
        ]
      : []
  );
});
</script>

<template>
  <Notice
    v-if="notes.length"
    level="attention"
    :title="t(list ? 'noteTotals.doubt.titles' : 'noteTotals.doubt.title')"
    data-test="notes-in-doubt"
  >
    <p v-if="open.length">
      {{ t('noteTotals.doubt.text', { notes: names(open) }) }}
      <template v-if="!list">{{ t('noteTotals.doubt.print') }}</template>
    </p>
    <p v-for="words in later" :key="words" data-test="notes-corrected-later">
      {{ words }}
    </p>
    <template v-if="open.length && isOwnerSignIn()" #action
      ><router-link
        :to="{ name: 'note-totals', query: { note: open[0].note } }"
        class="link"
        >{{ t('noteTotals.notice.look') }}</router-link
      ></template
    >
  </Notice>
</template>
