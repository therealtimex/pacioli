<script setup lang="ts">
/**
 * Issues 208 and 404: stock that doesn't fit its value, or its accounts
 * (agent-tools/stockOffValue.ts). Month end names it, and it stops nothing.
 * What was found and whom to ask stay in sight; how it is put right is behind
 * one button (a phone's screen is short). The sentences are the server's, in
 * three languages; more than three rows of a kind are folded.
 */
import { computed, nextTick, ref } from 'vue';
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
    r.leftSince &&
      t('close.stockLeftSince', {
        count: num(r.leftSince.units),
        day: day(r.leftSince.asOf),
        left: num(r.leftSince.quantity),
        amount: amt(r.leftSince.value, props.stock.currency),
      }),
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
/** The last kind with goods that left since: what to do stands under it. */
const lastLeft = computed(() =>
  (['belowNothing', 'noGoodsBelow', 'noGoods'] as const).find(
    (k) => props.stock[k]?.leftSinceCount
  )
);
const steps = computed(() =>
  (
    [
      ['close.stockStepsValue', props.stock.wayOut],
      ['close.stockStepsAccount', props.stock.notInAccounts?.steps],
    ] as const
  ).flatMap(([heading, words]) => (words ? [{ heading, words }] : []))
);
const isDetailed = ref(false);
const details = ref<HTMLElement | null>(null);
async function toggleDetails() {
  isDetailed.value = !isDetailed.value;
  await nextTick();
  if (isDetailed.value) details.value?.focus();
}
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
          v-if="stock.leftSinceWords && g.key === lastLeft"
          class="mt-1"
          data-test="stock-left-since"
        >
          {{ wordsIn(stock.leftSinceWords, session.lang) }}
        </p>
      </div>
      <p class="font-semibold" data-test="stock-ask">
        {{ wordsIn(stock.ask, session.lang) }}
      </p>
      <button
        v-if="steps.length"
        type="button"
        class="link block"
        :aria-expanded="isDetailed"
        data-test="stock-details-toggle"
        @click="toggleDetails"
      >
        {{ t(isDetailed ? 'close.stockHideDetails' : 'close.stockDetails') }}
      </button>
      <div
        v-if="isDetailed"
        ref="details"
        tabindex="-1"
        class="space-y-3"
        data-test="stock-details"
      >
        <div v-for="s in steps" :key="s.heading">
          <h3 class="font-semibold">{{ t(s.heading) }}</h3>
          <p>{{ wordsIn(s.words, session.lang) }}</p>
        </div>
      </div>
    </div>
  </Notice>
</template>
