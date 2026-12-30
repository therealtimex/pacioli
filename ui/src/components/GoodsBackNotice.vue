<script setup lang="ts">
/**
 * Issue 364: goods that go back before they are billed. On a goods return: its
 * receipt or shipment, what goes now, and what isn't returned after it, by
 * line. On a bill or invoice: what went back before, and whether it has those
 * goods all the same; the server words that (agent-tools/goodsBackNote.ts).
 * Issue 379: when a debit note is for goods at another price, it asks whether
 * they are the same goods, on the one of the two that comes second.
 * Issue 380: what stays off after a goods return entered late, and on the
 * cancel of one whether it is right.
 * Display only: the person can still approve.
 */
import { computed } from 'vue';
import { day, num } from '../lib/format';
import { session, t } from '../lib/session';
import type { GoodsBack } from '../lib/view';
import LinkedText from './LinkedText.vue';
import RepairSteps from './RepairSteps.vue';
import Notice from './ui/Notice.vue';

/** One on an approval or a page; a batch's, each with its document. */
const props = defineProps<{ notes: GoodsBack[] }>();
const text = (n: GoodsBack) =>
  (n.name ? `${n.name}. ` : '') +
  (n.words ? n.words[session.lang] ?? n.words.en : from(n));
const from = (n: GoodsBack) =>
  t(
    n.source.schemaName === 'Shipment'
      ? 'goodsBack.fromShipment'
      : 'goodsBack.fromReceipt',
    { name: n.source.name }
  );
const documents = (n: GoodsBack) => [
  n.source,
  ...(n.name ? [{ schemaName: n.schemaName ?? '', name: n.name }] : []),
  ...n.returns.map((r) => ({
    schemaName: n.source.schemaName,
    name: r.name,
  })),
  ...(n.bill ? [{ schemaName: 'PurchaseInvoice', name: n.bill }] : []),
  ...(n.since ?? []),
  ...(n.waiting?.notes ?? []).map((name) => ({
    schemaName: 'PurchaseInvoice',
    name,
  })),
];
const isAttention = computed(() =>
  props.notes.some(
    (n) => n.above || n.waiting || n.stays || n.unsure || n.kind === 'note'
  )
);
/** None of what it is about has gone back in the books yet. */
const isToCome = (n: GoodsBack) =>
  n.kind === 'return' ||
  (n.kind === 'note' && n.drafts?.length === n.returns.length);
/** Lines of one item are told apart by what differs. */
const which = (n: GoodsBack, g: GoodsBack['goods'][number]) => {
  const same = n.goods.filter((x) => x.item === g.item);
  const differs = (k: 'rate' | 'location') =>
    new Set(same.map((x) => x[k])).size > 1;
  return [
    g.batch ?? '',
    differs('rate') ? num(Number(g.rate)) : '',
    differs('location') ? g.location ?? '' : '',
  ]
    .filter(Boolean)
    .join(' · ');
};
</script>

<template>
  <Notice
    v-if="notes.length"
    :level="isAttention ? 'attention' : 'note'"
    data-test="goods-back"
  >
    <template #title
      ><span tabindex="-1" data-test="goods-back-heading">{{
        t(notes.every(isToCome) ? 'goodsBack.title' : 'goodsBack.billTitle')
      }}</span></template
    >
    <div
      v-for="(n, i) in notes"
      :key="i"
      :class="{ 'mt-2': i > 0 }"
      data-test="goods-back-row"
    >
      <!-- Issue 452 (Product/UX): the fact, then each answer apart. -->
      <p
        v-for="(part, k) in n.billed ? text(n).split('\n') : [text(n)]"
        :key="`words-${k}`"
        class="whitespace-pre-line break-words"
        :class="{ 'mt-2': k > 0 }"
      >
        <LinkedText :text="part" :documents="documents(n)" />
      </p>
      <RepairSteps
        v-if="n.steps?.length"
        :steps="n.steps.map((s) => s[session.lang] ?? s.en)"
        :documents="documents(n)"
      />
      <ul v-if="n.kind === 'return'" class="mt-1 space-y-1">
        <li v-for="g in n.goods" :key="g.line" class="wrap-anywhere">
          {{
            t(n.isPosted ? 'goodsBack.linePosted' : 'goodsBack.line', {
              item: g.item + (which(n, g) ? ` (${which(n, g)})` : ''),
              goes: num(g.goes ?? 0),
              left: num(g.notReturned ?? 0),
              came: num(g.came ?? 0),
            })
          }}
        </li>
      </ul>
      <p
        v-if="n.kind === 'return' && n.wentBackOn"
        class="mt-1"
        data-test="goods-back-went-back-on"
      >
        {{ t('goodsBack.wentBackOn', { day: day(n.wentBackOn) }) }}
      </p>
      <p
        v-if="n.waiting"
        class="mt-1 whitespace-pre-line break-words"
        data-test="goods-back-waiting"
      >
        <LinkedText
          :text="n.waiting.words[session.lang] ?? n.waiting.words.en"
          :documents="documents(n)"
        />
      </p>
      <p
        v-for="(s, k) in n.stays ?? []"
        :key="`stays-${k}`"
        class="mt-1 break-words"
        data-test="goods-back-stays"
      >
        {{ s.words[session.lang] ?? s.words.en }}
      </p>
      <p v-if="n.unsure" class="mt-1 break-words" data-test="goods-back-unsure">
        <LinkedText
          :text="n.unsure[session.lang] ?? n.unsure.en"
          :documents="documents(n)"
        />
      </p>
    </div>
  </Notice>
</template>
