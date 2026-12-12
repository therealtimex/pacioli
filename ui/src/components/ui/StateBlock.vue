<script setup lang="ts">
/**
 * G3 S2: a part of a page that loads, said one way everywhere, so no page
 * is blank while it waits or after it fails.
 *
 * - `loading`: Skeleton blocks (`rows`), the region `aria-busy`, and
 *   Skeleton's one "Loading…" status;
 * - `empty`: EmptyState: what is empty (the `empty` slot), what to do
 *   (`empty-description`) and an action (`empty-action`);
 * - `error`: a danger Alert with what failed, in the person's words
 *   (`error`; never a code), and Try again, which emits `retry`. Without
 *   `error` it says plainly that it didn't load and nothing changed;
 * - `ready`: the default slot.
 *
 * When loading ends, one polite line says so ("Loaded"), once: it is
 * cleared when loading starts again. A failure says itself (its Alert).
 */
import { ref, watch } from 'vue';
import { t } from '../../lib/session';
import Alert from './Alert.vue';
import Button from './Button.vue';
import EmptyState from './EmptyState.vue';
import Skeleton from './Skeleton.vue';
import type { IconName } from './types';

const props = withDefaults(
  defineProps<{
    state: 'loading' | 'empty' | 'error' | 'ready';
    /** Skeleton blocks while loading: about as many as the rows to come. */
    rows?: number;
    /** What failed, in the person's words. */
    error?: string;
    emptyIcon?: IconName;
  }>(),
  { rows: 3, error: '', emptyIcon: 'folder-open' }
);
const emit = defineEmits<{ (e: 'retry'): void }>();

const said = ref('');
watch(
  () => props.state,
  (now, before) => {
    if (now === 'loading') said.value = '';
    else if (before === 'loading' && now !== 'error')
      said.value = t('state.loaded');
  }
);
</script>

<template>
  <div class="ui-state" :data-state="state">
    <p class="sr-only" aria-live="polite" data-test="state-announce">
      {{ said }}
    </p>
    <div
      :aria-busy="state === 'loading' ? 'true' : undefined"
      data-test="state-block"
    >
      <Skeleton
        v-if="state === 'loading'"
        :lines="rows"
        :label="t('app.loading')"
      />
      <Alert v-else-if="state === 'error'" tone="error">
        <p>{{ error || t('state.failed') }}</p>
        <Button
          class="ui-state-retry"
          variant="outline"
          size="sm"
          data-test="state-retry"
          @click="emit('retry')"
          >{{ t('app.retry') }}</Button
        >
      </Alert>
      <EmptyState v-else-if="state === 'empty'" :icon="emptyIcon">
        <slot name="empty" />
        <template v-if="$slots['empty-description']" #description
          ><slot name="empty-description"
        /></template>
        <template v-if="$slots['empty-action']" #action
          ><slot name="empty-action"
        /></template>
      </EmptyState>
      <slot v-else />
    </div>
  </div>
</template>

<style>
.ui-state-retry {
  margin-top: 0.75rem;
}
</style>
