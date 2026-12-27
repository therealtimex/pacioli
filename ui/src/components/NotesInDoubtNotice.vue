<script setup lang="ts">
/**
 * Issue 413: above a balance that a note from Frappe Books may make wrong, for
 * everybody who sees that balance. Only the owner can settle it.
 */
import { computed } from 'vue';
import type { NotesInDoubt } from '../../../agent-tools/viewTypes';
import { isOwnerSignIn, t } from '../lib/session';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  doubt?: NotesInDoubt | null;
  /** A list of several parties: their names stand beside the notes. */
  list?: boolean;
}>();
const names = computed(() =>
  (props.doubt?.notes ?? [])
    .map(({ note, party }) => (props.list ? `${note} (${party})` : note))
    .join(', ')
);
</script>

<template>
  <Notice
    v-if="doubt?.notes.length"
    level="attention"
    :title="t(list ? 'noteTotals.doubt.titles' : 'noteTotals.doubt.title')"
    data-test="notes-in-doubt"
  >
    {{ t('noteTotals.doubt.text', { notes: names }) }}
    <template v-if="!list">{{ t('noteTotals.doubt.print') }}</template>
    <template v-if="isOwnerSignIn()" #action
      ><router-link
        :to="{ name: 'note-totals', query: { note: doubt.notes[0].note } }"
        class="link"
        >{{ t('noteTotals.notice.look') }}</router-link
      ></template
    >
  </Notice>
</template>
