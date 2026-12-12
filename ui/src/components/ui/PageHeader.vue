<script setup lang="ts">
/**
 * G3 S0: a page's header, the same on every page. It has:
 *
 * - the page's one `h1`, its title (the `title` prop, or the `title` slot
 *   when part of it is an id or a figure);
 * - an optional one-line intro under it (`intro`, or the `intro` slot);
 * - an optional link back to the list the page came from (`back`), above
 *   the title;
 * - a status beside the title (the `status` slot: a Badge);
 * - the page's actions (the `actions` slot: Print, CSV, then the primary).
 *
 * Wide, the title, its status and the intro are on the left and the
 * actions on the right. When there isn't room (a phone, the 560 px panel),
 * the actions wrap below the intro, from the left. A long title wraps,
 * inside an unbroken word too, and never widens the page.
 *
 * It's a div, not a `header` element: focusHeading counts focus inside a
 * `header` as free to move, and focus on one of the page's actions isn't.
 * The h1 is what focusHeading focuses after navigation (`main h1`), so the
 * component goes inside the page's `main`.
 *
 * It has no words of its own: the page passes them, translated.
 */
import type { RouteLocationRaw } from 'vue-router';

withDefaults(
  defineProps<{
    title?: string;
    intro?: string;
    /** The list the page came from: where the link goes, and its words. */
    back?: { to: RouteLocationRaw; label: string } | null;
  }>(),
  { title: '', intro: '', back: null }
);
</script>

<template>
  <div class="ui-page-header">
    <router-link
      v-if="back"
      :to="back.to"
      class="link ui-page-header-back"
      data-test="page-back"
      ><span aria-hidden="true">←</span>{{ ' ' }}{{ back.label }}</router-link
    >
    <div class="ui-page-header-row">
      <div class="ui-page-header-main">
        <div class="ui-page-header-heading">
          <h1 class="ui-page-header-title">
            <slot name="title">{{ title }}</slot>
          </h1>
          <div v-if="$slots.status" class="ui-page-header-status">
            <slot name="status" />
          </div>
        </div>
        <p v-if="intro || $slots.intro" class="ui-page-header-intro">
          <slot name="intro">{{ intro }}</slot>
        </p>
      </div>
      <div v-if="$slots.actions" class="ui-page-header-actions">
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>

<style>
.ui-page-header {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 0;
}
.ui-page-header-back {
  align-self: flex-start;
  margin-bottom: 0.5rem;
  border-radius: var(--radius-sm);
  overflow-wrap: anywhere;
}
/* The title and its intro take the row; the actions sit at its end while
   both fit, and wrap below the intro, from the left, when they don't. */
.ui-page-header-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem 1rem;
}
.ui-page-header-main {
  display: flex;
  flex: 1 1 20rem;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 0;
}
.ui-page-header-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.75rem;
  min-width: 0;
}
/* With actions beside it, a one-line title sits level with their 40 px
   buttons. */
.ui-page-header-row:has(> .ui-page-header-actions) .ui-page-header-heading {
  min-height: 2.5rem;
}
.ui-page-header-title {
  min-width: 0;
  max-width: 100%;
  font-size: var(--type-title);
  line-height: 2rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.ui-page-header-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}
.ui-page-header-actions {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}
.ui-page-header-intro {
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}
</style>
