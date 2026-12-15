<script setup lang="ts">
/**
 * RealTimeX's Input: 40 px (36 px with size sm), the large radius, the
 * settings-input fill. Pacioli adds a 1 px border and a focus ring
 * (docs/design.md, Gaps). Attributes (type, id, data-test …) go on the
 * input; `focus()` is exposed for "go to the first missing field".
 */
import { ref } from 'vue';

withDefaults(defineProps<{ modelValue: string; size?: 'default' | 'sm' }>(), {
  size: 'default',
});
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
const el = ref<HTMLInputElement | null>(null);
defineExpose({ focus: () => el.value?.focus() });

/**
 * Task ga8 (issue 169, Product/UX ga8 ask 1, lead OK): invisible format
 * characters (word joiner, zero-width space, BOM, soft hyphen) that come
 * along with text copied from a page or another program are dropped from
 * a paste, as DateField drops them, so a pasted reference matches what
 * the owner sees. Nothing else in the paste changes, and a paste without
 * them is left to the browser.
 */
const INVISIBLE = /[\u2060\u200B\uFEFF\u00AD]/;
const INVISIBLE_G = new RegExp(INVISIBLE, 'g');
function paste(e: ClipboardEvent) {
  const raw = e.clipboardData?.getData('text/plain') ?? '';
  if (!INVISIBLE.test(raw)) return;
  const input = e.target as HTMLInputElement;
  // Verifier ga8 v2: an email or a number field has no caret to put text
  // at (selectionStart is null, setSelectionRange throws). Its paste is
  // left to the browser, and the input event below cleans it.
  if (input.selectionStart === null || input.selectionStart === undefined)
    return;
  e.preventDefault();
  const from = input.selectionStart;
  const to = input.selectionEnd ?? from;
  let clean = raw.replace(INVISIBLE_G, '');
  if (input.maxLength >= 0)
    clean = clean.slice(
      0,
      Math.max(0, input.maxLength - (input.value.length - (to - from)))
    );
  // Product/UX ga8 ask 3 S4-2: inserted as typing is, so Undo still takes
  // it back (the browser then fires input, which emits). Where the browser
  // has no such command, the value is set by hand.
  if (
    clean &&
    typeof document !== 'undefined' &&
    document.execCommand?.('insertText', false, clean)
  )
    return;
  const value = input.value.slice(0, from) + clean + input.value.slice(to);
  input.value = value;
  emit('update:modelValue', value);
  input.setSelectionRange?.(from + clean.length, from + clean.length);
}
/** What the field holds, without those characters (a paste the browser made). */
function onInput(e: Event) {
  const input = e.target as HTMLInputElement;
  const clean = input.value.replace(INVISIBLE_G, '');
  if (clean !== input.value) input.value = clean;
  emit('update:modelValue', clean);
}
</script>

<template>
  <input
    ref="el"
    class="ui-input"
    :data-size="size"
    :value="modelValue"
    @input="onInput"
    @paste="paste"
  />
</template>

<style>
.ui-input,
.ui-textarea {
  display: flex;
  width: 100%;
  border: 1px solid var(--color-border);
  background: var(--color-input);
  color: var(--color-text);
  font: inherit;
  font-size: 0.875rem;
  line-height: 1.25rem;
}
.ui-input {
  height: 2.5rem;
  border-radius: var(--radius-lg);
  padding: 0 1rem;
}
.ui-input[data-size='sm'] {
  height: 2.25rem;
  padding: 0 0.75rem;
}
.ui-input::placeholder,
.ui-textarea::placeholder {
  color: var(--color-placeholder);
}
.ui-input:focus-visible,
.ui-textarea:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-bg), 0 0 0 4px var(--color-focus);
}
.ui-input:disabled,
.ui-textarea:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.ui-input[aria-invalid='true'],
.ui-textarea[aria-invalid='true'] {
  border-color: var(--color-status-danger-border);
}
</style>
