<script setup lang="ts">
/**
 * #71 (ui r94): below 1024 px, Menu opens the sidebar's list as a panel
 * from the left. It is modal (aria-modal, a backdrop, Tab kept inside):
 * focus starts on the current page's item (or its section's); Escape, Close or the backdrop
 * close it and App gives focus back to Menu; choosing a page closes it and
 * the new page's heading takes focus (lib/focusHeading).
 */
import { nextTick, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { t } from '../lib/session';
import ShellNav from './ShellNav.vue';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{
  /** `back`: give focus back to Menu (Escape, Close, the backdrop). */
  (e: 'close', back: boolean): void;
  (e: 'sign-out'): void;
}>();
const route = useRoute();
const panel = ref<HTMLElement | null>(null);

const FOCUSABLE =
  'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
function focusables(): HTMLElement[] {
  const el = panel.value;
  if (!el || typeof el.querySelectorAll !== 'function') return [];
  return [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (x) => typeof x.getClientRects !== 'function' || x.getClientRects().length
  );
}

/**
 * Product/UX U1 review S4 11: while the panel is open the page behind it
 * doesn't scroll (the root's overflow, put back as it was on close).
 */
let lockedFrom: string | null = null;
function lock(on: boolean) {
  const root =
    typeof document === 'undefined' ? undefined : document.documentElement;
  if (!root?.style) return;
  if (on && lockedFrom === null) {
    lockedFrom = root.style.overflow;
    root.style.overflow = 'hidden';
  } else if (!on && lockedFrom !== null) {
    root.style.overflow = lockedFrom;
    lockedFrom = null;
  }
}
onUnmounted(() => lock(false));
watch(
  () => props.open,
  (o) => {
    lock(o);
    if (!o) return;
    void nextTick(() => {
      const el = panel.value;
      // G3 S6: the current page's item, or its section's (Reports on a report).
      const current = el?.querySelector?.<HTMLElement>('[aria-current]');
      (current ?? focusables()[0])?.focus();
    });
  }
);
watch(
  () => route.fullPath,
  () => {
    if (props.open) emit('close', false);
  }
);

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    emit('close', true);
    return;
  }
  if (e.key !== 'Tab') return;
  const list = focusables();
  if (!list.length) return;
  const first = list[0];
  const last = list[list.length - 1];
  const at = typeof document === 'undefined' ? null : document.activeElement;
  if (e.shiftKey && at === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && at === last) {
    e.preventDefault();
    first.focus();
  }
}
</script>

<template>
  <div v-if="open" class="drawer" data-test="menu-panel" @keydown="onKey">
    <div
      class="drawer-backdrop"
      data-test="menu-backdrop"
      @click="emit('close', true)"
    />
    <div
      id="app-menu"
      ref="panel"
      class="drawer-panel scroll-reveal"
      role="dialog"
      aria-modal="true"
      :aria-label="t('app.menu')"
    >
      <button
        type="button"
        class="drawer-close"
        data-test="menu-close"
        @click="emit('close', true)"
      >
        {{ t('app.closeMenu') }}
      </button>
      <ShellNav mode="panel" @sign-out="emit('sign-out')" />
    </div>
  </div>
</template>

<style>
.drawer {
  position: fixed;
  inset: 0;
  z-index: 30;
}
.drawer-backdrop {
  position: absolute;
  inset: 0;
  background: var(--color-overlay);
}
.drawer-panel {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: min(18rem, 85vw);
  overflow-y: auto;
  background: var(--color-chrome);
  border-right: 1px solid var(--color-border);
  box-shadow: var(--shadow-lg);
  display: flex;
  flex-direction: column;
}
.drawer-close {
  align-self: flex-end;
  margin: 0.5rem 0.5rem 0;
  background: none;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 0.25rem 0.625rem;
  font-size: 0.875rem;
  color: var(--color-text);
}
.drawer-close:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-focus);
}
</style>
