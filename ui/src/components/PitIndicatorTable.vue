<script setup lang="ts">
/**
 * issue 109: the indicators of a payroll tax return (05/KK-TNCN for a
 * quarter, 05/QTT-TNCN for a year) in the form's order, with their printed
 * Vietnamese labels, the session's words under them, people as counts and
 * amounts in đồng. Taken from PitReturnSheet (task vn11), for both returns.
 */
import { computed } from 'vue';
import { t, tn } from '../lib/session';
import { amt } from '../lib/format';
import type { PitIndicator } from '../lib/pitReturn';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const props = defineProps<{
  indicators: PitIndicator[];
  currency: string;
  title: string;
  /** The label in the session's language; '' in Vietnamese. */
  words: (i: PitIndicator) => string;
}>();
/** A count of people as a number; an amount in the return's currency. */
const shown = (i: PitIndicator) =>
  typeof i.value === 'number'
    ? tn('pitReturn.people', i.value)
    : amt(i.value, props.currency);
const secondary = computed(() =>
  props.indicators
    .filter((i) => i.basis === 'secondary')
    .map((i) => `[${i.id}]`)
);
</script>

<template>
  <div class="pit-indicators space-y-4">
    <Card
      as="div"
      class="overflow-x-auto"
      tabindex="0"
      role="region"
      :aria-label="t('statement.frame', { title })"
    >
      <table class="tbl tbl-statement" data-test="pit-return-lines">
        <thead>
          <tr>
            <th scope="col">{{ t('vatReturn.col.indicator') }}</th>
            <th scope="col">{{ t('vatReturn.col.label') }}</th>
            <th scope="col" class="num">{{ t('vatReturn.col.value') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="i in indicators"
            :key="i.id"
            :data-indicator="i.id"
            :data-secondary="i.basis === 'secondary' ? 'true' : undefined"
          >
            <th scope="row" class="tax-id whitespace-nowrap font-semibold">
              [{{ i.id }}]
            </th>
            <td>
              <span lang="vi">{{ i.label }}</span>
              <span v-if="words(i)" class="block text-sm text-text-muted">{{
                words(i)
              }}</span>
              <span
                v-if="i.formula"
                class="block text-xs text-text-muted"
                data-test="formula"
                >{{ i.formula }}</span
              >
              <!-- On its own line: in Vietnamese no line sits between it and
                   the label (Product/UX 15 S4-1). -->
              <div v-if="i.basis === 'secondary'" class="mt-1">
                <Badge variant="warning" size="compact" data-test="secondary">{{
                  t('vatReturn.secondary')
                }}</Badge>
              </div>
            </td>
            <td class="num whitespace-nowrap" data-test="value">
              {{ shown(i) }}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>

    <p v-if="secondary.length" class="text-sm" data-test="pit-return-secondary">
      {{ t('pitReturn.secondaryWhy', { lines: secondary.join(', ') }) }}
    </p>
  </div>
</template>

<style>
/* The form's numbers as printed, not the table's capitals. */
.pit-indicators th.tax-id {
  text-transform: none;
}
</style>
