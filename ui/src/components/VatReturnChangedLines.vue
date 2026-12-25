<script setup lang="ts">
/**
 * Issues 289, 291 and 298: the return's lines that differ, before and now.
 * Product/UX, issue 289: a long list opens on the key lines.
 */
import { computed, ref } from 'vue';
import { t } from '../lib/session';
import { amt } from '../lib/format';
import { changedLinesFirst, type VatReturnChanges } from '../lib/vatReturn';
import Button from './ui/Button.vue';

const props = defineProps<{
  lines: VatReturnChanges['lines'];
  currency: string;
  /** The first column's words, where "before" is a day. */
  before?: string;
}>();
const first = computed(() => changedLinesFirst(props.lines));
const long = computed(() => first.value.length < props.lines.length);
const all = ref(false);
const shown = computed(() => (all.value ? props.lines : first.value));
const money = (v: string) => amt(v, props.currency);
</script>

<template>
  <table class="tbl tbl-statement" data-test="vat-return-changes-lines">
    <thead>
      <tr>
        <th scope="col">{{ t('vatReturn.col.indicator') }}</th>
        <th scope="col" class="num">
          {{ before ?? t('vatReturn.changes.before') }}
        </th>
        <th scope="col" class="num">{{ t('vatReturn.changes.now') }}</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="l in shown" :key="l.id" :data-line="l.id">
        <th scope="row" class="vat-return-id">[{{ l.id }}]</th>
        <td class="num">{{ money(l.before) }}</td>
        <td class="num">{{ money(l.now) }}</td>
      </tr>
    </tbody>
  </table>
  <p
    v-if="long"
    class="flex flex-wrap items-center gap-2"
    data-test="vat-return-changes-count"
  >
    <span v-if="!all">{{
      t('vatReturn.changes.some', {
        shown: String(first.length),
        count: String(lines.length),
      })
    }}</span>
    <Button
      variant="outline"
      size="sm"
      :aria-expanded="all"
      data-test="vat-return-changes-all"
      @click="all = !all"
      >{{
        all
          ? t('vatReturn.changes.showFewer')
          : t('vatReturn.changes.showAll', { count: String(lines.length) })
      }}</Button
    >
  </p>
</template>
