<script setup lang="ts">
/**
 * G3 S7 (D4): a group of Settings: its heading, then a card of its rows
 * (SettingsRow), one under the other with a line between. Its rows open one
 * at a time; on a page that calls provideSettingsRows(), one at a time
 * across all its groups (lib/settingsRows.ts).
 */
import Card from './Card.vue';
import { groupSettingsRows } from '../../lib/settingsRows';

defineProps<{
  /** Prefix for the heading's id: unique on the page. */
  idBase: string;
  title: string;
  /** One line under the heading, if the group needs it. */
  intro?: string;
}>();

groupSettingsRows();
</script>

<template>
  <section
    class="ui-settings-group"
    :aria-labelledby="`${idBase}-title`"
    data-test="settings-group"
  >
    <h2 :id="`${idBase}-title`" class="ui-settings-group-title">
      {{ title }}
    </h2>
    <p v-if="intro" class="ui-settings-group-intro">{{ intro }}</p>
    <Card class="ui-settings-group-rows"><slot /></Card>
  </section>
</template>

<style>
.ui-settings-group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
}
.ui-settings-group-title {
  font-size: var(--type-section);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.ui-settings-group-intro {
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}
.ui-settings-group-rows {
  min-width: 0;
}
</style>
