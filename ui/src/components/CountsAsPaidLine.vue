<script setup lang="ts">
/** Issue 420: one payment or entry of CountsAsPaidNotice, and the tax with it. */
import { computed } from 'vue';
import { amt, day } from '../lib/format';
import { session, t } from '../lib/session';
import type { CountsAsPaid } from '../lib/view';
import LinkedText from './LinkedText.vue';

const props = defineProps<{
  /** In a batch: the payment or the entry. */
  schemaName?: string;
  name?: string;
  countsAsPaid: CountsAsPaid;
}>();
const money = (amount: string) =>
  amt(amount, session.company?.currency ?? null);
const words = computed(() => {
  const { invoices, amount, more, account } = props.countsAsPaid;
  return t(
    `countsAsPaid.${invoices.length > 1 ? 'many' : 'one'}.${
      more ? 'more' : 'less'
    }`,
    { invoices: invoices.join(', '), amount: money(amount), account }
  );
});
/** The tax that an entry without money moves too: why, and each movement. */
const taxes = computed(() =>
  [true, false]
    .map((back) => ({
      why: t(back ? 'countsAsPaid.taxBack' : 'countsAsPaid.taxWaited', {
        date: day(props.countsAsPaid.date),
      }),
      moves: props.countsAsPaid.tax
        .filter((tax) => tax.back === back)
        .map(({ amount, from, to }) =>
          t('countsAsPaid.taxMove', { amount: money(amount), from, to })
        ),
    }))
    .filter(({ moves }) => moves.length)
);
</script>

<template>
  <LinkedText
    v-if="name"
    :text="`${name}: ${words}`"
    :documents="[{ schemaName: schemaName ?? '', name }]"
  />
  <span v-else class="break-words">{{ words }}</span>
  <template v-for="{ why, moves } in taxes" :key="why">
    <p class="mt-2">{{ why }}</p>
    <ul class="list-disc pl-5" data-test="counts-as-paid-moves">
      <li v-for="(move, k) in moves" :key="k" class="break-words">
        {{ move }}
      </li>
    </ul>
  </template>
  <p v-if="countsAsPaid.earlierMonth" class="mt-2">
    {{ t('countsAsPaid.earlierMonth') }}
  </p>
</template>
