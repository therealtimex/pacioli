<script setup lang="ts">
/**
 * Dark, light, or like this device (the default). The choice is a
 * preference kept by lib/theme.ts, never the token.
 */
import { ref } from 'vue';
import { applyTheme, storedTheme, THEMES, type ThemeChoice } from '../lib/theme';
import { t } from '../lib/session';
import Select from './ui/Select.vue';

const choice = ref<ThemeChoice>(storedTheme());
function pick(v: string) {
  const c = (THEMES as readonly string[]).includes(v)
    ? (v as ThemeChoice)
    : 'system';
  choice.value = c;
  applyTheme(c);
}
</script>

<template>
  <label class="flex items-center">
    <span class="sr-only">{{ t('app.theme') }}</span>
    <Select
      :model-value="choice"
      :title="t('app.theme')"
      data-test="theme"
      @update:model-value="pick"
    >
      <option v-for="m in THEMES" :key="m" :value="m">
        {{ t(`app.theme.${m}`) }}
      </option>
    </Select>
  </label>
</template>
