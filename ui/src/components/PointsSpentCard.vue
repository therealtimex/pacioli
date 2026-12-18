<script setup lang="ts">
/**
 * Issue 197: the loyalty points a sale earned that later sales have used, when
 * that sale is cancelled or its goods come back: which sales, how many points,
 * what they were worth there, and that those sales don't change. A warning
 * while it can still be decided; said plainly once it has happened.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import { pointsWords } from '../lib/points';
import { t } from '../lib/session';
import type { PointsSpent } from '../lib/view';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  spent: PointsSpent;
  currency: string | null;
  /** A request to cancel the sale; else its goods come back. */
  cancels?: boolean;
  /** On the document's own page: a card like the others there. */
  page?: boolean;
  /**
   * Issue 197: in a batch, past its first document: judged in the order it
   * posts (lead, plan v2), after the documents above.
   */
  batch?: boolean;
}>();
const says = computed(() => {
  const { done, sale } = props.spent;
  const what = props.cancels ? 'cancel' : 'return';
  return t(`pointsSpent.${what}${done ? 'Done' : ''}`, { sale });
});
const rows = computed(() =>
  props.spent.usedOn.map(({ sale, points, value }) => ({
    sale,
    text: t(value === null ? 'pointsSpent.used' : 'pointsSpent.usedWorth', {
      sale,
      points: pointsWords(points),
      value: amt(value ?? '0', props.currency),
    }),
  }))
);
</script>

<template>
  <component
    :is="page ? Card : 'section'"
    :class="page ? 'p-4 sm:p-6' : ''"
    data-test="points-spent"
  >
    <component
      :is="spent.done ? 'div' : Notice"
      :level="spent.done ? undefined : 'attention'"
    >
      <div class="space-y-2">
        <component
          :is="page ? 'h2' : 'h3'"
          class="font-semibold break-words"
          :class="{ 'text-lg': page }"
          >{{ t('pointsSpent.title') }}</component
        >
        <p class="break-words" data-test="points-spent-says">
          <WholeText :text="says" />
        </p>
        <ul class="list-disc pl-5 space-y-1">
          <li
            v-for="r in rows"
            :key="r.sale"
            class="break-words"
            data-test="points-spent-sale"
          >
            <WholeText :text="r.text" />
          </li>
        </ul>
        <p class="break-words">{{ t('pointsSpent.stays') }}</p>
        <p
          v-if="batch && !spent.done"
          class="break-words"
          data-test="points-spent-batch-order"
        >
          {{ t('pointsSpent.inBatch') }}
        </p>
      </div>
    </component>
  </component>
</template>
