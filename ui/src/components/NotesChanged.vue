<script setup lang="ts">
/**
 * Task small75: beside the decision, that the notes on this page aren't those
 * that were read, and which. It takes the focus when an approval was stopped.
 */
import { t } from '../lib/session';
import type { NotesChanged } from '../lib/notesShown';
import Alert from './ui/Alert.vue';

defineProps<{ changed: NotesChanged }>();
const NAMED = 10;
const names = (all: string[]) =>
  all.length > NAMED
    ? t('notesChanged.more', {
        names: all.slice(0, NAMED).join(', '),
        count: all.length - NAMED,
      })
    : all.join(', ');
</script>

<template>
  <Alert tone="warn" tabindex="-1" data-test="notes-changed">
    <p>{{ t(`notesChanged.${changed.how}`) }}</p>
    <p v-if="changed.came.length" class="mt-2" data-test="notes-changed-came">
      {{ t('notesChanged.came', { notes: changed.came.join('; ') }) }}
    </p>
    <p v-if="changed.gone.length" class="mt-2" data-test="notes-changed-gone">
      {{ t('notesChanged.gone', { notes: changed.gone.join('; ') }) }}
    </p>
    <p v-if="changed.inside" class="mt-2" data-test="notes-changed-inside">
      {{
        t(
          changed.came.length || changed.gone.length
            ? 'notesChanged.insideToo'
            : 'notesChanged.inside'
        )
      }}
    </p>
    <p
      v-if="changed.documents.length"
      class="mt-2 wrap-anywhere"
      data-test="notes-changed-documents"
    >
      {{ t('notesChanged.documents', { names: names(changed.documents) }) }}
    </p>
  </Alert>
</template>
