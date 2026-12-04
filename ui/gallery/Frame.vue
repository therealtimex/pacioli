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
        <h2 :id="`state-${s.id}`" class="text-sm font-semibold text-text-muted">
          {{ s.label }}
        </h2>
        <a
          v-if="s.alone && choice.scenario === ALL"
          class="text-accent-text underline"
          :href="alone(s.id)"
          target="_top"
          >Show this state alone</a
        >
        <component :is="view(s)" v-else />
      </section>
    </template>
  </main>
</template>
