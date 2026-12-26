<script setup lang="ts">
/**
 * Task 70b (#70 part 2, S2-2 and S4-4): one layout for a batch and a single
 * approval. The review (summary, documents, what posts, Verification) in the
 * main column; the decision in a side panel, sticky from 1024 px up and last
 * below that (it comes after the review in the page's order).
 *
 * G3 S9 (the Document template; the acked direction prototype v2):
 * `fit="content"` puts the side panel beside the review only when the
 * page's content box (the shell's `content` container) is 960 px or wider,
 * not the window: at 1024 px with the sidebar open the review keeps its
 * width and the panel goes after it. Unsaid, as before (the window).
 *
 * Task os1 (Product/UX os1 S4-1): a page with nothing for the side panel
 * (a superseded batch, a viewer's undecided request) leaves the `aside`
 * slot out; then there is no panel and the review takes the width.
 */
withDefaults(defineProps<{ fit?: 'viewport' | 'content' }>(), {
  fit: 'viewport',
});
</script>

<template>
  <div
    class="review-layout"
    :data-fit="fit"
    :data-aside="$slots.aside ? undefined : 'none'"
    data-test="review-layout"
  >
    <div class="review-main min-w-0 space-y-4" data-test="review-main">
      <slot />
    </div>
    <aside
      v-if="$slots.aside"
      class="review-aside scroll-reveal min-w-0 space-y-4"
      data-test="review-aside"
    >
      <slot name="aside" />
    </aside>
  </div>
</template>

<style>
.review-layout {
  display: grid;
  gap: 1rem;
  grid-template-columns: minmax(0, 1fr);
}
@media (min-width: 1024px) {
  .review-layout:not([data-fit='content']):not([data-aside='none']) {
    grid-template-columns: minmax(0, 1fr) 22rem;
    align-items: start;
  }
  .review-layout:not([data-fit='content']) .review-aside {
    position: sticky;
    top: calc(1rem + var(--copy-band));
    max-height: calc(100vh - 2rem - var(--copy-band) - var(--busy-band));
    overflow-y: auto;
  }
}
@container content (min-width: 960px) {
  .review-layout[data-fit='content']:not([data-aside='none']) {
    grid-template-columns: minmax(0, 1fr) 22rem;
    align-items: start;
  }
  .review-layout[data-fit='content'] .review-aside {
    position: sticky;
    top: calc(1rem + var(--copy-band));
    max-height: calc(100vh - 2rem - var(--copy-band) - var(--busy-band));
    overflow-y: auto;
  }
}
</style>
