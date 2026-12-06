<script setup lang="ts">
/**
 * RealTimeX's Tabs (pill variant), for one choice of what a region shows: the
 * approvals' status, the bank lines' status, the trial balance's format,
 * VAT sales or purchases. A tablist: only the chosen tab is in the Tab
 * order; Left/Right, Home and End move and choose (automatic activation,
 * as in RealTimeX). The caller marks its region role="tabpanel" with
 * id=`controls` and aria-labelledby=`${idBase}-${chosen value}`.
 */
import { nextTick, ref } from 'vue';
import type { TabItem } from './types';

const props = defineProps<{
  modelValue: string;
  items: TabItem[];
  label: string;
  idBase: string;
  controls?: string;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
const list = ref<HTMLElement | null>(null);

async function choose(i: number) {
  const item = props.items[i];
  if (!item) return;
  if (item.value !== props.modelValue) emit('update:modelValue', item.value);
  await nextTick();
  list.value
    ?.querySelector<HTMLElement>(
      `#${CSS.escape(`${props.idBase}-${item.value}`)}`
    )
    ?.focus();
}

function onKey(e: KeyboardEvent) {
  const n = props.items.length;
  const at = props.items.findIndex((i) => i.value === props.modelValue);
  const next =
    e.key === 'ArrowRight'
      ? (at + 1) % n
      : e.key === 'ArrowLeft'
      ? (at - 1 + n) % n
      : e.key === 'Home'
      ? 0
      : e.key === 'End'
      ? n - 1
      : -1;
  if (next < 0) return;
  e.preventDefault();
  void choose(next);
}
</script>

<template>
  <div
    ref="list"
    class="ui-tabs"
    role="tablist"
    :aria-label="label"
    @keydown="onKey"
  >
    <button
      v-for="(item, i) in items"
      :id="`${idBase}-${item.value}`"
      :key="item.value"
      type="button"
      role="tab"
      class="ui-tab"
      :aria-selected="item.value === modelValue"
      :aria-controls="controls"
      :tabindex="item.value === modelValue ? 0 : -1"
      :data-state="item.value === modelValue ? 'active' : 'inactive'"
      v-bind="item.attrs"
      @click="choose(i)"
    >
      {{ item.label }}
    </button>
  </div>
</template>

<style>
.ui-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  width: fit-content;
  max-width: 100%;
  border-radius: var(--radius-lg);
  padding: 0.25rem;
  background: var(--color-tabs-bg);
  color: var(--color-tabs-fg);
}
.ui-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  border-radius: var(--radius-md);
  padding: 0.375rem 0.875rem;
  font-size: 0.875rem;
  line-height: 1.25rem;
  font-weight: 500;
  color: var(--color-tabs-fg);
  transition-property: color, background-color;
  transition-duration: 150ms;
}
.ui-tab:hover {
  background: var(--color-hover);
}
.ui-tab[data-state='active'] {
  background: var(--color-tabs-active-bg);
  color: var(--color-tabs-active-fg);
  font-weight: 600;
  box-shadow: var(--shadow-sm);
}
.ui-tab:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-bg), 0 0 0 4px var(--color-focus);
}
</style>
