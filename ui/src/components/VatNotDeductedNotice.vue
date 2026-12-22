<script setup lang="ts">
/**
 * Issue 287: a draft puts VAT on account 133 in a company that can't deduct
 * it (agent-tools/vatNotDeducted.ts). Display only: Approve stays.
 *
 * Who can't deduct and what the draft does, then the one way out that works
 * for this draft, then what comes first when its goods are in stock already.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import { t } from '../lib/session';
import type { VatNotDeducted } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  note: VatNotDeducted;
  currency: string | null;
  /** On the draft's own page nothing is there to reject. */
  context: 'approval' | 'batch' | 'draft';
  /** In a batch: which document it is about. */
  name?: string;
}>();
const said = computed(() =>
  [
    t(`vatNotDeducted.who.${props.note.who}`, {
      group: String(props.note.group ?? ''),
    }),
    t('vatNotDeducted.puts', {
      amount: amt(props.note.amount, props.currency),
    }),
    ...(props.note.incomeTax ? [t('vatNotDeducted.incomeTax')] : []),
  ].join(' ')
);
const toDo = computed(() => {
  // Another account than an expense: the entry's words fit it too.
  const way = props.note.way === 'posting' ? 'entry' : props.note.way;
  const where = props.context === 'draft' ? 'draft' : 'reject';
  return [
    t(`vatNotDeducted.${where}.${way}`),
    ...(way === 'change' || way === 'again'
      ? [t('vatNotDeducted.ownTax')]
      : []),
  ].join(' ');
});
</script>

<template>
  <Notice
    level="attention"
    :title="t('vatNotDeducted.title')"
    data-test="vat-not-deducted"
    :data-way="note.way"
  >
    <p
      v-if="name"
      class="id wrap-anywhere"
      data-test="vat-not-deducted-document"
    >
      {{ name }}
    </p>
    <p class="break-words" data-test="vat-not-deducted-said">{{ said }}</p>
    <p class="mt-2 break-words" data-test="vat-not-deducted-do">{{ toDo }}</p>
    <p
      v-if="note.goods"
      class="mt-2 break-words"
      data-test="vat-not-deducted-goods"
    >
      {{ t('vatNotDeducted.goods') }}
      <template v-if="note.receipts.length">
        {{ t('vatNotDeducted.receipts', { names: note.receipts.join(', ') }) }}
      </template>
    </p>
    <p
      v-if="note.template"
      class="mt-2 break-words"
      data-test="vat-not-deducted-template"
    >
      {{ t('vatNotDeducted.template', { name: note.template }) }}
    </p>
  </Notice>
</template>
