<script setup lang="ts">
/**
 * Issue 77: the till's scan field, pulled out of pages/Till.vue unchanged so
 * the design gallery can draw the real one. A scanner types a code and
 * Enter; words search, and the arrows and Enter (or a tap) choose one. What
 * was added, or not found, is said under it. The page looks the items up,
 * keeps the cart and puts the focus here (till-scan).
 */
import { t } from '../../lib/session';
import { amt } from '../../lib/format';
import { unitLabel, type TillItem } from '../../lib/till';
import Input from '../ui/Input.vue';
import Label from '../ui/Label.vue';

withDefaults(
  defineProps<{
    /** What is typed (v-model). */
    modelValue: string;
    /** The items found, listed under the field. */
    results: TillItem[];
    /** The one the arrows are on; -1: none. */
    active: number;
    /** What was added, not found, or went wrong. */
    note: string;
    /** The till's currency. */
    currency: string | null;
    /** A sale is being sent. */
    disabled: boolean;
    /** The ids start with this; the gallery shows several at once. */
    idPrefix?: string;
  }>(),
  { idPrefix: 'till' }
);
const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  /** Enter: the chosen one, or the code as typed. */
  (e: 'enter'): void;
  /** Any key (the arrows, Escape). */
  (e: 'key', event: KeyboardEvent): void;
  /** One of the items found. */
  (e: 'add', item: TillItem): void;
}>();
</script>

<template>
  <div class="space-y-1 relative">
    <Label :for="`${idPrefix}-scan`">{{ t('till.scan.label') }}</Label>
    <Input
      :id="`${idPrefix}-scan`"
      :model-value="modelValue"
      @update:model-value="(v: string) => emit('update:modelValue', v)"
      autofocus
      autocomplete="off"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="results.length > 0"
      :aria-controls="`${idPrefix}-results`"
      :aria-activedescendant="
        active >= 0 ? `${idPrefix}-result-${active}` : undefined
      "
      :disabled="disabled"
      data-test="till-scan"
      @keydown.enter.prevent="emit('enter')"
      @keydown="(e: KeyboardEvent) => emit('key', e)"
    />
    <ul
      v-show="results.length"
      :id="`${idPrefix}-results`"
      role="listbox"
      class="till-results scroll-reveal"
      :aria-label="t('till.scan.results')"
      data-test="till-results"
    >
      <li
        v-for="(r, i) in results"
        :id="`${idPrefix}-result-${i}`"
        :key="r.item"
        role="option"
        :aria-selected="i === active"
        class="till-result"
        :class="{ 'till-result-active': i === active }"
        @mousedown.prevent="emit('add', r)"
      >
        <span class="font-medium">{{ r.itemName }}</span>
        {{ ' ' }}
        <span class="tnum"
          >{{ amt(r.rate, currency)
          }}{{ r.unit ? ` / ${unitLabel(r.unit)}` : '' }}</span
        >
        {{ ' ' }}
        <span v-if="r.available !== null" class="text-xs text-text-muted tnum">{{
          t('till.scan.available', {
            quantity: String(r.available),
            unit: unitLabel(r.unit),
          })
        }}</span>
      </li>
    </ul>
    <p class="text-sm text-text-muted" role="status" data-test="till-scan-note">
      {{ note }}
    </p>
  </div>
</template>

<style>
.till-results {
  position: absolute;
  z-index: 10;
  left: 0;
  right: 0;
  max-height: 16rem;
  overflow-y: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg);
}
.till-result {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.25rem 0.75rem;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
}
.till-result-active,
.till-result:hover {
  background: var(--color-chrome-selected);
}
</style>
