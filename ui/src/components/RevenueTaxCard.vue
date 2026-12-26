<script setup lang="ts">
/**
 * Task vn12 (issue 116): a micro-enterprise's VAT and corporate income tax
 * on its revenue, for the days one tax group was in force (a span of
 * `/api/view/micro-revenue-tax`). A preview: nothing is posted or filed.
 *
 * - The result first: the taxes that are on revenue in this group, and what
 *   they leave out. What only the owner can know (last year's revenue,
 *   whether costs can be determined) is right under it, never in a fold.
 * - One row per kind of business with its lines and rates; then the revenue
 *   with no kind yet, with its amount and no tax. A tax that isn't on
 *   revenue in the group has no column.
 * - The laws behind the rates are in a fold under the table.
 */
import { computed } from 'vue';
import { serverWords } from '../lib/assets';
import { session, t } from '../lib/session';
import { amt, dateRange } from '../lib/format';
import { wordsIn } from '../lib/household';
import { percentText } from '../lib/householdTax';
import { aheadRow, incomeAhead } from '../lib/revenueTax';
import type { KindTax, RevenueTaxSpan, ToSort } from '../lib/revenueTax';
import LinkedText from './LinkedText.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  span: RevenueTaxSpan;
  /** Another tax group was in force for part of the quarter. */
  several?: boolean;
}>();

const w = (x: { en: string; vi: string; pl: string }) =>
  wordsIn(x, session.lang);
const money = (v: string) => amt(v, 'VND');
const tax = computed(() => props.span.tax);
/** Issue 319: months of income in advance, whose tax the accountant decides. */
const ahead = computed(() => incomeAhead(tax.value?.toSort ?? []));
const taxes = computed(() =>
  (
    [
      ['vat', props.span.vatOnRevenue],
      ['cit', props.span.citOnRevenue],
    ] as const
  )
    .filter(([, on]) => on)
    .map(([key]) => key)
);
type Tax = typeof taxes.value[number];

const sortLabel = (r: ToSort) =>
  r.spread
    ? t('revenueTax.spread', { entry: r.spread.entry })
    : r.line === null
    ? t('revenueTax.noLine')
    : r.year === null
    ? t('revenueTax.saleGone', { line: r.line })
    : r.year !== Number(props.span.fromDate.slice(0, 4))
    ? t('revenueTax.saleYear', { line: r.line, year: String(r.year) })
    : r.line;
/** What a tax's total leaves out: revenue to sort, a kind with no figure. */
const without = (k: Tax) => [
  ...(tax.value?.toSort.length ? [t('revenueTax.toSortShort')] : []),
  ...(tax.value?.kinds ?? [])
    .filter((x) => x[k].amount === null && Number(x.revenue) !== 0)
    .map((x) => w(x.short)),
  ...(k === 'cit' && props.span.financialIncome
    ? [t('revenueTax.financialShort')]
    : []),
];
/** The total; in words while there is revenue and no kind gives a figure. */
const total = (k: Tax) =>
  tax.value!.totals[k === 'vat' ? 'vatComplete' : 'citComplete'] ||
  tax.value!.kinds.some((x) => x[k].amount !== null) ||
  (!tax.value!.kinds.length && !tax.value!.toSort.length)
    ? money(tax.value!.totals[k])
    : t('revenueTax.notInFigure');
const rate = (g: KindTax, k: Tax) =>
  t('revenueTax.rate', { percent: percentText(g[k].percent, session.lang) });
/** The taxes of a kind that have a figure, for the laws' fold. */
const figured = (g: KindTax) => taxes.value.filter((k) => !g[k].noFigure);
const name = (k: Tax) => t(k === 'vat' ? 'revenueTax.vat' : 'revenueTax.cit');
const notes = computed(() => [
  // Why a kind has no figure, first: its cell has only a few words.
  ...(tax.value?.kinds ?? []).flatMap((g) =>
    taxes.value.flatMap((k) =>
      g[k].noFigure
        ? [{ key: `noFigure-${g.kind}-${k}`, text: w(g[k].noFigure!) }]
        : []
    )
  ),
  ...(['interest', 'vatCut', 'citExempt', 'vatCondition'] as const).flatMap(
    (k) =>
      props.span.notes[k]
        ? [
            {
              key: k,
              text: w(props.span.notes[k]!).replace(
                '{amount}',
                money(props.span.financialIncome ?? '0')
              ),
            },
          ]
        : []
  ),
]);
const why = computed(() =>
  props.span.notes.noGroup
    ? w(props.span.notes.noGroup)
    : props.span.missing
    ? w(props.span.missing)
    : t('revenueTax.notMicro')
);
</script>

