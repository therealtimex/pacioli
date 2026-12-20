<script setup lang="ts">
/**
 * issue 139 (task hh5): card 2 of the Landlord page, 01/BK-BĐS (Circular
 * 18/2026) for the period, built split (Product/UX hh5 ask 1 S2-1: as eleven
 * columns VAT and PIT were off the card at 1280):
 *
 * - one lead cell per lease with [04]–[08] stacked, in the form's order:
 *   the address as the row's heading; ward · province, muted; the term ·
 *   the labelled contract value, muted (S4-1);
 * - then five figure columns [09]–[13], headed with their codes, headings
 *   that wrap (th-wrap);
 * - the totals row ([14] in the lead cell, [15]–[19] under the figures),
 *   then [20]–[22] as rows, cell-none where a column doesn't apply;
 * - cards below 768 px (tbl-cards-md): a card per lease, its lead cell as
 *   the heading, each figure with its label; then the totals.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import type { LandlordTax } from '../lib/landlord';
import Card from './ui/Card.vue';

const props = defineProps<{
  tax: LandlordTax;
  periodName: string;
  /**
   * Task ga9 (Product/UX ga9 answer 1 §5): the page's reread after a saved
   * choice failed, so these figures (they follow that choice) are held
   * back: the heading stays, with one line saying why, until it reads.
   */
  withheld?: boolean;
}>();
const money = (v: string) => amt(v, 'VND');
const FIG = ['09', '10', '11', '12', '13'] as const;
const head = (code: string) => `[${code}] ${t(`landlord.bk.${code}`)}`;
const totals = computed(() => props.tax.appendix.totals);
/** [15]–[19] under [09]–[13]. */
const TOTAL_UNDER: Record<
  typeof FIG[number],
  '15' | '16' | '17' | '18' | '19'
> = { '09': '15', '10': '16', '11': '17', '12': '18', '13': '19' };
/** [20] exempt PIT, [21] VAT payable, [22] PIT payable, under their column. */
const TAIL = [
  { code: '20', under: '13' },
  { code: '21', under: '12' },
  { code: '22', under: '13' },
] as const;
</script>

<template>
  <Card class="p-4 space-y-3 ll-bk" data-test="landlord-appendix">
    <h2 class="text-lg font-semibold">
      {{ t('landlord.bkTitle', { period: periodName }) }}
    </h2>
    <p
      v-if="withheld"
      class="text-sm text-text-muted"
      data-test="landlord-withheld"
    >
      {{ t('landlord.withheld') }}
    </p>
    <template v-else>
      <p
        v-if="!tax.appendix.rows.length"
        class="text-sm text-text-muted"
        data-test="landlord-appendix-none"
      >
        {{ t('landlord.bkNone') }}
      </p>
      <table
        v-else
        class="tbl tbl-cards tbl-cards-md"
        role="table"
        data-test="landlord-appendix-table"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" class="th-wrap">
              {{ t('landlord.bk.lease') }}
            </th>
            <th
              v-for="c in FIG"
              :key="c"
              role="columnheader"
              class="num th-wrap"
              :data-code="c"
            >
              {{ head(c) }}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="r in tax.appendix.rows"
            :key="r.lease"
            role="row"
            data-test="landlord-appendix-row"
            :data-lease="r.lease"
          >
            <td role="cell" class="ll-bk-lead">
              <span
                class="block font-medium"
                data-test="landlord-appendix-address"
                >[{{ String(r.no).padStart(2, '0') }}] {{ r['04'] }}</span
              >
              <span class="block text-sm text-text-muted">{{
                r['05'] ? `${r['05']} · ${r['06']}` : r['06']
              }}</span>
              <span
                class="block text-sm text-text-muted"
                data-test="landlord-appendix-term"
                ><span class="whitespace-nowrap">{{ day(r['08'].from) }}</span>
                –
                <span class="whitespace-nowrap">{{ day(r['08'].to) }}</span> ·
                {{
                  t('landlord.bk.contractValue', { amount: money(r['07']) })
                }}</span
              >
            </td>
            <td
              v-for="c in FIG"
              :key="c"
              role="cell"
              class="num ll-fig"
              :data-label="head(c)"
              :data-code="c"
            >
              {{ money(r[c]) }}
            </td>
          </tr>
        </tbody>
        <tfoot role="rowgroup">
          <tr
            role="row"
            class="font-semibold"
            data-test="landlord-appendix-total"
          >
            <td role="cell" class="ll-bk-lead">
              <span class="block">{{ t('landlord.bk.total') }}</span>
              <span class="block text-sm font-normal text-text-muted"
                >[14]
                {{
                  t('landlord.bk.contractValue', {
                    amount: money(totals['14']),
                  })
                }}</span
              >
            </td>
            <td
              v-for="c in FIG"
              :key="c"
              role="cell"
              class="num ll-fig"
              :data-label="`[${TOTAL_UNDER[c]}] ${t(`landlord.bk.${c}`)}`"
            >
              {{ money(totals[TOTAL_UNDER[c]]) }}
            </td>
          </tr>
          <tr
            v-for="x in TAIL"
            :key="x.code"
            role="row"
            data-test="landlord-appendix-tail"
            :data-code="x.code"
          >
            <td role="cell" class="ll-bk-lead">
              [{{ x.code }}] {{ t(`landlord.bk.${x.code}`) }}
            </td>
            <td
              v-for="c in FIG"
              :key="c"
              role="cell"
              :class="c === x.under ? 'num ll-fig' : 'cell-none'"
            >
              {{ c === x.under ? money(totals[x.code]) : '' }}
            </td>
          </tr>
        </tfoot>
      </table>
    </template>
  </Card>
</template>

<style>
/* Product/UX hh5 ask 2 S2-1: only the lead cell (the agent's text) may
   break a long word; the headings, figures and dates stay whole. A 9rem
   floor keeps the appendix on the card from 768 px. */
.ll-bk-lead {
  min-width: 9rem;
  overflow-wrap: anywhere;
}
</style>
