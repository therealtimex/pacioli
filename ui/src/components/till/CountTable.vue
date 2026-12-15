<script setup lang="ts">
/**
 * #21: a count of the till's cash by denomination (opening or closing).
 * Each row: the note or coin, how many (whole numbers), and their value;
 * the total under them, exact (lib/till.ts countTotal). Enter moves to the
 * next count, so a count is typed with the keyboard alone.
 *
 * #97 item 5: or the total alone ("By note" / "Total", by note by
 * default; a till without notes counts by total). The choice and the total
 * live in the same record (lib/till.ts COUNT_BY, COUNT_TOTAL), so the
 * pages send `countBody` as before: a total is one row, counted once.
 */
import { computed } from 'vue';
import {
  COUNT_BY,
  COUNT_TOTAL,
  countBody,
  countByTotal,
  countTotal,
  validCount,
  validCountTotal,
} from '../../lib/till';
import { t } from '../../lib/session';
import { amt } from '../../lib/format';
import { currencyDecimals, toUnits, unitsToString } from '../../lib/money';
import Button from '../ui/Button.vue';

const props = defineProps<{
  denominations: string[];
  currency: string;
  modelValue: Record<string, string>;
  idPrefix: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{
  (e: 'update:modelValue', v: Record<string, string>): void;
}>();

const byTotal = computed(
  () => countByTotal(props.modelValue) || !props.denominations.length
);
const counts = computed(() =>
  countBody(props.denominations, props.modelValue, props.currency)
);
const total = computed(() => countTotal(counts.value));
const lineValue = (d: string) => {
  const c = props.modelValue[d] ?? '';
  if (!validCount(c)) return '';
  const u = (toUnits(d) ?? 0n) * BigInt(c.trim());
  return amt(unitsToString(u), props.currency);
};
const bad = (d: string) => {
  const c = props.modelValue[d] ?? '';
  return c.trim() !== '' && !validCount(c);
};
const typedTotal = computed(() => props.modelValue[COUNT_TOTAL] ?? '');
const badTotal = computed(
  () =>
    typedTotal.value.trim() !== '' &&
    !validCountTotal(typedTotal.value, props.currency)
);
function set(d: string, v: string) {
  emit('update:modelValue', { ...props.modelValue, [d]: v });
}
function countBy(how: 'note' | 'total') {
  emit('update:modelValue', { ...props.modelValue, [COUNT_BY]: how });
}
function next(i: number, e: KeyboardEvent) {
  const el = document.getElementById(`${props.idPrefix}-${i + 1}`);
  if (el) {
    e.preventDefault();
    el.focus();
  }
}
</script>

<template>
  <div class="space-y-2">
    <div
      v-if="denominations.length"
      class="flex flex-wrap gap-2"
      role="group"
      :aria-label="t('till.count.how')"
    >
      <Button
        size="sm"
        :variant="byTotal ? 'outline' : 'secondary'"
        :aria-pressed="!byTotal"
        :disabled="disabled"
        :data-test="`${idPrefix}-by-note`"
        @click="countBy('note')"
        >{{ t('till.count.byNote') }}</Button
      >
      <Button
        size="sm"
        :variant="byTotal ? 'secondary' : 'outline'"
        :aria-pressed="byTotal"
        :disabled="disabled"
        :data-test="`${idPrefix}-by-total`"
        @click="countBy('total')"
        >{{ t('till.count.byTotal') }}</Button
      >
    </div>

    <div v-if="byTotal" class="space-y-1">
      <label :for="`${idPrefix}-total-input`" class="text-sm font-medium">{{
        t('till.count.totalLabel')
      }}</label>
      <input
        :id="`${idPrefix}-total-input`"
        class="ui-input till-count-total tnum text-right"
        data-size="sm"
        inputmode="decimal"
        autocomplete="off"
        :value="typedTotal"
        :disabled="disabled"
        :aria-invalid="badTotal"
        @input="
          set(COUNT_TOTAL, ($event.target as HTMLInputElement).value)
        "
      />
      <p class="text-sm font-semibold tnum">
        {{ t('till.count.total') }}:
        <span :data-test="`${idPrefix}-total`">{{ amt(total, currency) }}</span>
      </p>
      <p v-if="badTotal" class="text-sm text-status-danger-fg" role="alert">
        {{
          currencyDecimals(currency) === 0
            ? t('till.count.totalDigits')
            : t('till.count.totalBad')
        }}
      </p>
    </div>

    <div v-else class="overflow-x-auto">
      <table class="tbl till-count-tbl" :data-test="`${idPrefix}-count`">
        <thead>
          <tr>
            <th>{{ t('till.count.denomination') }}</th>
            <th class="num">{{ t('till.count.count') }}</th>
            <th class="num">{{ t('till.count.value') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(d, i) in denominations" :key="d">
            <td class="tnum">
              <label :for="`${idPrefix}-${i}`">{{ amt(d, currency) }}</label>
            </td>
            <td class="num">
              <input
                :id="`${idPrefix}-${i}`"
                class="ui-input till-count-input tnum text-right"
                data-size="sm"
                inputmode="numeric"
                autocomplete="off"
                :value="modelValue[d] ?? ''"
                :disabled="disabled"
                :aria-invalid="bad(d)"
                :data-denomination="d"
                @input="set(d, ($event.target as HTMLInputElement).value)"
                @keydown.enter="next(i, $event)"
              />
            </td>
            <td class="num">{{ lineValue(d) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="font-semibold">
            <td colspan="2">{{ t('till.count.total') }}</td>
            <td class="num" :data-test="`${idPrefix}-total`">
              {{ amt(total, currency) }}
            </td>
          </tr>
        </tfoot>
      </table>
      <p
        v-if="denominations.some(bad)"
        class="text-sm text-status-danger-fg"
        role="alert"
      >
        {{ t('till.count.whole') }}
      </p>
    </div>
  </div>
</template>

<style>
.till-count-input {
  width: 6rem;
}
.till-count-total {
  width: 12rem;
  max-width: 100%;
}
/* Task ga5 (G3 area 4): at phone width the count fits the window in every
   language (it scrolled 5-16 px at 320 in vi and pl): the headings wrap
   between their words, the count field is narrower. */
@media (max-width: 479px) {
  .till-count-tbl th.num {
    white-space: normal;
  }
  .till-count-tbl .till-count-input {
    width: 4.5rem;
  }
}
</style>