<template>
  <Card
    class="p-4 space-y-3 rt-card"
    data-test="revenue-tax-card"
    :data-group="span.group ?? ''"
  >
    <h2
      v-if="several || span.group !== null"
      class="text-lg font-semibold"
      data-test="revenue-tax-heading"
    >
      <template v-if="span.group !== null">{{
        t('revenueTax.group', { group: String(span.group) })
      }}</template>
      <template v-if="several && span.group !== null"> · </template>
      <WholeText v-if="several" :text="dateRange(span.fromDate, span.toDate)" />
    </h2>

    <p v-if="!tax" data-test="revenue-tax-none"><WholeText :text="why" /></p>
    <template v-else>
      <dl class="rt-results" data-test="revenue-tax-results">
        <div v-for="k in taxes" :key="k" :data-tax="k">
          <dt class="text-sm text-text-muted">{{ name(k) }}</dt>
          <dd class="text-xl font-semibold tabular-nums">
            {{ total(k) }}
          </dd>
          <dd
            v-if="without(k).length"
            class="text-sm text-text-muted"
            data-test="revenue-tax-without"
          >
            {{ t('revenueTax.without', { what: without(k).join(', ') }) }}
          </dd>
        </div>
      </dl>
      <Notice v-if="ahead" level="attention" data-test="revenue-tax-ahead"
        ><WholeText
          :text="t('revenueTax.spreadAsk', { amount: money(ahead.amount) })"
        /><template #action
          ><Button type="button" variant="outline" @click="ahead.show">{{
            t('revenueTax.spreadShow')
          }}</Button></template
        ></Notice
      >
      <Notice
        v-if="span.notes.citConditions"
        level="note"
        data-test="revenue-tax-conditions"
        ><WholeText :text="w(span.notes.citConditions)"
      /></Notice>

      <p
        v-if="!tax.kinds.length && !tax.toSort.length"
        data-test="revenue-tax-no-revenue"
      >
        {{ t('revenueTax.noRevenue') }}
      </p>
      <table
        v-else
        class="tbl tbl-cards tbl-cards-wide"
        role="table"
        data-test="revenue-tax-table"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('revenueTax.col.kind') }}</th>
            <th role="columnheader" class="num">
              {{ t('revenueTax.col.revenue') }}
            </th>
            <th v-for="k in taxes" :key="k" role="columnheader" class="num">
              {{ name(k) }}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="g in tax.kinds"
            :key="g.kind"
            role="row"
            data-test="revenue-tax-row"
            :data-kind="g.kind"
          >
            <td role="cell" class="rt-kind">
              <span class="block"><WholeText :text="w(g.words)" /></span>
              <span class="block text-xs text-text-muted">{{
                g.businessLines.join('; ')
              }}</span>
            </td>
            <td
              role="cell"
              class="num whitespace-nowrap"
              :data-label="t('revenueTax.col.revenue')"
            >
              {{ money(g.revenue) }}
            </td>
            <td
              v-for="k in taxes"
              :key="k"
              role="cell"
              class="num"
              :data-label="name(k)"
              :data-tax="k"
            >
              <template v-if="g[k].amount !== null">
                <span class="whitespace-nowrap">{{ money(g[k].amount!) }}</span>
                <span class="block text-xs text-text-muted">{{
                  rate(g, k)
                }}</span>
              </template>
              <span v-else class="text-text-muted">{{
                t('revenueTax.noFigure')
              }}</span>
            </td>
          </tr>
          <tr
            v-for="(r, i) in tax.toSort"
            :key="`sort-${i}`"
            role="row"
            v-bind="aheadRow(r)"
            data-test="revenue-tax-to-sort"
          >
            <td role="cell" class="rt-kind">
              <span class="block"
                ><LinkedText
                  v-if="r.spread"
                  :text="sortLabel(r)"
                  :documents="r.spread.documents"
                /><template v-else>{{ sortLabel(r) }}</template></span
              >
              <template v-if="r.spread">
                <span
                  v-for="(w, n) in r.spread.words"
                  :key="n"
                  :lang="serverWords(w, session.lang).lang"
                  class="block text-xs"
                  data-test="revenue-tax-spread"
                  ><LinkedText
                    :text="serverWords(w, session.lang).text"
                    :documents="r.spread.documents"
                /></span>
              </template>
              <span v-else class="block text-xs text-text-muted">{{
                t(
                  r.line === null
                    ? 'revenueTax.needsLine'
                    : r.year === null
                    ? 'revenueTax.needsSale'
                    : 'revenueTax.needsKind'
                )
              }}</span>
            </td>
            <td
              role="cell"
              class="num whitespace-nowrap"
              :data-label="t('revenueTax.col.revenue')"
            >
              {{ money(r.revenue) }}
            </td>
            <td
              v-for="k in taxes"
              :key="k"
              role="cell"
              class="num text-text-muted"
              :data-label="name(k)"
            >
              {{ t('revenueTax.notInFigure') }}
            </td>
          </tr>
        </tbody>
        <tfoot role="rowgroup">
          <tr role="row" class="font-semibold" data-test="revenue-tax-total">
            <td role="cell">{{ t('revenueTax.total') }}</td>
            <td
              role="cell"
              class="num whitespace-nowrap"
              :data-label="t('revenueTax.col.revenue')"
            >
              {{ money(tax.totals.revenue) }}
            </td>
            <td
              v-for="k in taxes"
              :key="k"
              role="cell"
              class="num whitespace-nowrap"
              :data-label="name(k)"
            >
              {{ total(k) }}
            </td>
          </tr>
        </tfoot>
      </table>

      <ul
        v-if="notes.length"
        class="text-sm space-y-1 list-disc pl-5"
        data-test="revenue-tax-notes"
      >
        <li v-for="n in notes" :key="n.key" :data-note="n.key">
          <WholeText :text="n.text" />
        </li>
      </ul>
      <details
        v-if="tax.kinds.length"
        class="text-sm"
        data-test="revenue-tax-law"
      >
        <summary class="cursor-pointer">{{ t('revenueTax.law') }}</summary>
        <ul class="mt-2 space-y-1">
          <li
            v-for="g in tax.kinds.filter((x) => figured(x).length)"
            :key="g.kind"
          >
            <WholeText :text="w(g.short)" />:
            <template v-for="(k, i) in figured(g)" :key="k"
              ><template v-if="i">; </template>{{ name(k) }} {{ rate(g, k) }},
              {{ w(g[k].article) }}</template
            >
          </li>
        </ul>
      </details>
    </template>
  </Card>
</template>

<style>
.rt-card {
  overflow-wrap: anywhere;
}
.rt-results {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 2.5rem;
}
</style>
