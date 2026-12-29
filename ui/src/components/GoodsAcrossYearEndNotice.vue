<script setup lang="ts">
/**
 * Issues 405 and 409: goods whose cost and revenue aren't both in the year
 * that ends (agent-tools/goodsAcrossYearEnd.ts): shipped and invoiced on two
 * sides of its last day, or one of the two only. Month end names them, and
 * they stop nothing. The sentences are the server's, in three languages; more
 * than three documents of a kind are folded.
 */
import { computed, ref } from 'vue';
import type {
  GoodsAcrossYearEnd,
  GoodsDocument,
} from '../../../agent-tools/viewTypes';
import { amt, day } from '../lib/format';
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import { restWords } from '../lib/shipmentRest';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ goods: GoodsAcrossYearEnd }>();
const SHOWN = 3;

function lineOf(d: GoodsDocument, own: string, other: string) {
  const money = (v: string) => amt(v, props.goods.currency);
  const at = (x: { name: string; date: string }) =>
    `${x.name} (${day(x.date)})`;
  const parts = [
    `${at(d)}, ${d.party}`,
    d.cost && t('close.goodsCost', { amount: money(d.cost) }),
    d.revenue && t('close.goodsRevenue', { amount: money(d.revenue) }),
    d.others &&
      t(own === 'Shipment' ? 'close.goodsInvoiced' : 'close.goodsShipped', {
        names: d.others.map(at).join(', '),
      }),
    d.cameBack && t('close.goodsBack', { date: day(d.cameBack) }),
    d.credited && t('close.goodsCredited', { date: day(d.credited) }),
    d.partly &&
      t('close.goodsPartly', {
        goods: restWords(d.partly),
        names: d.partly.invoices.join(', '),
      }),
    d.draft && t('close.goodsDraft', { name: d.draft }),
    d.maybeSame &&
      t('close.goodsMaybeSame', {
        names:
          d.maybeSame.join(', ') +
          ((d.maybeSameCount ?? 0) > d.maybeSame.length
            ? ` +${(d.maybeSameCount ?? 0) - d.maybeSame.length}`
            : ''),
      }),
  ];
  return {
    name: d.name,
    text: parts.filter(Boolean).join('; '),
    documents: [
      { schemaName: own, name: d.name },
      ...[
        ...(d.others ?? []).map((o) => o.name),
        ...(d.partly?.invoices ?? []),
        ...(d.draft ? [d.draft] : []),
        ...(d.maybeSame ?? []),
      ].map((name) => ({ schemaName: other, name })),
    ],
  };
}
const groups = computed(() =>
  (
    [
      ['invoicedLater', 'close.goodsInvoicedLater', 'Shipment', 'SalesInvoice'],
      ['notInvoiced', 'close.goodsNotInvoiced', 'Shipment', 'SalesInvoice'],
      ['shippedLater', 'close.goodsShippedLater', 'SalesInvoice', 'Shipment'],
      ['notShipped', 'close.goodsNotShipped', 'SalesInvoice', 'Shipment'],
    ] as const
  ).flatMap(([key, heading, own, other]) => {
    const its = props.goods[key];
    if (!its) return [];
    return [
      {
        key,
        heading,
        words: its.words,
        count: its.count,
        isFolded: its.count > SHOWN,
        more: its.count - its.documents.length,
        lines: its.documents.map((d) => lineOf(d, own, other)),
      },
    ];
  })
);
/** Less than 1% of an item: one line for all such documents. */
const small = computed(() =>
  [props.goods.smallNotInvoiced, props.goods.smallNotShipped].flatMap((s) =>
    s ? [wordsIn(s.words, session.lang)] : []
  )
);
const open = ref<Record<string, boolean>>({});
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.goodsTitle')"
    data-test="check-goods-across"
  >
    <div class="space-y-3">
      <div v-for="g in groups" :key="g.key" :data-test="`goods-${g.key}`">
        <h3 class="font-semibold">{{ t(g.heading) }}</h3>
        <p
          v-for="(p, i) in wordsIn(g.words, session.lang).split('\n')"
          :key="i"
          class="mt-1"
          :data-test="`goods-${g.key}-words`"
        >
          {{ p }}
        </p>
        <button
          v-if="g.isFolded"
          type="button"
          class="link mt-1 block"
          :aria-expanded="!!open[g.key]"
          :data-test="`goods-${g.key}-toggle`"
          @click="open[g.key] = !open[g.key]"
        >
          {{
            t(open[g.key] ? 'vatReturn.acrossHide' : 'vatReturn.acrossShow', {
              count: String(g.count),
            })
          }}
        </button>
        <ul
          v-if="!g.isFolded || open[g.key]"
          class="mt-1 list-disc space-y-1 pl-5"
          :data-test="`goods-${g.key}-list`"
        >
          <li v-for="l in g.lines" :key="l.name" class="wrap-anywhere">
            <LinkedText :text="l.text" :documents="l.documents" />
          </li>
          <li v-if="g.more > 0">
            {{ t('vatReturn.acrossMore', { count: String(g.more) }) }}
          </li>
        </ul>
      </div>
      <p v-for="s in small" :key="s" data-test="goods-small">{{ s }}</p>
    </div>
  </Notice>
</template>
