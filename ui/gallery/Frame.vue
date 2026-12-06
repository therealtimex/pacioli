<script setup lang="ts">
/**
 * One gallery page as the app would draw it, inside the review bar's
 * iframe (so the window's width is the chosen width and the media queries
 * apply). The theme is set on <html> as the app does, and never stored.
 * The chosen scenario's focus is set once it is drawn.
 */
import { computed, defineComponent, nextTick, onMounted } from 'vue';
import type { Component } from 'vue';
import type { GalleryState } from './types';
import { ALL, ENTRIES, readChoice, writeChoice } from './registry';

const choice = readChoice(window.location.search);
document.documentElement.setAttribute('data-theme', choice.theme);
const entry = ENTRIES.find((e) => e.id === choice.page);
const shown = computed(() =>
  !entry
    ? []
    : choice.scenario === ALL
    ? entry.states
    : entry.states.filter((s) => s.id === choice.scenario)
);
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
 * hidden: the container is the whole frame.
 */
const sidebarOpen = choice.width === 1024;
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
    const el =
      document.querySelector<HTMLElement>(
        `[data-g-state="${one.id}"] ${one.focus}`
      ) ?? document.querySelector<HTMLElement>(one.focus);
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
      <main class="p-4 sm:p-6 space-y-6" data-gallery-frame>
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
