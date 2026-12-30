<script setup lang="ts">
/**
 * What a typed amount, price or quantity was read as, under its field, before
 * anything is saved: "500.000" is half a million đồng, not 500.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import { formatNumber } from '../lib/money';
import { session, t } from '../lib/session';
import { typedValue } from '../lib/typedNumber';
import type { Reading } from '../lib/typedNumber';

const props = defineProps<{
  text: string;
  how: number | Reading;
  /** Null for a quantity: said only when it has a dot, a comma or a space. */
  currency: string | null;
  /** At the till, where nobody is asked. */
  isLarge?: boolean;
}>();
const read = computed(() => {
  const value = typedValue(props.text, props.how);
  if (!value) return '';
  if (props.currency !== null)
    return `${amt(value, props.currency || null)} ${props.currency}`.trim();
  return /^\d+$/.test(props.text.trim())
    ? ''
    : formatNumber(value, session.lang);
});
</script>

<template>
  <p
    v-if="read"
    class="tnum text-right"
    :class="isLarge ? 'text-lg font-semibold' : 'text-xs text-text-muted'"
    data-test="typed-read"
  >
    {{ t('draft.typed.read', { value: read }) }}
  </p>
</template>
