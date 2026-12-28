<script setup lang="ts">
/**
 * Issue 420: a payment that moves tax back, or whose invoice was settled by an
 * old payment for several invoices, so that Pacioli can't tell how much tax
 * still waits (agent-tools/heldTaxNotes.ts). Above the decision on an approval
 * or a batch, and on the draft's own page. It never refuses.
 */
import { computed } from 'vue';
import { amt, day } from '../lib/format';
import { session, t } from '../lib/session';
import type { HeldTaxNotes } from '../lib/view';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** `name` and `schemaName` in a batch: the payment or the entry. */
  documents: {
    schemaName?: string;
    name?: string;
    heldTaxNotes: HeldTaxNotes;
  }[];
}>();
const groups = computed(() => {
  const currency = session.company?.currency ?? null;
  return [
    {
      kind: 'back',
      lines: props.documents
        .filter(({ heldTaxNotes }) => heldTaxNotes.back.length)
        .map(({ schemaName, name, heldTaxNotes: x }) => {
          const text = t('heldTaxNotes.back.line', {
            invoices: x.invoices.map((one) => one.name).join(', '),
            date: day(x.date),
            moves: x.back
              .map(({ amount, from, to }) =>
                t('countsAsPaid.taxMove', {
                  amount: amt(amount, currency),
                  from,
                  to,
                })
              )
              .join('; '),
          });
          return {
            text: name ? `${name}: ${text}` : text,
            documents: [
              ...(name ? [{ schemaName: schemaName ?? '', name }] : []),
              ...x.invoices,
            ],
          };
        }),
    },
    {
      kind: 'unknown',
      lines: props.documents.flatMap(({ heldTaxNotes: x }) =>
        x.unknown.map(({ schemaName, name, payments }) => ({
          text: t('heldTaxNotes.unknown.line', {
            invoice: name,
            payments: payments.join(', '),
          }),
          documents: [
            { schemaName, name },
            ...payments.map((p) => ({ schemaName: 'Payment', name: p })),
          ],
        }))
      ),
    },
  ].filter(({ lines }) => lines.length);
});
</script>

<template>
  <Notice
    v-for="{ kind, lines } in groups"
    :key="kind"
    level="attention"
    :title="t(`heldTaxNotes.${kind}.title`)"
    :data-test="`held-tax-notes-${kind}`"
  >
    <p v-if="lines.length === 1" class="break-words">
      <LinkedText v-bind="lines[0]" />
    </p>
    <FirstFive v-else :items="lines">
      <template #default="{ item }"><LinkedText v-bind="item" /></template>
    </FirstFive>
    <p class="mt-2">{{ t(`heldTaxNotes.${kind}.next`) }}</p>
    <template v-if="kind === 'back'">
      <ul class="list-disc pl-5">
        <li v-for="one in ['filed', 'without', 'notFiled']" :key="one">
          {{ t(`heldTaxNotes.back.${one}`) }}
        </li>
      </ul>
      <p class="mt-2">{{ t('heldTaxNotes.back.corrected') }}</p>
    </template>
  </Notice>
</template>
