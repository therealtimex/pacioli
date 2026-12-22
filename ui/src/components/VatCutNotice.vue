<script setup lang="ts">
/**
 * Issue 258: a Vietnamese invoice dated after the 8 % VAT rate ended with
 * lines at 8 %. The server words each line in the three languages, with the
 * day that decides and who gave it (agent-tools/vatCut.ts). Display only:
 * the person can still approve.
 */
import { session, t } from '../lib/session';
import type { VatCutNote } from '../lib/view';
import Notice from './ui/Notice.vue';

defineProps<{
  cut: VatCutNote;
  /** In a batch: which document it is about. */
  name?: string;
}>();
</script>

<template>
  <Notice
    level="attention"
    :title="t(cut.ended ? 'vatCut.titleEnded' : 'vatCut.titleKept')"
    data-test="vat-cut"
    :data-ended="cut.ended"
  >
    <p v-if="name" class="id wrap-anywhere" data-test="vat-cut-document">
      {{ name }}
    </p>
    <p
      v-for="l in cut.lines"
      :key="l.line"
      class="break-words"
      :data-line="l.line"
      :data-of="l.of"
      data-test="vat-cut-line"
    >
      {{ l.words[session.lang] ?? l.words.en }}
    </p>
  </Notice>
</template>
