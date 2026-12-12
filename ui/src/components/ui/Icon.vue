<script setup lang="ts">
/**
 * An icon from Phosphor Icons, regular weight (docs/design.md, Icons), in
 * the current text colour, 1rem unless the caller sizes it. The path data is
 * in icons/phosphor.ts, written by ui/scripts/icons.mjs: no icon package.
 * Decorative: the text beside it says the same, so it is hidden from screen
 * readers. The spinner turns.
 */
import { computed } from 'vue';
import { ALIASES, PATHS } from './icons/phosphor';
import type { PhosphorName } from './icons/phosphor';
import type { IconName } from './types';

const props = defineProps<{ name: IconName }>();
/** Its Phosphor name: an older name (`spinner`, `agent`) is an alias. */
const phosphor = computed<PhosphorName>(() =>
  props.name in ALIASES
    ? ALIASES[props.name as keyof typeof ALIASES]
    : (props.name as PhosphorName)
);
</script>

<template>
  <svg
    class="ui-icon"
    :class="{ 'ui-icon-spin': phosphor === ALIASES.spinner }"
    viewBox="0 0 256 256"
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
    :data-icon="name"
  >
    <path :d="PATHS[phosphor]" />
  </svg>
</template>

<style>
/*
 * Inline, on the text's line: the base styles make every svg a block, which
 * put an icon written inside a line of text (a spinner before "Updating…")
 * on a line of its own. In flex and grid, and when absolutely placed, it
 * is blockified as before.
 */
.ui-icon {
  display: inline-block;
  vertical-align: -0.125em;
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
}
.ui-icon-spin {
  animation: ui-spin 1s linear infinite;
}
@keyframes ui-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
