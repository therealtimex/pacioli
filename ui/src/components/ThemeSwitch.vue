<script lang="ts">
/** Each switch's own radio name: the sidebar's and the panel's are both in the page. */
let made = 0;
</script>

<script setup lang="ts">
/**
 * Dark, light, or like this device (the default), as three icons in a row:
 * a monitor, a sun and a moon (the Human, 12-13). The group is named
 * "Theme"; each icon says its choice as its tooltip and to screen readers.
 * They are radio buttons, so the arrow keys move between them. The choice
 * is a preference kept by lib/theme.ts, never the token.
 */
import { computed } from 'vue';
import { currentTheme, pickTheme, themeChoice, THEMES } from '../lib/theme';
import type { ThemeChoice } from '../lib/theme';
import { t } from '../lib/session';
import Icon from './ui/Icon.vue';
import type { IconName } from './ui/types';

const ICONS: Record<ThemeChoice, IconName> = {
  system: 'monitor',
  light: 'sun',
  dark: 'moon',
};
const name = `theme-${++made}`;
// The choice is shared by every switch in the page (the sidebar's and the
// panel's) and Settings' This device (issue 247: lib/theme themeChoice).
currentTheme();
const choice = computed(() => themeChoice.value ?? 'system');
function pick(c: ThemeChoice) {
  pickTheme(c);
}
</script>

<template>
  <fieldset class="theme-switch" data-test="theme">
    <legend class="sr-only">{{ t('app.theme') }}</legend>
    <label
      v-for="m in THEMES"
      :key="m"
      class="theme-option"
      :title="t(`app.theme.${m}`)"
      :data-test="`theme-${m}`"
    >
      <input
        type="radio"
        class="theme-input sr-only"
        :name="name"
        :value="m"
        :checked="choice === m"
        @change="pick(m)"
      />
      <span class="theme-face"
        ><Icon :name="ICONS[m]" /><span class="sr-only">{{
          t(`app.theme.${m}`)
        }}</span></span
      >
    </label>
  </fieldset>
</template>

<style>
/* Three icons in a row, drawn like Tabs: the chosen one raised. */
.theme-switch {
  display: inline-flex;
  gap: 0.125rem;
  margin: 0;
  padding: 0.1875rem;
  border: 0;
  border-radius: var(--radius-lg);
  background: var(--color-tabs-bg);
  min-width: 0;
}
.theme-option {
  position: relative;
  display: inline-flex;
  cursor: pointer;
}
.theme-face {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: var(--radius-md);
  color: var(--color-tabs-fg);
  transition-property: color, background-color;
  transition-duration: 150ms;
}
.theme-face > .ui-icon {
  width: 1.125rem;
  height: 1.125rem;
}
.theme-option:hover .theme-face {
  background: var(--color-hover);
}
.theme-input:checked + .theme-face {
  background: var(--color-tabs-active-bg);
  color: var(--color-tabs-active-fg);
  box-shadow: var(--shadow-sm);
}
.theme-input:focus-visible + .theme-face {
  box-shadow: 0 0 0 2px var(--color-bg), 0 0 0 4px var(--color-focus);
}
</style>
