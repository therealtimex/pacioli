<script setup lang="ts">
/**
 * The Pacioli design gallery's review bar (#77): the page (a component),
 * the scenario (one state, or all), the theme and the width; G3 S10a: the
 * layout (every state stacked, or one at a time under the strip of its
 * states; a Screen is always one at a time). The chosen page draws in an
 * iframe at that width, so the app's media queries apply as in a window
 * that wide. The address keeps the choice, so a review can link straight
 * to it. No server, no token: sample data only.
 */
import { computed, onBeforeUnmount, onMounted, reactive, watch } from 'vue';
import Label from '../src/components/ui/Label.vue';
import Select from '../src/components/ui/Select.vue';
import { ALL, ENTRIES, readChoice, writeChoice } from './registry';
import type { Choice } from './registry';
import { sourcePath, STATE_KINDS, THEMES, WIDTHS } from './types';

/**
 * Where a visitor reads more (lead r114, Product/UX G1 S3-5): the
 * repository, the gallery's own section of docs/design.md, issue #77, and
 * each component's source on master.
 */
const REPO = 'https://github.com/therealtimex/pacioli';
const LINKS = {
  repo: REPO,
  docs: `${REPO}/blob/master/docs/design.md#gallery`,
  issue: `${REPO}/issues/77`,
};
const sourceUrl = (path: string) => `${REPO}/blob/master/${path}`;

const choice = reactive<Choice>(readChoice(window.location.hash));
const entry = computed(() => ENTRIES.find((e) => e.id === choice.page));
const groups = computed(() => [...new Set(ENTRIES.map((e) => e.group))]);
const screen = computed(() => entry.value?.group === 'Screens');
const frameSrc = computed(
  () => `./index.html?frame=1&${writeChoice({ ...choice })}`
);
const notApplicable = computed(() =>
  STATE_KINDS.flatMap((k) => {
    const why = entry.value?.notApplicable?.[k];
    return why ? [{ kind: k, why }] : [];
  })
);

function onPage(v: string) {
  choice.page = v;
  choice.scenario = ALL;
}
function fromAddress() {
  Object.assign(choice, readChoice(window.location.hash));
}
watch(
  choice,
  (c) => {
    const hash = `#${writeChoice({ ...c })}`;
    if (window.location.hash !== hash)
      window.history.replaceState(null, '', hash);
    document.title = `${entry.value?.title ?? ''} · Pacioli design gallery`;
  },
  { immediate: true }
);
onMounted(() => window.addEventListener('hashchange', fromAddress));
onBeforeUnmount(() => window.removeEventListener('hashchange', fromAddress));
</script>

<template>
  <!-- Lead r117 (Product/UX S4-6): the window's height, the bar at its
       own height and the frame taking the rest, so the page doesn't scroll
       as well as the frame. Below 16rem left, the page scrolls instead of
       the frame shrinking further. -->
  <div class="g-page bg-bg text-text">
    <header
      class="flex-shrink-0 bg-chrome border-b border-border px-4 py-3 space-y-3"
      data-test="review-bar"
    >
      <h1 class="text-lg font-bold">Pacioli design gallery</h1>
      <p class="text-sm text-text-muted" data-test="g-context">
        Pacioli is open-source, agent-first accounting: an agent drafts, a
        person approves. This gallery draws its real components with sample
        data, in each state, theme and width.
        <a class="text-accent-text underline" :href="LINKS.repo">Repository</a>
        ·
        <a class="text-accent-text underline" :href="LINKS.docs"
          >How the gallery works</a
        >
        ·
        <a class="text-accent-text underline" :href="LINKS.issue">Issue #77</a>
      </p>
      <div class="flex flex-wrap items-end gap-3">
        <div class="space-y-1">
          <Label for="g-page">Page</Label>
          <Select
            id="g-page"
            :model-value="choice.page"
            data-test="g-page"
            @update:model-value="onPage"
          >
            <optgroup v-for="g in groups" :key="g" :label="g">
              <option
                v-for="e in ENTRIES.filter((x) => x.group === g)"
                :key="e.id"
                :value="e.id"
              >
                {{ e.title }}
              </option>
            </optgroup>
          </Select>
        </div>
        <div class="space-y-1">
          <Label for="g-scenario">Scenario</Label>
          <Select
            id="g-scenario"
            v-model="choice.scenario"
            data-test="g-scenario"
          >
            <option :value="ALL">All states</option>
            <option v-for="s in entry?.states ?? []" :key="s.id" :value="s.id">
              {{ s.label }}
            </option>
          </Select>
        </div>
        <div v-if="!screen" class="space-y-1">
          <Label for="g-layout">Layout</Label>
          <Select
            id="g-layout"
            :model-value="choice.strip ? 'strip' : 'stack'"
            data-test="g-layout"
            @update:model-value="(v: string) => (choice.strip = v === 'strip')"
          >
            <option value="stack">Every state, stacked</option>
            <option value="strip">One state, with the strip of states</option>
          </Select>
        </div>
        <div class="space-y-1">
          <Label for="g-theme">Theme</Label>
          <Select id="g-theme" v-model="choice.theme" data-test="g-theme">
            <option v-for="th in THEMES" :key="th" :value="th">
              {{ th === 'light' ? 'Light' : 'Dark' }}
            </option>
          </Select>
        </div>
        <div class="space-y-1">
          <Label for="g-width">Width</Label>
          <Select
            id="g-width"
            :model-value="String(choice.width)"
            data-test="g-width"
            @update:model-value="(v: string) => (choice.width = Number(v))"
          >
            <option v-for="w in WIDTHS" :key="w" :value="String(w)">
              {{ w === 1024 ? '1024 (sidebar open)' : String(w) }}
            </option>
          </Select>
        </div>
      </div>
      <div v-if="entry" class="text-sm text-text-muted space-y-1">
        <p>
          {{ entry.about }}
          <a
            class="text-accent-text underline"
            :href="sourceUrl(sourcePath(entry))"
            data-test="g-source"
            ><code class="font-mono">{{ sourcePath(entry) }}</code></a
          >
        </p>
        <div v-if="notApplicable.length">
          <p>States it doesn’t have:</p>
          <ul class="list-disc pl-5">
            <li v-for="n in notApplicable" :key="n.kind" data-test="g-na">
              <span class="font-semibold">{{ n.kind }}</span
              >: {{ n.why }}
            </li>
          </ul>
        </div>
        <!-- The frame in a tab of its own: no review bar, the window's own
             width. A focus state shows its ring here and there alike; under
             All states each one links "Show this state alone" (lead r114). -->
        <p>
          <a
            class="text-accent-text underline"
            :href="frameSrc"
            target="_blank"
            rel="noopener"
            data-test="g-alone"
            >Open this page on its own</a
          >
          (in a new tab, without the review bar, as wide as your window)
        </p>
      </div>
    </header>
    <div class="g-stage" data-test="g-stage">
      <iframe
        :key="frameSrc"
        :src="frameSrc"
        :title="`${entry?.title ?? ''}, ${choice.width} px, ${choice.theme}`"
        class="block border-0 bg-bg"
        :style="{ width: `${choice.width}px`, height: '100%' }"
        data-test="g-frame"
      />
    </div>
  </div>
</template>

<style>
.g-page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
}
.g-stage {
  flex: 1 1 auto;
  min-height: 16rem;
  overflow-x: auto;
  overflow-y: hidden;
}
</style>
