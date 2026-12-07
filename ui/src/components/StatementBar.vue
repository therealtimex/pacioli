<script setup lang="ts">
/**
 * #72 R1: one bar on every statement: the period (From and To, or As at),
 * Compare with, and Columns. Every change applies at once: dates through
 * PeriodPicker (or the As at field), the choices through `set`, which the
 * page turns into its query. Anything else the page offers (a centre
 * filter, CSV) comes after, in the slot.
 */
import { t } from '../lib/session';
import DateField from './ui/DateField.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';
import PeriodPicker from './PeriodPicker.vue';

withDefaults(
  defineProps<{
    idBase: string;
    /** A range (P&L, cash flow): From and To. */
    from?: string;
    to?: string;
    /** A balance sheet: As at, instead of a range. */
    date?: string;
    compare: string;
    compareOptions: readonly string[];
    /** Where the compare words are: `${compareWords}.${option}`. */
    compareWords: string;
    /** With compare = 'date': the comparison's own date. */
    compareDate?: string;
    /** Columns, when the statement has a choice (`statement.columns.*`). */
    columns?: string;
    columnOptions?: readonly string[];
  }>(),
  {
    from: undefined,
    to: undefined,
    date: undefined,
    compareDate: undefined,
    columns: undefined,
    columnOptions: () => [],
  }
);
const emit = defineEmits<{
  (
    e: 'set',
    key: 'date' | 'compare' | 'compareDate' | 'columns',
    v: string
  ): void;
}>();
</script>

<template>
  <div
    class="flex flex-wrap items-start gap-x-4 gap-y-3"
    data-test="statement-bar"
  >
    <PeriodPicker
      v-if="from !== undefined && to !== undefined"
      :from="from"
      :to="to"
      :id-base="`${idBase}-period`"
    />
    <div v-else-if="date !== undefined" class="space-y-1">
      <Label :for="`${idBase}-date`">{{ t('bs.date') }}</Label>
      <DateField
        :id="`${idBase}-date`"
        :model-value="date"
        size="sm"
        data-test="bar-date"
        @update:model-value="(v) => emit('set', 'date', v)"
      />
    </div>
    <div v-if="compareOptions.length" class="space-y-1">
      <Label :for="`${idBase}-compare`">{{ t('pl.compare') }}</Label>
      <Select
        :id="`${idBase}-compare`"
        :model-value="compare"
        data-test="bar-compare"
        @update:model-value="(v) => emit('set', 'compare', v)"
      >
        <option v-for="c in compareOptions" :key="c" :value="c">
          {{ t(`${compareWords}.${c}`) }}
        </option>
      </Select>
    </div>
    <div
      v-if="compare === 'date' && compareDate !== undefined"
      class="space-y-1"
    >
      <Label :for="`${idBase}-compare-date`">{{ t('bs.compareDate') }}</Label>
      <DateField
        :id="`${idBase}-compare-date`"
        :model-value="compareDate"
        size="sm"
        data-test="bar-compare-date"
        @update:model-value="(v) => emit('set', 'compareDate', v)"
      />
    </div>
    <div v-if="columns !== undefined && columnOptions.length" class="space-y-1">
      <Label :for="`${idBase}-columns`">{{ t('statement.columns') }}</Label>
      <Select
        :id="`${idBase}-columns`"
        :model-value="columns"
        data-test="bar-columns"
        @update:model-value="(v) => emit('set', 'columns', v)"
      >
        <option v-for="c in columnOptions" :key="c" :value="c">
          {{ t(`statement.columns.${c}`) }}
        </option>
      </Select>
    </div>
    <div class="flex flex-wrap items-end gap-3 self-end min-w-0 max-w-full">
      <slot />
    </div>
  </div>
</template>
