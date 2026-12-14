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
 *   (`error`; never a code), and Try again (`@retry`). Without
 *   `error` it says plainly that it didn't load and nothing changed;
 * - `ready`: the default slot.
 *
 * When loading ends, one polite line says so ("Loaded"), once: it is
 * cleared when loading starts again. A failure says itself (its Alert),
 * and the line says "Didn't load" (task gp2, Product/UX's design sweep: a
 * re-read that fails without loading, ready to error, said "Loaded" beside
 * the error). A Try again that loads without a loading state says
 * "Loaded" again.
 *
 * ga1 follow-up 3: Try again is taken away while the part loads, so focus
 * would be left on nothing. StateBlock follows the read (`@retry` returns
 * its promise) and puts focus back:
 * - loaded (ready, or empty): on the page's title (`retryFocus` 'title',
 *   the default, for a block that holds the page's record or list), on
 *   what loaded ('block', for a part of a page: a card, a list under a
 *   FilterBar), or nowhere ('none': the page moves it itself);
 * - failed again: on the new Try again.
 * Only while focus is still in the block or on nothing: focus the person
 * moved meanwhile stays (lib/focusHeading focusAfterIfStill).
 */
import { nextTick, ref, watch } from 'vue';
import { focusAfterIfStill } from '../../lib/focusHeading';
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
    /**
     * Try again (`@retry`): the page reads again. Return the read's promise
     * (`@retry="load"`), so focus can follow it.
     */
    onRetry?: () => unknown;
    /** Where focus goes when Try again loads: see above. */
    retryFocus?: 'title' | 'block' | 'none';
  }>(),
  {
    rows: 3,
    error: '',
    emptyIcon: 'folder-open',
    onRetry: undefined,
    retryFocus: 'title',
  }
);

const uid = `ui-state-${++made}`;
/** The Try again being followed: its press number, or 0. */
let following = 0;
let presses = 0;

const said = ref('');
watch(
  () => props.state,
  (now, before) => {
    if (now === 'loading') said.value = '';
    else if (now === 'error') said.value = t('state.notLoaded');
    else if (before === 'loading' || before === 'error')
      said.value = t('state.loaded');
    if (following && now !== 'loading') land();
  }
);

async function retry() {
  const press = ++presses;
  following = press;
  await props.onRetry?.();
  await nextTick();
  // A read that never showed loading (it failed again at once, or loaded
  // without a loading state) lands here; one that did, in the watch above.
  if (following === press && props.state !== 'loading') land();
}

/** Put focus back after Try again, once its read has ended. */
function land() {
  following = 0;
  const from = `#${uid}`;
  if (props.state === 'error') void focusAfterIfStill(`#${uid}-retry`, from);
  else if (props.retryFocus !== 'none')
    void focusAfterIfStill(
      props.retryFocus === 'block' ? `#${uid}-block` : 'main h1',
      from
    );
}
</script>

<script lang="ts">
/** StateBlocks made so far: each one's ids are its own. */
let made = 0;
</script>

<template>
  <div :id="uid" class="ui-state" :data-state="state">
    <p class="sr-only" aria-live="polite" data-test="state-announce">
      {{ said }}
    </p>
    <div
      :id="`${uid}-block`"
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
          :id="`${uid}-retry`"
          class="ui-state-retry"
          variant="outline"
          size="sm"
          data-test="state-retry"
          @click="retry"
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
/* What loaded takes focus after Try again (retryFocus 'block'). Like the
   page's title, it isn't a control, so it draws no focus ring. */
.ui-state > [tabindex='-1']:focus {
  outline: none;
}
</style>
