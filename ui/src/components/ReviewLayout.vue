<script setup lang="ts">
/**
 * Task 70b (#70 part 2, S2-2 and S4-4): one layout for a batch and a single
 * approval. The review (summary, documents, what posts, Verification) in the
 * main column; the decision in a side panel, sticky from 1024 px up and last
 * below that (it comes after the review in the page's order).
 */
</script>

<template>
  <div class="review-layout" data-test="review-layout">
    <div class="review-main min-w-0 space-y-4" data-test="review-main">
      <slot />
    </div>
    <aside class="review-aside min-w-0 space-y-4" data-test="review-aside">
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
  .review-layout {
    grid-template-columns: minmax(0, 1fr) 22rem;
    align-items: start;
  }
  .review-aside {
    position: sticky;
    top: 1rem;
    max-height: calc(100vh - 2rem);
    overflow-y: auto;
  }
}
</style>
