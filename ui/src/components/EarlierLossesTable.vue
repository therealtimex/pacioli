<script setup lang="ts">
/**
 * Issue 277, part 1b: appendix 03-2/TNDN, part I, by its own columns: each
 * earlier loss, what was taken off before, what this return takes off ([C3a])
 * and what is left. Saved on the return, or a preview while the owner types.
 * Six columns: cards while the page's content is narrow, also at 1024 px beside
 * the sidebar.
 */
import { computed } from 'vue';
import type { EarlierLine } from '../lib/earlierReturns';
import { amt } from '../lib/format';
import { t } from '../lib/session';

const props = defineProps<{ lines: EarlierLine[]; taken: string }>();
const money = (v: string) => amt(v, 'VND');
const ended = computed(() =>
  props.lines.filter((l) => !/^0(\.0+)?$/.test(l.ends))
);
</script>

<template>
  <div class="space-y-2">
    <table
      v-if="lines.length"
      class="tbl tbl-statement tbl-cards-wide tbl-cards-content"
      role="table"
      :aria-label="t('earlierReturns.table')"
      data-test="earlier-losses-table"
    >
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">
            {{ t('earlierReturns.col.year') }}
          </th>
          <th
            v-for="c in ['loss', 'before', 'now', 'left', 'last']"
            :key="c"
            role="columnheader"
            scope="col"
            class="num"
          >
            {{ t(`earlierReturns.col.${c}`) }}
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        <tr v-for="l in lines" :key="l.year" role="row" :data-year="l.year">
          <th
            role="rowheader"
            scope="row"
            class="th-row block sm:table-cell text-left font-semibold"
          >
            {{ l.year }}
          </th>
          <td
            role="cell"
            class="num"
            :data-label="t('earlierReturns.col.loss')"
          >
            {{ money(l.loss) }}
          </td>
          <td
            role="cell"
            class="num"
            :data-label="t('earlierReturns.col.before')"
          >
            {{ money(l.before) }}
          </td>
          <td role="cell" class="num" :data-label="t('earlierReturns.col.now')">
            {{ money(l.now) }}
          </td>
          <td
            role="cell"
            class="num"
            :data-label="t('earlierReturns.col.left')"
          >
            {{ money(l.left) }}
          </td>
          <td
            role="cell"
            class="num"
            :data-label="t('earlierReturns.col.last')"
          >
            {{ l.lastYear }}
          </td>
        </tr>
      </tbody>
      <tfoot role="rowgroup">
        <tr role="row" class="font-semibold">
          <th
            role="rowheader"
            scope="row"
            colspan="3"
            class="th-row block sm:table-cell text-left"
          >
            {{ t('earlierReturns.total') }}
          </th>
          <td role="cell" class="num" data-test="earlier-losses-total">
            {{ money(taken) }}
          </td>
          <td role="cell" class="cell-none" colspan="2"></td>
        </tr>
      </tfoot>
    </table>
    <p
      v-for="l in ended"
      :key="l.year"
      class="text-sm"
      data-test="earlier-losses-ends"
    >
      {{
        t('earlierReturns.ends', {
          amount: money(l.ends),
          year: String(l.year),
        })
      }}
    </p>
  </div>
</template>

<style scoped>
/* A card's heading over its figures, as tbl-cards-wide has it. */
@container content (max-width: 831px) {
  .tbl-cards-content th.th-row {
    display: block;
    border-bottom-width: 0;
    padding-bottom: 0;
  }
}
</style>
