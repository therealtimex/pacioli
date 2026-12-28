<script setup lang="ts">
/**
 * Issue 284: under the title of a page with figures, that they may be out of
 * date (lib/oldFigures.ts). Quiet: nothing is wrong, and nothing has to be
 * done. It comes above what is read; that stays where it is on the screen.
 */
import { nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  begin,
  decide,
  discardAndRead,
  oldFigures,
  readAgain,
} from '../lib/oldFigures';
import { pageReads } from '../lib/pageLook';
import { t } from '../lib/session';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';

const box = shallowRef<HTMLElement | null>(null);
/** The question is on the page only once it was asked. */
const wasAsked = ref(false);
watch(
  () => oldFigures.asks,
  (asks) => {
    if (asks) wasAsked.value = true;
  },
  { flush: 'sync' }
);
let inView: IntersectionObserver | undefined;
onMounted(() => {
  begin();
  if (typeof IntersectionObserver === 'undefined' || !box.value) return;
  inView = new IntersectionObserver(
    (seen) => (oldFigures.outOfView = !seen[seen.length - 1].isIntersecting)
  );
  inView.observe(box.value);
});
onUnmounted(() => {
  inView?.disconnect();
  oldFigures.outOfView = false;
});
watch(pageReads, decide);

// Most browsers keep what is read in its place by themselves.
watch(
  () => oldFigures.shown,
  async () => {
    const at = box.value;
    if (!at?.getBoundingClientRect || typeof CSS === 'undefined') return;
    if (CSS.supports('overflow-anchor', 'auto')) return;
    const { bottom, height } = at.getBoundingClientRect();
    if (bottom > 0) return;
    await nextTick();
    window.scrollBy(0, at.getBoundingClientRect().height - height);
  }
);
</script>

<template>
  <div ref="box" class="old-figures-box">
    <p class="sr-only" role="status" data-test="old-figures-said">
      {{ oldFigures.said }}
    </p>
    <div v-if="oldFigures.shown" class="old-figures" data-test="old-figures">
      <p>
        {{ t(oldFigures.failed ? 'oldFigures.failed' : 'oldFigures.line') }}
      </p>
      <Button
        variant="outline"
        size="sm"
        :disabled="oldFigures.reading"
        data-read-again
        data-test="old-figures-again"
        @click="readAgain()"
        >{{ t('oldFigures.again') }}</Button
      >
    </div>
    <Dialog
      v-if="wasAsked"
      id="old-figures-typed"
      :open="oldFigures.asks"
      data-test="old-figures-typed"
      @close="oldFigures.asks = false"
    >
      <template #title>{{ t('oldFigures.typed.title') }}</template>
      <template #description>
        <p>{{ t('oldFigures.typed.what') }}</p>
      </template>
      <template #footer>
        <Button
          autofocus
          data-test="old-figures-keep"
          @click="oldFigures.asks = false"
          >{{ t('oldFigures.typed.keep') }}</Button
        >
        <Button
          variant="outline"
          data-test="old-figures-discard"
          @click="discardAndRead"
          >{{ t('oldFigures.typed.go') }}</Button
        >
      </template>
    </Dialog>
  </div>
</template>

<style>
.old-figures {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  margin-top: 0.5rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: 0.5rem;
  background: var(--color-surface);
}
@media print {
  .old-figures-box {
    display: none;
  }
}
</style>
