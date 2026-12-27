<script setup lang="ts">
/**
 * Issues 208 and 404: stock that doesn't fit its value, or its accounts
 * (agent-tools/stockOffValue.ts). Month end names it, and it stops nothing.
 * The sentences are the server's, in three languages; more than three rows of
 * a kind are folded.
 */
import { computed, ref } from 'vue';
import type {
  StockOffRow,
  StockOffValue,
} from '../../../agent-tools/viewTypes';
import { amt, day, num } from '../lib/format';
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ stock: StockOffValue }>();
const SHOWN = 3;

const rowText = (r: StockOffRow) =>
  [
    `${r.item}, ${r.location}`,
    r.batch && t('close.stockBatch', { batch: r.batch }),
    r.quantity && t('close.stockUnits', { count: num(r.quantity) }),
    t('close.stockValue', { amount: amt(r.value, props.stock.currency) }),
    r.elsewhere &&
      t('close.stockElsewhere', { places: r.elsewhere.join(', ') }),
  ]
    .filter(Boolean)
    .join('; ');

const groups = computed(() => {
  const goods = (
    [
      ['noGoods', 'close.stockNoGoods'],
      ['noGoodsBelow', 'close.stockNoGoodsBelow'],
      ['belowNothing', 'close.stockBelowNothing'],
      ['fewerThanNone', 'close.stockFewerThanNone'],
    ] as const
  ).flatMap(([key, heading]) => {
    const its = props.stock[key];
    if (!its) return [];
    const lines = its.rows.map((r) => ({ text: rowText(r), documents: [] }));
    return [{ key, heading, words: its.words, count: its.count, lines }];
  });
  const apart = props.stock.notInAccounts;
  if (!apart) return goods;
  const lines = (apart.oneWayMovements ?? []).map((m) => ({
    text: `${m.name} (${day(m.date)}): ${num(m.quantity)} × ${m.item}, ${
      m.fromLocation
    } → ${m.toLocation}`,
    documents: [{ schemaName: 'StockMovement', name: m.name }],
  }));
  return [
    ...goods,
    {
      key: 'notInAccounts' as const,
      heading: 'close.stockNotInAccounts' as const,
      words: apart.words,
      count: apart.count ?? 0,
      lines,
    },
  ];
});
/** The first three share what to ask: under the last of them. */
const asksAfter = computed(
  () =>
    groups.value
      .filter((g) => !['fewerThanNone', 'notInAccounts'].includes(g.key))
      .slice(-1)[0]?.key
);
const open = ref<Record<string, boolean>>({});
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.stockTitle')"
    data-test="check-stock-off"
  >
    <div class="space-y-3">
      <div v-for="g in groups" :key="g.key" :data-test="`stock-${g.key}`">
        <h3 class="font-semibold">{{ t(g.heading) }}</h3>
        <p>{{ wordsIn(g.words, session.lang) }}</p>
        <button
          v-if="g.count > SHOWN"
          type="button"
          class="link mt-1 block"
          :aria-expanded="!!open[g.key]"
          :data-test="`stock-${g.key}-toggle`"
          @click="open[g.key] = !open[g.key]"
        >
          {{
            t(open[g.key] ? 'close.stockHide' : 'close.stockShow', {
              count: String(g.count),
            })
          }}
        </button>
        <ul
          v-if="g.lines.length && (g.count <= SHOWN || open[g.key])"
          class="mt-1 list-disc space-y-1 pl-5"
          :data-test="`stock-${g.key}-list`"
        >
          <li v-for="(l, i) in g.lines" :key="i" class="wrap-anywhere">
            <LinkedText :text="l.text" :documents="l.documents" />
          </li>
          <li v-if="g.count > g.lines.length">
            {{
              t('close.stockMore', { count: String(g.count - g.lines.length) })
            }}
          </li>
        </ul>
        <p
          v-if="g.key === asksAfter && stock.wayOut"
          class="mt-2"
          data-test="stock-way-out"
        >
          {{ wordsIn(stock.wayOut, session.lang) }}
        </p>
      </div>
    </div>
  </Notice>
</template>
