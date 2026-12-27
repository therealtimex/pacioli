<script lang="ts">
export default { inheritAttrs: false };
</script>

<script setup lang="ts">
/**
 * #72 R1: a date as YYYY-MM-DD, typed or picked, whatever the browser's
 * locale (a `type=date` field shows mm/dd/yyyy in an American browser).
 * It emits a whole, real date only: a half-typed or impossible one stays
 * in the field, marked invalid once left or fully typed, with the form it
 * wants. The calendar button opens the browser's own picker, whose value
 * is ISO in every locale. Attributes (data-test …) go on the text field.
 */
import { computed, onUnmounted, ref, useAttrs, watch } from 'vue';
import { t } from '../../lib/session';
import { isIsoDate } from '../../lib/format';
import FieldError from './FieldError.vue';
import Icon from './Icon.vue';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    id: string;
    size?: 'default' | 'sm';
    disabled?: boolean;
    /** A problem the form found (From after To), said as the field's own. */
    error?: string | null;
    /** Empty is a value too (emitted as ''): an optional date. */
    optional?: boolean;
    /**
     * task w1212 (verifier v1 S3): a form that saves the field emits ''
     * while its text isn't a whole date, so a half-typed date is never
     * saved as the last good one (the form's own check refuses '').
     */
    blankWhenInvalid?: boolean;
  }>(),
  {
    size: 'default',
    disabled: false,
    error: null,
    optional: false,
    blankWhenInvalid: false,
  }
);
const emit = defineEmits<{
  (e: 'update:modelValue', v: string): void;
  /**
   * task vn11: whether the text is a whole, real date (or empty, when
   * optional). A form that saves an optional date refuses a half-typed
   * one, which would otherwise save as the last good date, or as none.
   */
  (e: 'whole', v: boolean): void;
}>();
const attrs = useAttrs();
/** task w1212: a form's own aria-invalid (a server issue) is kept. */
const invalidFromForm = computed(() =>
  [true, 'true'].includes(attrs['aria-invalid'] as boolean | string)
);

const text = ref(props.modelValue);
const touched = ref(false);
/**
 * Issue 403: the format shown as the field is left moves what is below it. By
 * a click that would happen before the click arrives, and it would miss its
 * button. So it waits for the click, or a moment where none comes. On a touch
 * screen the field is left only after the finger is up.
 */
const NO_CLICK_MS = 400;
let pressed = false;
let waits = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const press = () => {
  clearTimeout(timer);
  pressed = true;
};
const over = () => {
  pressed = false;
  if (waits) leftNow();
};
const release = () => {
  clearTimeout(timer);
  timer = setTimeout(over, NO_CLICK_MS);
};
const clicked = () => {
  clearTimeout(timer);
  timer = setTimeout(over);
};
function listen(how: 'addEventListener' | 'removeEventListener') {
  if (typeof window === 'undefined' || !window[how]) return;
  window[how]('pointerdown', press, true);
  window[how]('pointerup', release, true);
  window[how]('pointercancel', release, true);
  window[how]('click', clicked, true);
}
function leftNow() {
  waits = false;
  listen('removeEventListener');
  touched.value = true;
}
/** Back in the field before the wait is over: it isn't left. */
function back() {
  waits = false;
  listen('addEventListener');
}
function left() {
  if (pressed) waits = true;
  else leftNow();
}
onUnmounted(() => {
  clearTimeout(timer);
  listen('removeEventListener');
});
watch(
  () => props.modelValue,
  (v) => {
    // The '' sent for a half-typed date keeps the text being typed.
    if (v === '' && props.blankWhenInvalid && !ok(text.value)) return;
    if (v !== text.value) text.value = v;
    emit('whole', ok(text.value));
  }
);
const ok = (v: string) => isIsoDate(v) || (props.optional && v === '');
const valid = computed(() => isIsoDate(text.value));
const shownError = computed(() => {
  // Product/UX w1212 S2-1: one message. An empty field with the form's own
  // issue says the form's words ("Give the date."); text that isn't a whole
  // date says the format, also when the form refused it at Save.
  if (!ok(text.value)) {
    if (text.value === '' && props.error) return props.error;
    // Task w1215 (sw2 FU 1): the form is right but the day doesn't exist
    // (2026-02-30): say that, not the form.
    if (/^\d{4}-\d{2}-\d{2}$/.test(text.value))
      return t('date.noSuchDay', { date: text.value });
    if (touched.value || text.value.length >= 10 || props.error)
      return t('date.format', { pattern: t('date.placeholder') });
  }
  return props.error || null;
});

