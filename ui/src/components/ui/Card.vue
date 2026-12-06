<script setup lang="ts">
/**
 * RealTimeX's Card: a bordered surface with the large radius. Padding is the
 * caller's (p-4 on a phone, more from sm). `as` renders another element or
 * component (a router-link for a card that opens something).
 */
import type { Component } from 'vue';
withDefaults(defineProps<{ as?: string | Component }>(), { as: 'section' });
</script>

<template>
  <component :is="as" class="ui-card"><slot /></component>
</template>

<style>
.ui-card {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: var(--color-text);
  /* #77: a long unbroken name wraps instead of widening the page.
     break-word, not anywhere: a table in a card keeps its own width
     (amounts never break), and its scroll frame scrolls. */
  overflow-wrap: break-word;
}
a.ui-card:hover {
  background: var(--color-hover);
}
</style>
