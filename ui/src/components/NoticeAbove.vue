<script setup lang="ts">
/**
 * Issue 326 (Product/UX): directly above the decision, that there is a notice
 * to read, in a sentence, with a jump to the whole of it. The decision may be
 * in a panel of its own beside the documents, far from the notice. The
 * notice's title takes the focus, as with RefundCheckAbove.vue.
 */
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  title: string;
  text: string;
  /**
   * The `data-test` of the notice's title, which has a tabindex. None when
   * the sentence is all there is (issue 335).
   */
  target?: string;
}>();

function jump() {
  const heading = document.querySelector<HTMLElement>(
    `[data-test="${props.target ?? ''}"]`
  );
  (heading?.closest('.ui-notice') ?? heading)?.scrollIntoView({
    block: 'center',
  });
  heading?.focus({ preventScroll: true });
}
</script>

<template>
  <Notice level="attention" :title="title" data-test="notice-above">
    <p class="break-words">{{ text }}</p>
    <button
      v-if="target"
      type="button"
      class="link"
      data-test="notice-above-jump"
      @click="jump"
    >
      {{ t('beforeItsBill.see') }}
    </button>
  </Notice>
</template>
