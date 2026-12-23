<script setup lang="ts">
/**
 * Issue 317 (Product/UX): directly above the decision, what there is to
 * check about a refund, with a jump to the whole of it. In a batch each
 * document with something to check is one jump, in a list of bounded height,
 * so none of thirty has to be looked for. On a narrow screen the decision
 * comes after the documents, and this right before it.
 */
import { computed } from 'vue';
import { refundShort, type RefundCheck } from '../lib/refunds';
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  documents: { name: string; refundChecks?: RefundCheck[] }[];
  batch?: boolean;
}>();

const flagged = computed(() =>
  props.documents.flatMap((d) => {
    const words = refundShort(d.refundChecks, t);
    return words ? [{ name: d.name, words }] : [];
  })
);

function jump(name: string) {
  const item = props.batch
    ? document.querySelector<HTMLElement>(
        `[data-test="review-doc"][data-name="${CSS.escape(name)}"]`
      )
    : document;
  const heading = item?.querySelector<HTMLElement>(
    '[data-test=refund-check-heading]'
  );
  heading
    ?.closest('[data-test=refund-check]')
    ?.scrollIntoView({ block: 'center' });
  heading?.focus({ preventScroll: true });
}
</script>

<template>
  <Notice v-if="flagged.length" level="attention" data-test="refund-above">
    <template #title>{{
      batch && flagged.length > 1
        ? t('refundCheck.batchTitle', { count: flagged.length })
        : t('refundCheck.title')
    }}</template>
    <ul
      class="refund-above-list scroll-reveal mt-1 space-y-2"
      :tabindex="flagged.length > 1 ? 0 : undefined"
      :aria-label="flagged.length > 1 ? t('refundCheck.title') : undefined"
    >
      <li
        v-for="d in flagged"
        :key="d.name"
        class="break-words"
        data-test="refund-above-item"
      >
        {{ d.words }}
        <button
          type="button"
          class="link wrap-anywhere"
          :class="{ id: batch }"
          data-test="refund-above-jump"
          @click="jump(d.name)"
        >
          {{ batch ? d.name : t('refundCheck.see') }}
        </button>
      </li>
    </ul>
  </Notice>
</template>

<style>
.refund-above-list {
  max-height: 14rem;
  overflow-y: auto;
}
</style>
