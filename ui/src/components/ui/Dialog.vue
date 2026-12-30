<script lang="ts">
/**
 * Shared by every dialog (this block runs once for the module; the setup
 * block below once per dialog). Dialogs open at once (the password asked
 * again over the page's own): the one opened last is on top, and the page
 * stays inert until the last closes.
 */
let opened = 0;
let openNow = 0;
export default { inheritAttrs: false };
</script>

<script setup lang="ts">
/**
 * RealTimeX's Dialog, as a modal over the page:
 *
 * - opening it moves focus inside (the first control marked `autofocus`,
 *   else the box itself, so a screen reader reads the title first);
 * - Tab and Shift+Tab stay inside; the page behind is inert;
 * - closing it returns focus to the control that opened it, when it is
 *   still on the page;
 * - `dismissal="quick"` (the default) closes on Esc or a click outside;
 *   `dismissal="explicit"` closes only through a button in the dialog.
 *   The decide confirmation is explicit: a stray Esc never answers it.
 *
 * The parent owns `open` and closes it on `close` (asked by Esc or a click
 * outside, quick dismissal only). Attributes (data-test …) go on the box.
 */
import { nextTick, onBeforeUnmount, ref, useSlots, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    dismissal?: 'quick' | 'explicit';
    /** alertdialog: a decision that needs an answer. */
    role?: 'dialog' | 'alertdialog';
    id?: string;
    /** Room for a document (#11's confirmation shows the stored content). */
    wide?: boolean;
  }>(),
  { dismissal: 'quick', role: 'dialog', id: 'ui-dialog', wide: false }
);
const emit = defineEmits<{ (e: 'close'): void }>();
const slots = useSlots();
const box = ref<HTMLElement | null>(null);
let opener: HTMLElement | null = null;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** This dialog's place among those open (`opened`, above). */
const layer = ref(0);

function setInert(on: boolean) {
  openNow = Math.max(0, openNow + (on ? 1 : -1));
  const app = document.getElementById('app');
  if (!app) return;
  if (openNow > 0) app.setAttribute('inert', '');
  else app.removeAttribute('inert');
}

watch(
  () => props.open,
  async (open, was) => {
    if (open) {
      layer.value = ++opened;
      opener =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setInert(true);
      await nextTick();
      const first = box.value?.querySelector<HTMLElement>('[autofocus]');
      (first ?? box.value)?.focus();
    } else if (was) {
      // Not for a dialog that mounts closed: it was never counted in.
      setInert(false);
      const back = opener;
      opener = null;
      // After the page re-renders: the opener may be disabled until then.
      await nextTick();
      if (back?.isConnected) back.focus();
    }
  },
  { immediate: true }
);
onBeforeUnmount(() => {
  if (props.open) setInert(false);
});

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault();
    if (props.dismissal === 'quick') emit('close');
    return;
  }
  if (e.key !== 'Tab' || !box.value) return;
  const items = [...box.value.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.offsetParent !== null
  );
  if (!items.length) {
    e.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === box.value)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

function onOverlay() {
  if (props.dismissal === 'quick') emit('close');
  // Explicit: the dialog stays, and so does the keyboard user's place.
  else if (!box.value?.contains(document.activeElement)) box.value?.focus();
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="ui-dialog-root" :style="{ zIndex: 50 + layer }">
      <!-- mousedown.prevent: a click outside never takes focus away. -->
      <div
        class="ui-dialog-overlay"
        aria-hidden="true"
        @mousedown.prevent
        @click="onOverlay"
      />
      <div
        ref="box"
        v-bind="$attrs"
        class="ui-dialog"
        :class="{ 'ui-dialog-wide': wide }"
        :role="role"
        aria-modal="true"
        :aria-labelledby="`${id}-title`"
        :aria-describedby="slots.description ? `${id}-description` : undefined"
        :data-dismissal="dismissal"
        tabindex="-1"
        @keydown="onKey"
      >
        <div class="ui-dialog-header">
          <h2 :id="`${id}-title`" class="ui-dialog-title">
            <slot name="title" />
          </h2>
          <div
            v-if="slots.description"
            :id="`${id}-description`"
            class="ui-dialog-description"
          >
            <slot name="description" />
          </div>
        </div>
        <div class="ui-dialog-body scroll-reveal"><slot /></div>
        <div v-if="slots.footer" class="ui-dialog-footer">
          <slot name="footer" />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style>
.ui-dialog-root {
  position: relative;
}
.ui-dialog-overlay {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: var(--color-overlay);
}
.ui-dialog {
  position: fixed;
  left: 50%;
  top: 50%;
  z-index: 50;
  transform: translate(-50%, -50%);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  /* Product/UX G1 review S3-2 (lead r114): one column no wider than the
     box, so a long word breaks instead of widening the body. */
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  width: 100%;
  max-width: 32rem;
  max-height: calc(100vh - 2rem);
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  padding: 1.5rem;
  box-shadow: var(--shadow-lg);
  font-size: 0.875rem;
  line-height: 1.25rem;
}
.ui-dialog-wide {
  max-width: min(56rem, calc(100vw - 2rem));
}
.ui-dialog:focus {
  outline: none;
}
.ui-dialog-header {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  text-align: center;
}
.ui-dialog-title {
  font-size: 1.125rem;
  line-height: 1.25;
  font-weight: 600;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
.ui-dialog-description {
  color: var(--color-text-muted);
  overflow-wrap: break-word;
}
/* A long word (a party's name, a reference) breaks where it would
   overflow: the body scrolls down, never sideways (Product/UX G1 review
   S3-2). break-word, not anywhere: a table in a dialog keeps its figures
   whole. */
.ui-dialog-body {
  min-height: 0;
  overflow-y: auto;
  overflow-wrap: break-word;
  overscroll-behavior: contain;
}
.ui-dialog-footer {
  display: flex;
  flex-direction: column-reverse;
  gap: 0.5rem;
}
@media (min-width: 640px) {
  .ui-dialog {
    border-radius: var(--radius-lg);
  }
  .ui-dialog-header {
    text-align: left;
  }
  .ui-dialog-footer {
    flex-direction: row;
    justify-content: flex-end;
  }
}
</style>
