<script setup lang="ts">
/**
 * Issues 353 and 420: Month end: invoices whose payments moved something else
 * than their held tax (agent-tools/heldTaxWrong.ts). First those paid in full,
 * each with the entry that puts it right when no payment can, and right under
 * them what to do. Then, without those steps, the ones that the last payment
 * puts right, and the ones that Pacioli can't read. Each invoice is one point of
 * the list, its taxes under it, as the counts are of invoices. With more than one of the
 * three each has its heading, and a long list shows its first invoices. It
 * stops nothing.
 */
import { computed, ref } from 'vue';
import { amt } from '../lib/format';
import type { HeldTaxWrong, HeldTaxWrongList } from '../lib/periodClose';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ list: HeldTaxWrongList; currency: string }>();
const tax = computed(() =>
  t(props.list.isVat ? 'close.heldVat.vat' : 'close.heldVat.tax')
);
const nameOf = (x: HeldTaxWrong) => `${x.schemaName}:${x.name}`;
const money = (amount?: string) => amt(amount ?? '0', props.currency);
const wordsOf = (x: HeldTaxWrong) => ({
  invoice: x.name,
  tax: tax.value,
  held: x.held,
  account: x.account,
  moved: money(x.moved),
  right: money(x.right),
  amount: money(x.amount),
  debit: x.debit ?? '',
  credit: x.credit ?? '',
});
/** By kind: one tax in a sentence; more: the head, a line each, the end. */
const WORDS = {
  paid: { one: 'row', many: 'rows', ask: '' },
  open: { one: 'open', many: 'opens', ask: 'opensAsk' },
  unknown: { one: 'unknown', many: 'unknowns', ask: 'unknownsAsk' },
};
const say = (key: string, x: HeldTaxWrong) =>
  t(`close.heldVat.${key}`, wordsOf(x));
/** An invoice with its taxes: `parts` only when it has more than one. */
function pointOf(rows: HeldTaxWrong[]) {
  const [x] = rows;
  const { one, many, ask } = WORDS[x.kind];
  const note = x.kind === 'unknown' && x.hasNote ? 'Note' : '';
  const several = rows.length > 1;
  return {
    key: nameOf(x),
    documents: [x, ...rows.flatMap((row) => row.settledBy)],
    text: say(several ? many : `${one}${note}`, x),
    parts: several ? rows.map((row) => say(`${many}Part`, row)) : [],
    ask: several && ask ? say(`${ask}${note}`, x) : '',
  };
}
/** The invoices of a kind that are shown before the button. */
const FIRST = 3;
const open = ref<Partial<Record<HeldTaxWrong['kind'], boolean>>>({});
/** Each kind with its invoices. */
const groups = computed(() =>
  (['paid', 'open', 'unknown'] as const)
    .map((kind) => {
      const rows = props.list.invoices.filter((x) => x.kind === kind);
      const names = [...new Set(rows.map(nameOf))];
      const shown = new Set(open.value[kind] ? names : names.slice(0, FIRST));
      return {
        kind,
        count: names.length,
        points: names
          .filter((name) => shown.has(name))
          .map((name) => pointOf(rows.filter((x) => nameOf(x) === name))),
      };
    })
    .filter(({ count }) => count)
);
const totals = computed(() =>
  props.list.totals
    .filter(({ count }) => count > 1)
    .map(({ held, account, tooMuch, amount, count }) =>
      t(tooMuch ? 'close.heldVat.tooMuch' : 'close.heldVat.tooLittle', {
        held,
        account,
        amount: money(amount),
        count: String(count),
      })
    )
);
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.heldVat.title', { tax, count: String(list.count) })"
    data-test="held-vat-wrong"
  >
    <section
      v-for="(g, i) in groups"
      :key="g.kind"
      :class="i ? 'mt-5' : groups.length > 1 ? 'mt-3' : 'mt-1'"
      :data-test="`held-vat-${g.kind}`"
    >
      <h3 v-if="groups.length > 1" class="mb-1 font-semibold">
        {{ t(`close.heldVat.group.${g.kind}`) }}
      </h3>
      <template v-if="g.kind === 'paid'">
        <p v-for="x in totals" :key="x" class="mb-1" data-test="held-vat-total">
          {{ x }}
        </p>
      </template>
      <ul class="list-disc space-y-1 pl-5">
        <li v-for="x in g.points" :key="x.key">
          <LinkedText :text="x.text" :documents="x.documents" />
          <ul v-if="x.parts.length" class="mt-1 space-y-1 pl-5">
            <li v-for="part in x.parts" :key="part">
              <LinkedText :text="part" :documents="[]" />
            </li>
          </ul>
          <p v-if="x.ask" class="mt-1">{{ x.ask }}</p>
        </li>
      </ul>
      <Button
        v-if="g.count > FIRST"
        variant="outline"
        class="mt-2"
        :aria-expanded="!!open[g.kind]"
        :data-test="`held-vat-all-${g.kind}`"
        @click="open[g.kind] = !open[g.kind]"
        >{{
          open[g.kind]
            ? t('close.heldVat.fewer')
            : t('close.heldVat.showAll', { count: String(g.count) })
        }}</Button
      >
      <div
        v-if="g.kind === 'paid'"
        class="mt-3 space-y-2"
        data-test="held-vat-steps"
      >
        <p>{{ t('close.heldVat.filed') }}</p>
        <p>{{ t('close.heldVat.first') }}</p>
        <p>{{ t('close.heldVat.again') }}</p>
        <p>
          {{ t('close.heldVat.entry') }}
          <template v-if="list.isVat">{{ t('close.heldVat.link') }}</template>
        </p>
      </div>
    </section>
  </Notice>
</template>
