<script setup lang="ts">
/**
 * A small line icon, in the current text colour. Pacioli's own glyphs, drawn
 * on a 24 px grid in the weight of RealTimeX's Phosphor icons (the Phosphor set
 * itself is not bundled: no new dependency this round; docs/design.md, Gaps).
 * Decorative: the text beside it says the same, so it is hidden from screen
 * readers.
 */
import type { IconName } from './types';

defineProps<{ name: IconName }>();
</script>

<template>
  <svg
    class="ui-icon"
    :class="{ 'ui-icon-spin': name === 'spinner' }"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
    :data-icon="name"
  >
    <template v-if="name === 'info'">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <circle cx="12" cy="7.75" r="0.5" fill="currentColor" />
    </template>
    <template v-else-if="name === 'check-circle'">
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l2.75 2.75L16.5 9.5" />
    </template>
    <template v-else-if="name === 'warning'">
      <path d="M12 3.5L2.5 20h19z" />
      <path d="M12 10v4" />
      <circle cx="12" cy="17" r="0.5" fill="currentColor" />
    </template>
    <template v-else-if="name === 'warning-circle'">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5V13" />
      <circle cx="12" cy="16.25" r="0.5" fill="currentColor" />
    </template>
    <path v-else-if="name === 'x'" d="M6 6l12 12M18 6L6 18" />
    <template v-else-if="name === 'user'">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.5-3.75 4.5-5.75 8-5.75s6.5 2 8 5.75" />
    </template>
    <template v-else-if="name === 'agent'">
      <rect x="4.5" y="8" width="15" height="11" rx="3" />
      <path d="M12 4v4" />
      <circle cx="9.5" cy="13.5" r="0.75" fill="currentColor" />
      <circle cx="14.5" cy="13.5" r="0.75" fill="currentColor" />
    </template>
    <path
      v-else-if="name === 'shield'"
      d="M12 3l7 3v5.5c0 4.25-3 7.75-7 9.5-4-1.75-7-5.25-7-9.5V6z"
    />
    <path v-else-if="name === 'spinner'" d="M12 3a9 9 0 1 0 9 9" />
    <path
      v-else-if="name === 'folder-open'"
      d="M3 18.5V6a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v2M3 18.5l2.5-7.5h16L19 18.5z"
    />
    <template v-else-if="name === 'sun'">
      <circle cx="12" cy="12" r="4" />
      <path
        d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"
      />
    </template>
    <path
      v-else-if="name === 'moon'"
      d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.75 6.75 0 0 0 10.5 10.5z"
    />
    <template v-else-if="name === 'monitor'">
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </template>
    <template v-else-if="name === 'calendar'">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </template>
  </svg>
</template>

<style>
.ui-icon {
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
