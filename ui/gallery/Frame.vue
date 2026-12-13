<script setup lang="ts">
/**
 * One gallery page as the app would draw it, inside the review bar's
 * iframe (so the window's width is the chosen width and the media queries
 * apply). The theme is set on <html> as the app does, and never stored.
 * The chosen scenario's focus is set once it is drawn.
 *
 * G3 S10a: one state at a time (a Screen always; any entry with the
 * review bar's Layout): the state edge to edge, under a strip that links
 * each of its states. Under All states, the first.
 */
import { computed, defineComponent, nextTick, onMounted } from 'vue';
import type { Component } from 'vue';
import type { GalleryState } from './types';
import { oneAtATime } from './types';
import { ALL, ENTRIES, readChoice, writeChoice } from './registry';

const choice = readChoice(window.location.search);
document.documentElement.setAttribute('data-theme', choice.theme);
const entry = ENTRIES.find((e) => e.id === choice.page);
const strip = entry ? oneAtATime(entry, choice.strip) : false;
/** A Screen is a whole page: its own shell, main and sidebar. */
const screen = entry?.group === 'Screens';
const shown = computed(() =>
  !entry
    ? []
    : choice.scenario === ALL
    ? strip
      ? entry.states.slice(0, 1)
      : entry.states
    : entry.states.filter((s) => s.id === choice.scenario)
);
const current = computed(() => shown.value[0]?.id);
/** Each state as a component (made once, so it keeps its own state). */
const views = new Map<string, Component>();
function view(s: GalleryState): Component {
  let c = views.get(s.id);
  if (!c) views.set(s.id, (c = defineComponent({ render: s.render })));
  return c;
}
/**
 * "1024 (sidebar open)": the app's 16 rem sidebar takes 256 px, so the
 * page's `content` container is 768 px, and the `@container content`
 * rules (the approvals list's and the ledger's cards) apply as in the app
 * (lead r113/r114, Product/UX G1 S3-3). At the other widths the sidebar is
 * hidden: the container is the whole frame. A Screen draws the app's
 * own shell, with its real sidebar from 1024 px, so no band.
 */
const sidebarOpen = choice.width === 1024 && !screen;
/** The review page itself (the top window), on that state. */
const alone = (id: string) => `./#${writeChoice({ ...choice, scenario: id })}`;

onMounted(async () => {
  document.title = entry ? `${entry.title} · Pacioli design gallery` : '';
  const one = choice.scenario === ALL ? undefined : shown.value[0];
  // After the components' own first ticks (a dialog focuses itself then).
  await nextTick();
  await new Promise((r) => setTimeout(r, 0));
  // The scenario's focus: inside the state, else anywhere (a dialog is
  // drawn on <body>). Left alone when the component already put it there
  // (a dialog focuses itself on opening).
  if (one?.focus) {
    const sel = one.focus;
    const find = () =>
      document.querySelector<HTMLElement>(
        `section[data-g-state="${one.id}"] ${sel}`
      ) ?? document.querySelector<HTMLElement>(sel);
    // G3 S10c: a component answered from sample data (sampleApi) draws its
    // controls a turn or two after its first; wait for it, up to a second.
    for (let i = 0; i < 20 && !find(); i++)
      await new Promise((r) => setTimeout(r, 50));
    const el = find();
    if (el && document.activeElement !== el)
      (el as HTMLElement & { focus(o?: object): void }).focus({
        focusVisible: true,
      });
  }
  document.body.setAttribute('data-gallery-ready', '');
});
</script>

<template>
  <div class="g-shell">
    <div
      v-if="sidebarOpen"
      class="g-sidebar bg-chrome border-r border-border"
      aria-hidden="true"
      data-g-sidebar
    >
      <span class="text-xs text-text-muted">Sidebar, 256 px</span>
    </div>
    <div class="g-content" data-g-content>
      <!-- G3 S10a: one state, under the strip of its states. A Screen is
           drawn edge to edge (it has its own main); any other entry keeps
           the page's padding a real page gives it. -->
      <component
        :is="screen ? 'div' : 'main'"
        v-if="entry && strip"
        data-gallery-frame
        data-g-strip
      >
        <nav
          v-if="entry.states.length > 1"
          class="g-strip bg-surface-subtle border-b border-border"
          :aria-label="`States of ${entry.title}`"
          data-g-states
        >
          <span class="text-text-muted" aria-hidden="true">State:</span>
          <ul class="g-strip-list">
            <!-- Each state's own link, as "Show this state alone" is
                 under All states (the headless pass checks both). -->
            <li v-for="s in entry.states" :key="s.id" :data-g-state="s.id">
              <a
                :href="alone(s.id)"
                target="_top"
                data-g-show-alone
                :aria-current="s.id === current ? 'true' : undefined"
                >{{ s.label }}</a
              >
            </li>
          </ul>
        </nav>
        <section
          v-for="s in shown"
          :key="s.id"
          :class="screen ? undefined : 'p-4 sm:p-6'"
          :data-g-state="s.id"
          :aria-label="s.label"
        >
          <component :is="view(s)" />
        </section>
      </component>
      <main v-else class="p-4 sm:p-6 space-y-6" data-gallery-frame>
        <p v-if="!entry" role="alert">No such gallery page.</p>
        <template v-else>
          <section
            v-for="s in shown"
            :key="s.id"
            class="space-y-2"
            :data-g-state="s.id"
            :aria-labelledby="`state-${s.id}`"
          >
            <h2
              :id="`state-${s.id}`"
              class="text-sm font-semibold text-text-muted"
            >
              {{ s.label }}
            </h2>
            <!-- Under All states: a modal dialog is only linked; a focus
                 state is drawn, and linked too, since one page can focus
                 one element only (lead r114, Product/UX G1 S3-4). -->
            <component
              :is="view(s)"
              v-if="!(s.alone && choice.scenario === ALL)"
            />
            <p v-if="choice.scenario === ALL && (s.alone || s.focus)">
              <a
                class="text-accent-text underline"
                :href="alone(s.id)"
                target="_top"
                data-g-show-alone
                >Show this state alone</a
              >
              <template v-if="s.focus && !s.alone">
                (with its focus ring)</template
              >
            </p>
          </section>
        </template>
      </main>
    </div>
  </div>
</template>

<style>
/* G3 S10a: the strip of a page's states, above the one shown. */
.g-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.5rem;
  padding: 0.375rem 0.75rem;
  font-size: var(--type-caption);
}
.g-strip-list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  min-width: 0;
}
.g-strip-list a {
  display: inline-block;
  padding: 0.125rem 0.5rem;
  border-radius: 999px;
  color: var(--color-accent-text);
  text-decoration: underline;
  text-underline-offset: 2px;
  overflow-wrap: anywhere;
}
.g-strip-list a[aria-current] {
  background: var(--color-accent-subtle);
  color: var(--color-text);
  font-weight: 600;
  text-decoration: none;
}
.g-shell {
  display: flex;
  min-height: 100vh;
}
/* As the app's .sidebar from 1024 px (App.vue): 16 rem. */
.g-sidebar {
  flex: 0 0 16rem;
  width: 16rem;
  padding: 1rem;
}
/* As the app's .shell-content: the `content` container, around the page's
   main (whose padding is inside it, as in the app). */
.g-content {
  flex: 1 1 auto;
  min-width: 0;
  container-type: inline-size;
  container-name: content;
}
</style>
