<script setup lang="ts">
/**
 * The end of Vietnam's 8 % VAT rate, on an invoice dated after it. The server
 * words each line in the three languages, with the day that decides and who
 * gave it. Display only: the person can still approve.
 * - `cut` (issue 258, agent-tools/vatCut.ts): lines at 8 %.
 * - `left` (issue 264, agent-tools/vatCutLeft.ts): lines at 10 % whose goods
 *   were delivered while 8 % applied, then what the reader does about it:
 *   check first, then approve or reject.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import type { VatCutLeft, VatCutNote } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  cut?: VatCutNote;
  left?: VatCutLeft;
  /** Where `left` is read, for the way out. */
  context?: 'approval' | 'batch' | 'draft';
  /** In a batch: which document it is about. */
  name?: string;
}>();
const title = computed(() =>
  props.left
    ? 'vatCutLeft.title'
    : props.cut?.ended
    ? 'vatCut.titleEnded'
    : 'vatCut.titleKept'
);
const lines = computed(() => props.left?.lines ?? props.cut?.lines ?? []);
</script>

<template>
  <Notice
    level="attention"
    :title="t(title)"
    :data-test="left ? 'vat-cut-left' : 'vat-cut'"
    :data-ended="cut?.ended"
  >
    <p v-if="name" class="id wrap-anywhere" data-test="vat-cut-document">
      {{ name }}
    </p>
    <p
      v-for="l in lines"
      :key="l.line"
      class="break-words"
      :data-line="l.line"
      :data-of="l.of"
      data-test="vat-cut-line"
    >
      {{ l.words[session.lang] ?? l.words.en }}
    </p>
    <template v-if="left">
      <p class="mt-2" data-test="vat-cut-left-do">
        {{ t(`vatCutLeft.${left.issued ? 'issued' : context ?? 'draft'}`) }}
      </p>
      <p
        v-if="!left.issued && left.lines.some((l) => l.part)"
        class="mt-2"
        data-test="vat-cut-left-part"
      >
        {{ t('vatCutLeft.part') }}
      </p>
      <p class="mt-2">{{ t('vatCutLeft.unchecked') }}</p>
    </template>
  </Notice>
</template>
