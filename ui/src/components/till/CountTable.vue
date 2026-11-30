<script setup lang="ts">
/**
 * #21: a count of the till's cash by denomination (opening or closing).
 * Each row: the note or coin, how many (whole numbers), and their value;
 * the total under them, exact (lib/till.ts countTotal). Enter moves to the
 * next count, so a count is typed with the keyboard alone.
 */
import { computed } from 'vue';
import { countBody, countTotal, validCount } from '../../lib/till';
import { t } from '../../lib/session';
import { amt } from '../../lib/format';
import { toUnits, unitsToString } from '../../lib/money';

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

const counts = computed(() => countBody(props.denominations, props.modelValue));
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
function set(d: string, v: string) {
  emit('update:modelValue', { ...props.modelValue, [d]: v });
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
  <div class="overflow-x-auto">
    <table class="tbl" :data-test="`${idPrefix}-count`">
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
</template>

<style>
.till-count-input {
  width: 6rem;
}
</style>
