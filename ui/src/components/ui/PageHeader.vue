<script setup lang="ts">
/**
 * G3 S0: a page's header, the same on every page. It has:
 *
 * - the page's one `h1`, its title (the `title` prop, or the `title` slot
 *   when part of it is an id or a figure);
 * - an optional one-line intro under it (`intro`, or the `intro` slot);
 * - an optional link back to where the page was opened from, or its list
 *   (`back`), above the title. When it goes to the page before this one in
 *   the history, it steps back there (`router.back()`), never pushes a new
 *   page: a push would make the two pages each other's "back" and drop the
 *   page before them from the chain (ga1 as-built S2-1, follow-up 3). It
 *   keeps its href, so a new tab still opens it. If focus is still on the
 *   link afterwards (the same page stays on screen, one document to
 *   another), it moves to the title, and the page keeps its place;
 * - a status beside the title (the `status` slot: a Badge);
 * - the page's actions (the `actions` slot: Print, CSV, then the primary);
 * - what to read before using them (the `notice` slot, issue 269): under the
 *   title, the actions then below it at every width.
 *
 * Wide, the title, its status and the intro are on the left and the
 * actions on the right. When there isn't room (a phone, the 560 px panel),
 * the actions wrap below the intro, from the left. One action alone (one
 * control shown: a Refresh, a Print) stays beside the title there, and the intro runs under
 * both (task gp1, issue 149, Product/UX ga2 S4-5: a lone ghost button
 * under the title read as a caption). A long title wraps,
 * inside an unbroken word too, and never widens the page.
 *
 * It's a div, not a `header` element: focusHeading counts focus inside a
 * `header` as free to move, and focus on one of the page's actions isn't.
 * The h1 is what focusHeading focuses after navigation (`main h1`), so the
 * component goes inside the page's `main`.
 *
 * It has no words of its own: the page passes them, translated. On a page with
 * figures it has the line that they may be old (issue 284, OldFigures).
 */
import {
  computed,
  inject,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  ref,
  shallowRef,
} from 'vue';
import { routeLocationKey, useRouter } from 'vue-router';
import type { RouteLocationRaw } from 'vue-router';
import { focusAfterIfStill } from '../../lib/focusHeading';
import { hasFigures } from '../../lib/pageLook';
import OldFigures from '../OldFigures.vue';

const props = withDefaults(
  defineProps<{
    title?: string;
    intro?: string;
    /** Where the page was opened from, or its list: the link and its words. */
    back?: { to: RouteLocationRaw; label: string } | null;
  }>(),
  { title: '', intro: '', back: null }
);

const router = useRouter();
const route = inject(routeLocationKey, null);
const figures = computed(() => hasFigures(route?.name));

/**
 * Task gp1 (Product/UX gp1 Q2): one action alone is one control the owner
 * can see, counted inside the actions, not their children: a CsvButton or
 * PrintButton wraps its button, and one wrapper may hold several
 * (ApprovalList's). Counted again when the actions change or resize (a
 * control that shows or hides at a width).
 */
const actions = shallowRef<HTMLElement | null>(null);
const lone = ref(false);
const CONTROLS =
  'button, a[href], select, input:not([type="hidden"]), textarea';
function countActions() {
  const el = actions.value;
  if (!el || typeof el.querySelectorAll !== 'function') {
    lone.value = false;
    return;
  }
  const shown = [...el.querySelectorAll<HTMLElement>(CONTROLS)].filter(
    (c) => c.getClientRects().length > 0
  );
  lone.value = shown.length === 1;
}
let watchers: { disconnect(): void }[] = [];
onMounted(() => {
  countActions();
  const el = actions.value;
  if (!el || typeof el.querySelectorAll !== 'function') return;
  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(countActions);
    mo.observe(el, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden'],
    });
    watchers.push(mo);
  }
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(countActions);
    ro.observe(el);
    watchers.push(ro);
  }
});
onUpdated(countActions);
onBeforeUnmount(() => {
  watchers.forEach((w) => w.disconnect());
  watchers = [];
});

/** Whether `to` is the page before this one in the router's history. */
function isStepBack(to: RouteLocationRaw): boolean {
  const before = (router.options.history.state as { back?: unknown } | null)
    ?.back;
  if (typeof before !== 'string' || !before) return false;
  try {
    return router.resolve(to).fullPath === router.resolve(before).fullPath;
  } catch {
    return false;
  }
}

/** Focus still on the link once the page has changed: on to its title. */
function titleIfStill() {
  void focusAfterIfStill('main h1', '[data-test="page-back"]', {
    preventScroll: true,
  });
}

function goBack(e: MouseEvent, navigate: (e?: MouseEvent) => Promise<unknown>) {
  // A new tab or window: the browser's own, as any link.
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button > 0) return;
  if (!props.back || !isStepBack(props.back.to)) {
    void navigate(e).then(titleIfStill);
    return;
  }
  e.preventDefault();
  let stop: ReturnType<typeof setTimeout> | undefined;
  const off = router.afterEach(() => {
    off();
    clearTimeout(stop);
    titleIfStill();
  });
  // A step back that never lands (nothing before it) leaves no listener.
  stop = setTimeout(off, 3000);
  router.back();
}
</script>

<template>
  <div class="ui-page-header">
    <router-link v-if="back" v-slot="{ href, navigate }" :to="back.to" custom>
      <a
        :href="href"
        class="link ui-page-header-back"
        data-test="page-back"
        @click="goBack($event, navigate)"
        ><span aria-hidden="true">←</span>{{ ' ' }}{{ back.label }}</a
      >
    </router-link>
    <div
      class="ui-page-header-row"
      :data-lone="(lone && !$slots.notice) || undefined"
    >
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
      <div v-if="$slots.notice" class="ui-page-header-notice">
        <slot name="notice" />
      </div>
      <div v-if="$slots.actions" ref="actions" class="ui-page-header-actions">
        <slot name="actions" />
      </div>
    </div>
    <OldFigures v-if="figures" />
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
.ui-page-header-notice {
  flex: 1 1 100%;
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
/* Task gp1: one action (`data-lone`: one control shown), under 640 px of
   content: the title and the action share the first line, the action at
   its own width (it never shrinks or wraps its words) and the title
   wrapping in the rest; the intro runs under both at the full width. The
   main column gives its two parts to the grid (display: contents; it is a
   plain div). Two actions or more wrap below the intro, as above. */
@container content (max-width: 639px) {
  .ui-page-header-row[data-lone] {
    display: grid;
    /* The action's column: its own width, up to half the row, so a
       message beside it (CsvButton's failure) wraps there. */
    grid-template-columns: minmax(0, 1fr) fit-content(50%);
    align-items: start;
    gap: 0.25rem 1rem;
  }
  .ui-page-header-row[data-lone] > .ui-page-header-main {
    display: contents;
  }
  .ui-page-header-row[data-lone]
    > .ui-page-header-main
    > .ui-page-header-heading {
    grid-column: 1;
    grid-row: 1;
  }
  .ui-page-header-row[data-lone] > .ui-page-header-actions {
    grid-column: 2;
    grid-row: 1;
  }
  /* Product/UX gp1 ask 2 S4-1: at the row's end, so a message that shows
     beside the action (CsvButton's failure) wraps under it and the button
     stays where it was clicked. */
  .ui-page-header-row[data-lone] > .ui-page-header-actions,
  .ui-page-header-row[data-lone] > .ui-page-header-actions > * {
    justify-self: end;
    justify-content: flex-end;
    text-align: end;
  }
  .ui-page-header-row[data-lone]
    > .ui-page-header-main
    > .ui-page-header-intro {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}
</style>
