<script setup lang="ts">
/**
 * Issue 376 (Product/UX): the band of a copy, over every page, the sign-in
 * and Companies too: "COPY 7bd2 · Test copy · Not your books", then what can
 * be done in it. A name for the file, not an error. Only a file that doesn't
 * fit its place is one to act on: that is said first, with the way to
 * Settings for the owner, who decides it.
 */
import { computed, onBeforeUnmount, shallowRef, watch, watchEffect } from 'vue';
import {
  copyLine,
  marginBoxes,
  setPrintedLine,
  toDecide,
} from '../lib/companyCopy';
import { isOwnerSignIn, session, t } from '../lib/session';

const copy = computed(() => session.companyCopy);
const line = computed(() => copyLine(copy.value, t));
const decide = computed(() => toDecide(copy.value));
const mayDecide = computed(
  () => decide.value && !!session.token && !session.device && isOwnerSignIn()
);
/** Which copy: not where a file without a mark is still to be decided. */
const named = computed(() => !!copy.value?.id || !decide.value);
const watermark = !marginBoxes();

/**
 * It stays in view while the page scrolls. How high it is now, for what else
 * is held at the top, and for where a jump within the page stops.
 */
const band = shallowRef<HTMLElement | null>(null);
let sizes: ResizeObserver | undefined;
function setHeight(px: number) {
  globalThis.document?.documentElement?.style?.setProperty(
    '--copy-band',
    `${px}px`
  );
}
watch(band, () => {
  const el = band.value;
  sizes?.disconnect();
  setHeight(el?.offsetHeight ?? 0);
  if (!el || typeof ResizeObserver === 'undefined') return;
  sizes = new ResizeObserver(() => setHeight(el.offsetHeight));
  sizes.observe(el);
});
onBeforeUnmount(() => {
  sizes?.disconnect();
  setHeight(0);
});
watchEffect(() => setPrintedLine(line.value));
</script>

<template>
  <div
    v-if="copy"
    ref="band"
    class="copy-band"
    role="note"
    :aria-label="t('copy.band.label')"
    :data-undecided="copy.undecided || undefined"
    data-test="copy-band"
  >
    <p v-if="decide" class="copy-band-open" data-test="copy-band-open">
      {{ t('copy.band.open') }}
      <router-link
        v-if="mayDecide"
        :to="{ name: 'settings', query: { focus: 'company-file' } }"
        class="link"
        data-test="copy-band-decide"
        >{{ t('copy.band.decide') }}</router-link
      >
    </p>
    <p>
      <strong v-if="named" class="copy-band-line" data-test="copy-band-line">{{
        line
      }}</strong>
      {{ named ? ' · ' : '' }}
      <span data-test="copy-band-mode">{{
        t(copy.documents === 'try' ? 'copy.band.try' : 'copy.band.read')
      }}</span>
    </p>
    <div
      v-if="watermark"
      class="copy-watermark"
      aria-hidden="true"
      data-test="copy-watermark"
    >
      {{ line }}
    </div>
  </div>
</template>

<style>
.copy-band {
  position: sticky;
  top: 0;
  z-index: 20;
  padding: 0.375rem 0.75rem;
  background: var(--color-status-warn-surface);
  border-bottom: 1px solid var(--color-status-warn-border);
  color: var(--color-status-warn-fg);
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.copy-band-open {
  font-weight: 700;
}
.copy-watermark {
  display: none;
}
:root {
  scroll-padding-top: var(--copy-band);
}
/* A low window (a phone on its side, a large zoom) keeps its room. */
@media (max-height: 479px) {
  :root {
    --copy-band: 0px !important;
  }
  .copy-band {
    position: static;
  }
}
@media (min-width: 640px) {
  .copy-band {
    padding-left: 1.5rem;
    padding-right: 1.5rem;
  }
}
@media print {
  .copy-band {
    position: static;
  }
  /* Over the pages that print one form alone and hide the rest. */
  .copy-band .copy-watermark.copy-watermark {
    display: block;
    visibility: visible !important;
    position: fixed;
    top: 45%;
    left: 0;
    right: 0;
    text-align: center;
    font-size: 2rem;
    font-weight: 700;
    opacity: 0.18;
  }
}
</style>
