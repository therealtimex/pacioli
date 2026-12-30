<script setup lang="ts">
/**
 * What a typed price was read as, under its field, or the question when it can
 * be read two ways ("500.000": half a million, or 500 with three decimals).
 * One answer holds for all prices of the document, and can be changed.
 */
import { computed, nextTick } from 'vue';
import { amt } from '../lib/format';
import { t } from '../lib/session';
import { priceReading, typedNumber } from '../lib/typedNumber';
import type { Marks } from '../lib/typedNumber';
import TypedNumber from './TypedNumber.vue';
import Button from './ui/Button.vue';

const props = defineProps<{
  text: string;
  marks: Marks;
  currency: string;
  /** The field's id: focus goes back to it, and the question's id is from it. */
  field: string;
}>();
const emit = defineEmits<{ (e: 'answer', marks: Marks): void }>();

/** Both values, when nothing answered yet says which; the mark it is about. */
const both = computed(() => {
  const read = typedNumber(props.text, priceReading());
  const two = read && 'issue' in read ? read.issue.params : undefined;
  return two?.small === undefined ? null : two;
});
const mark = computed(() => (props.text.includes(',') ? ',' : '.'));
const isAnswered = computed(() => Boolean(props.marks[mark.value]));
const money = (v: unknown) =>
  `${amt(String(v), props.currency || null)} ${props.currency}`.trim();

async function answer(means: 'thousands' | 'decimal' | undefined) {
  emit('answer', { ...props.marks, [mark.value]: means });
  await nextTick();
  if (typeof document !== 'undefined')
    document.getElementById(props.field)?.focus();
}
</script>

<template>
  <div
    v-if="both && !isAnswered"
    class="space-y-1"
    role="group"
    :aria-labelledby="`${field}-which`"
    data-test="price-which"
  >
    <p :id="`${field}-which`" class="text-sm" role="status">
      {{
        t('draft.typed.which', {
          whole: money(both.whole),
          small: money(both.small),
        })
      }}
    </p>
    <div class="flex flex-wrap gap-2">
      <Button
        variant="outline"
        size="sm"
        data-test="price-whole"
        @click="answer('thousands')"
        >{{ money(both.whole) }}</Button
      >
      <Button
        variant="outline"
        size="sm"
        data-test="price-small"
        @click="answer('decimal')"
        >{{ money(both.small) }}</Button
      >
    </div>
  </div>
  <div v-else>
    <TypedNumber :text="text" :how="priceReading(marks)" :currency="currency" />
    <div v-if="both" class="text-right">
      <Button
        variant="ghost"
        size="sm"
        data-test="price-change"
        @click="answer(undefined)"
        >{{ t('draft.typed.change') }}</Button
      >
    </div>
  </div>
</template>
