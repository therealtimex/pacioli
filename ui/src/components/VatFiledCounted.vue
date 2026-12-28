<script setup lang="ts">
/** Issue 403: what a filed [37] or [38] counts for, and the way to change it. */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import {
  partNames,
  type AskedLine,
  type FiledCanBe,
  type FiledPart,
} from '../lib/vatFiledFor';
import Button from './ui/Button.vue';

const props = defineProps<{
  line: AskedLine;
  parts: FiledPart[];
  items: FiledCanBe[];
  /** Only the owner changes it. */
  owner: boolean;
}>();
const emit = defineEmits<{ (e: 'change'): void }>();
const names = computed(() =>
  partNames(props.line, props.parts, props.items, session.lang, t)
);
</script>

<template>
  <div
    class="space-y-2 text-sm"
    data-test="vat-filed-counted"
    :data-line="line"
  >
    <p class="font-medium">
      {{ t('vatFiled.for.counted', { line: `[${line}]` }) }}
    </p>
    <ul class="space-y-1">
      <li v-for="(n, i) in names" :key="i" class="wrap-anywhere tabular-nums">
        {{ n }}
      </li>
    </ul>
    <Button
      v-if="owner"
      type="button"
      variant="outline"
      size="sm"
      data-test="vat-filed-counted-change"
      @click="emit('change')"
      >{{ t('vatFiled.for.change') }}</Button
    >
  </div>
</template>
