<script setup lang="ts">
/**
 * Issue 379: Month end, in every country: debit notes whose goods haven't gone
 * back to the supplier in the books (models/inventory/waitingNotes.ts). Often
 * nothing is wrong, so it asks what happened. It stops nothing.
 */
import { computed } from 'vue';
import { amt, day, when } from '../lib/format';
import type { WaitingNotes } from '../lib/periodClose';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';
import RepairSteps from './RepairSteps.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  list: WaitingNotes;
  currency: string;
  /** The period ends the year. */
  isYearEnd?: boolean;
}>();
type Row = WaitingNotes['documents'][number];
const goods = (x: Row) =>
  x.goods
    .map((g) =>
      t('close.waiting.goods', { units: String(g.units), item: g.item })
    )
    .join(', ');
const line = (x: Row) =>
  t(Number(x.amount) ? 'close.waiting.note' : 'close.waiting.noteNone', {
    note: x.name,
    party: x.party,
    goods: goods(x),
    amount: amt(x.amount, props.currency),
    account: props.list.account,
  });
type Other = Row['others'][number];
/** Of one that went back: what the sentences and the steps name. */
const namesOf = (x: Row, o: Other) => {
  const named = o.since?.documents.slice(0, 3) ?? [];
  const more = (o.since?.count ?? 0) - named.length;
  const of: Record<string, string> = {
    note: x.name,
    back: o.name,
    units: String(o.units),
    item: o.item,
    rate: amt(String(o.rate), props.currency),
    names: named.map((d) => d.name).join(', '),
    more: String(more),
    most: amt(o.since?.most ?? '0', props.currency),
  };
  return { of, isMany: more > 0 };
};
/** What went back: the question, and what to do if they are the goods. */
const other = (x: Row, o: Other): string[] => {
  const { of, isMany } = namesOf(x, o);
  if (o.isSame) return [t('close.waiting.samePrice', of)];
  const ask = t('close.waiting.otherPrice', of);
  const by = o.approved && {
    ...of,
    person: o.approved.person,
    when: when(o.approved.decidedAt),
  };
  const known = by ? [t('close.waiting.approved', by)] : [];
  if (!o.since) {
    const then = t('close.waiting.sameGoods', of);
    return known.length ? [ask, ...known, then] : [`${ask} ${then}`];
  }
  return [
    ask,
    ...known,
    t(`close.waiting.${isMany ? 'sinceMany' : 'since'}`, {
      ...of,
      difference: o.since.most
        ? t('close.waiting.differenceMost', of)
        : t('close.waiting.differenceUnknown'),
    }),
  ];
};
/** For those with documents since: they are cancelled before that return. */
const steps = (x: Row, o: Other): string[] => {
  const { of, isMany } = namesOf(x, o);
  return [
    isMany ? 'cancelMany' : 'cancel',
    'cancelBack',
    'enterBack',
    'enterOthers',
  ].map((k) => t(`close.waiting.step.${k}`, of));
};
const toRepair = (x: Row) =>
  x.later.length ? [] : x.others.filter((o) => o.since && !o.isSame);
const never = (g: Row['goods'][number]) =>
  g.never
    ? [t('close.waiting.never', { units: String(g.never), item: g.item })]
    : [];
/** What may have happened, to all of them. */
const asks = computed(() => {
  const its = props.list.documents.filter((x) => x.goods.some((g) => g.never));
  return [
    ...(its.length ? ['neverCame', 'someCame'] : []),
    ...['toGo', 'gone', 'stay'],
  ];
});
const more = (x: Row) => [
  ...x.goods.flatMap(never),
  ...x.later.map((b) =>
    t('close.waiting.laterBack', { back: b.name, date: day(b.date) })
  ),
  ...(x.later.length
    ? []
    : [
        ...x.others.flatMap((o) => other(x, o)),
        ...x.goods.flatMap((g) =>
          g.left === undefined
            ? []
            : [t('close.waiting.left', { item: g.item, left: String(g.left) })]
        ),
      ]),
];
const links = (x: Row) => [
  { schemaName: 'PurchaseInvoice', name: x.name },
  ...[...x.later, ...x.others].map((b) => ({
    schemaName: 'PurchaseReceipt',
    name: b.name,
  })),
  ...x.others.flatMap((o) => o.since?.documents ?? []),
];
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.waiting.title', { count: String(list.count) })"
    data-test="waiting-notes"
  >
    <ul class="mt-2 list-disc space-y-1 pl-5">
      <li v-for="x in list.documents" :key="`${x.name} ${x.receipt}`">
        <LinkedText :text="line(x)" :documents="links(x)" />
        <p v-for="text in more(x)" :key="text" class="mt-1">
          <LinkedText :text="text" :documents="links(x)" />
        </p>
        <RepairSteps
          v-for="o in toRepair(x)"
          :key="`${o.name} ${o.item} ${o.rate}`"
          :steps="steps(x, o)"
          :documents="links(x)"
        />
      </li>
    </ul>
    <ul class="mt-3 list-disc space-y-1 pl-5" data-test="waiting-notes-ask">
      <li v-for="key in asks" :key="key">
        {{ t(`close.waiting.${key}`) }}
      </li>
    </ul>
    <p v-if="isYearEnd" class="mt-3" data-test="waiting-notes-year">
      {{ t('close.waiting.yearEnd') }}
    </p>
  </Notice>
</template>
