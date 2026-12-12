<script setup lang="ts">
/**
 * ui r186 (issue 104 P6, core r138; Product/UX words-r186): an
 * association's statement by fund: one column per fund as stored, then
 * Total; the rows already worded (lib/association fundActivityRows,
 * fundPositionRows). Headings, totals and results set apart; a table
 * from 640 px, labelled cards below, as the other statements.
 */
import { amt } from '../lib/format';
import { t } from '../lib/session';
import type { FundRow } from '../lib/association';
import Card from './ui/Card.vue';

const props = defineProps<{
  /** The statement's title, for its frame's name. */
  title: string;
  /** The funds, as stored, in the answer's order. */
  columns: string[];
  rows: FundRow[];
  /** The frame's id (one per page). */
  idBase: string;
}>();

const heads = () => [...props.columns, t('fundStmt.total')];
</script>

<template>
  <Card
    :id="`${idBase}-panel`"
    tabindex="0"
    as="div"
    class="overflow-x-auto"
    role="region"
    :aria-label="t('statement.frame', { title })"
    data-test="fund-statement"
  >
    <table
      class="tbl tbl-statement tbl-cards tbl-cards-wide tbl-sticky"
      role="table"
      data-test="fund-table"
    >
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" class="cell-account">
            {{ t('pl.account') }}
          </th>
          <th
            v-for="c in heads()"
            :key="c"
            role="columnheader"
            class="num"
            data-test="fund-column"
          >
            <span class="th-wrap">{{ c }}</span>
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        <tr
          v-for="(r, i) in rows"
          :key="i"
          role="row"
          :class="{
            'font-semibold': r.kind !== 'account',
            'bg-surface-subtle': r.kind === 'total' || r.kind === 'result',
            'font-bold': r.kind === 'result',
          }"
          :data-kind="r.kind"
          data-test="fund-row"
        >
          <th
            v-if="r.kind === 'heading'"
            role="rowheader"
            scope="row"
            :colspan="heads().length + 1"
            class="cell-account text-left"
          >
            {{ r.label }}
          </th>
          <template v-else>
            <td role="cell" class="cell-account" data-test="fund-label">
              <span :class="r.kind === 'account' ? 'inline-block pl-4' : ''">{{
                r.label
              }}</span>
            </td>
            <td
              v-for="(c, j) in heads()"
              :key="c"
              role="cell"
              class="num"
              :data-label="c"
              data-test="fund-figure"
            >
              {{ r.values[j] === undefined ? '' : amt(r.values[j]) }}
            </td>
          </template>
        </tr>
      </tbody>
    </table>
  </Card>
</template>
