<script setup lang="ts">
/**
 * G3 S1: a long list's count line and the pages either side of this one.
 *
 * - The count: the page's own sentence in the `count` slot ("86 decided"),
 *   so its plural stays with the page's words. Pager adds the range:
 *   "86 decided · Showing 1–25", or "1–25 of 86" with no sentence.
 * - Previous and Next are links to the same address with another `?page=`,
 *   every other value (the filters) kept. At either end the button is
 *   there but disabled, so a screen reader hears that there is no page
 *   before or after.
 * - The page comes from the route (`?page=`, see lib/paging.ts): a missing,
 *   junk or out-of-range value is page 1. A page that already knows it can
 *   pass `page`.
 * - One page or none: no range and no buttons, only the count sentence.
 *
 * Paging the rows is the page's job (pageOf and pageRows in lib/paging.ts,
 * or one page from the server): Pager shows where you are and moves the
 * address, nothing else.
 */
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { num } from '../../lib/format';
import {
  PAGE_SIZE,
  pageCount,
  pageOf,
  pageQuery,
  rangeOf,
} from '../../lib/paging';
import { t } from '../../lib/session';
import Button from './Button.vue';

const props = withDefaults(
  defineProps<{
    /** How many rows the whole (filtered) list has. */
    total: number;
    /** This page, if the page knows it; else read from `?page=`. */
    page?: number | null;
    pageSize?: number;
  }>(),
  { page: null, pageSize: PAGE_SIZE }
);
const route = useRoute();
const pages = computed(() => pageCount(props.total, props.pageSize));
const current = computed(() => {
  const p = props.page ?? pageOf(route.query.page, props.total, props.pageSize);
  return Number.isInteger(p) && p >= 1 && p <= pages.value ? p : 1;
});
const range = computed(() => {
  const r = rangeOf(current.value, props.total, props.pageSize);
  return { first: num(r.first), last: num(r.last), total: num(props.total) };
});
const to = (p: number) => ({ query: pageQuery(route.query, p) });
</script>

<template>
  <div class="ui-pager" data-test="pager">
    <p class="ui-pager-count tnum" aria-live="polite" data-test="pager-count">
      <slot name="count" /><template v-if="pages > 1"
        ><template v-if="$slots.count"
          >{{ ' ' }}<span aria-hidden="true">·</span>{{ ' ' }}</template
        ><span data-test="pager-range">{{
          $slots.count ? t('pager.shown', range) : t('pager.range', range)
        }}</span></template
      >
    </p>
    <nav
      v-if="pages > 1"
      class="ui-pager-nav"
      :aria-label="t('pager.label')"
      data-test="pager-nav"
    >
      <Button
        v-if="current > 1"
        variant="outline"
        size="sm"
        :to="to(current - 1)"
        rel="prev"
        data-test="pager-prev"
        >{{ t('gl.previous') }}</Button
      >
      <Button
        v-else
        variant="outline"
        size="sm"
        disabled
        data-test="pager-prev"
        >{{ t('gl.previous') }}</Button
      >
      <Button
        v-if="current < pages"
        variant="outline"
        size="sm"
        :to="to(current + 1)"
        rel="next"
        data-test="pager-next"
        >{{ t('gl.next') }}</Button
      >
      <Button
        v-else
        variant="outline"
        size="sm"
        disabled
        data-test="pager-next"
        >{{ t('gl.next') }}</Button
      >
    </nav>
  </div>
</template>

<style>
/* The count on the left, the buttons on the right; on a phone the
   buttons wrap below the count. */
.ui-pager {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  min-width: 0;
}
.ui-pager-count {
  min-width: 0;
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}
.ui-pager-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
</style>
