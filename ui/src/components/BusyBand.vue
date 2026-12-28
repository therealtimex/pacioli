<script setup lang="ts">
/**
 * Issue 303: why an answer takes so long (lib/slowAnswer). What else is said
 * at the window's end comes into it, too.
 */
import { useBandHeight } from '../lib/bandHeight';
import { t } from '../lib/session';

defineProps<{ busy: boolean }>();
const band = useBandHeight('--busy-band');
</script>

<template>
  <div ref="band" class="busy-band">
    <div role="status" data-test="busy-band">
      <p v-if="busy">{{ t('app.busy') }}</p>
    </div>
    <slot />
  </div>
</template>

<style>
/* Over the page's end, so nothing moves under somebody's finger. The page gets
   as much room at its end (AppShell), so all of it can be scrolled above the
   band; and a tap on the band never reaches what lies under it. */
.busy-band {
  position: fixed;
  inset: auto 0 0 0;
  z-index: 30;
  pointer-events: none;
}
.busy-band p {
  margin: 0.5rem auto 1rem;
  width: fit-content;
  max-width: calc(100% - 2rem);
  padding: 0.5rem 0.75rem;
  background: var(--color-status-warn-surface);
  border: 1px solid var(--color-status-warn-border);
  border-radius: 0.5rem;
  color: var(--color-status-warn-fg);
  font-size: 0.875rem;
  pointer-events: auto;
}
:root {
  scroll-padding-bottom: var(--busy-band);
}
@media print {
  :root {
    --busy-band: 0px !important;
  }
  .busy-band {
    display: none;
  }
}
</style>
