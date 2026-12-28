<script setup lang="ts">
/**
 * Issue 284 (Product/UX): somebody who has scrolled past the line of
 * OldFigures.vue sees it at the window's end, in the band whose height the
 * page makes room for (BusyBand.vue). For the eye only: a screen reader and
 * the keyboard have the line itself, once. Reading again from here leaves the
 * page where it is.
 */
import { oldFigures, readAgain } from '../lib/oldFigures';
import { t } from '../lib/session';
import Button from './ui/Button.vue';
</script>

<template>
  <div
    v-if="oldFigures.shown && oldFigures.outOfView"
    class="old-figures-cue"
    aria-hidden="true"
    data-test="old-figures-cue"
  >
    <span>{{
      t(oldFigures.failed ? 'oldFigures.failed' : 'oldFigures.cue')
    }}</span>
    <Button
      variant="outline"
      size="sm"
      tabindex="-1"
      :disabled="oldFigures.reading"
      data-read-again
      data-test="old-figures-cue-again"
      @mousedown.prevent
      @click="readAgain(true)"
      >{{ t('oldFigures.again') }}</Button
    >
  </div>
</template>

<style>
.old-figures-cue {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem 1rem;
  margin: 0.5rem auto 1rem;
  width: fit-content;
  max-width: calc(100% - 2rem);
  padding: 0.375rem 0.75rem;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 0.5rem;
  font-size: 0.875rem;
  pointer-events: auto;
}
</style>