/**
 * Task ga7 (Product/UX ga7 ask 3 S3-2, lead OK): invisible format
 * characters (word joiner, zero-width space, BOM, soft hyphen), which a
 * page puts round a date's hyphens to keep it on one line, come along when
 * the date is copied; they are dropped before the text is read.
 */
const INVISIBLE = /[\u2060\u200B\uFEFF\u00AD]/;
const visible = (v: string) => v.replace(new RegExp(INVISIBLE, 'g'), '');
/** A paste is cleaned before maxlength cuts it (14 characters with joiners). */
function paste(e: ClipboardEvent) {
  const raw = e.clipboardData?.getData('text/plain') ?? '';
  if (!INVISIBLE.test(raw)) return;
  e.preventDefault();
  const el = e.target as HTMLInputElement;
  const from = el.selectionStart ?? el.value.length;
  const to = el.selectionEnd ?? from;
  set(visible(el.value.slice(0, from) + raw + el.value.slice(to)).trim());
}

function set(v: string) {
  text.value = v;
  emit('whole', ok(v));
  if (ok(v) && v !== props.modelValue) emit('update:modelValue', v);
  else if (!ok(v) && props.blankWhenInvalid && props.modelValue !== '')
    emit('update:modelValue', '');
}
const picker = ref<HTMLInputElement | null>(null);
function pick() {
  const p = picker.value as
    | (HTMLInputElement & { showPicker?: () => void })
    | null;
  if (!p) return;
  try {
    if (p.showPicker) p.showPicker();
    else p.click();
  } catch {
    p.click();
  }
}
</script>

<template>
  <span class="ui-date" :data-size="size">
    <input
      v-bind="$attrs"
      :id="id"
      class="ui-input tnum"
      :data-size="size"
      type="text"
      inputmode="numeric"
      autocomplete="off"
      maxlength="10"
      :placeholder="t('date.placeholder')"
      :value="text"
      :disabled="disabled"
      :aria-invalid="shownError || invalidFromForm ? 'true' : undefined"
      :aria-describedby="shownError ? `${id}-error` : undefined"
      @input="set(visible(($event.target as HTMLInputElement).value).trim())"
      @paste="paste"
      @focus="back"
      @blur="left"
    />
    <button
      type="button"
      class="ui-date-pick"
      :aria-label="t('date.pick')"
      :title="t('date.pick')"
      :disabled="disabled"
      data-test="date-pick"
      @click="pick"
    >
      <Icon name="calendar" />
    </button>
    <input
      ref="picker"
      type="date"
      class="ui-date-native"
      tabindex="-1"
      aria-hidden="true"
      :value="valid ? text : ''"
      @change="set(($event.target as HTMLInputElement).value)"
    />
  </span>
  <FieldError v-if="shownError" :id="`${id}-error`" :field="id">{{
    shownError
  }}</FieldError>
</template>

<style>
.ui-date {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 10.5rem;
  max-width: 100%;
}
.ui-date .ui-input {
  padding-right: 2.5rem;
}
.ui-date-pick {
  position: absolute;
  right: 0.25rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: var(--radius-md);
  color: var(--color-text-muted);
}
.ui-date[data-size='sm'] .ui-date-pick {
  width: 1.75rem;
  height: 1.75rem;
}
.ui-date-pick:hover {
  color: var(--color-text);
  background: var(--color-surface-subtle);
}
.ui-date-pick:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-focus);
}
.ui-date-pick:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.ui-date-pick .ui-icon {
  width: 1rem;
  height: 1rem;
}
/* The browser's picker opens from here; it is never seen or reached. */
.ui-date-native {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
  border: 0;
  padding: 0;
}
</style>
