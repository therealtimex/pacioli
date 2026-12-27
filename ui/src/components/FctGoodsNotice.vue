<script setup lang="ts">
/**
 * Issue 382: a drafted payment to a foreign contractor that withholds another
 * tax than one drafted now would, whose tax would be lower if their goods and
 * services are priced separately, or whose bill has no line ticked as imported
 * goods though they are (agent-tools/fct/fctDraftNote.ts).
 * Display only: the person can still approve. In a batch, a rejection sends all
 * of it back; only the owner can answer.
 */
import { amt } from '../lib/format';
import { isOwnerSignIn, t } from '../lib/session';
import type { FctGoodsNoteView } from '../../../agent-tools/viewTypes';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

type Note = FctGoodsNoteView & { name?: string };
/** One on an approval; a batch's, each with its journal entry. */
const props = defineProps<{ notes: Note[]; currency: string | null }>();
const text = (n: Note) => {
  const of = { party: n.party, bill: n.bill };
  const batch = !!n.name;
  const words =
    n.kind === 'changed'
      ? [
          t('fctGoods.draft.changed', {
            ...of,
            drafted: amt(n.drafted, props.currency),
            now: amt(n.now, props.currency),
          }),
          t(batch ? 'fctGoods.draft.rejectBatch' : 'fctGoods.draft.reject'),
        ]
      : n.kind === 'unticked'
      ? [
          t('fctGoods.draft.unticked', of),
          t(isOwnerSignIn() ? 'fctGoods.draft.tick' : 'fctGoods.draft.askTick'),
          t(batch ? 'fctGoods.draft.tickedBatch' : 'fctGoods.draft.ticked'),
        ]
      : [
          t('fctGoods.draft.ask', { ...of, less: amt(n.less, props.currency) }),
          t(
            isOwnerSignIn()
              ? 'fctGoods.draft.answer'
              : 'fctGoods.draft.askOwner'
          ),
          t(batch ? 'fctGoods.draft.yesBatch' : 'fctGoods.draft.yes'),
        ];
  return [...(n.name ? [`${n.name}.`] : []), ...words].join(' ');
};
const documents = (n: Note) => [
  { schemaName: 'PurchaseInvoice', name: n.bill },
  ...(n.name ? [{ schemaName: 'JournalEntry', name: n.name }] : []),
];
const asks = (n: Note) => n.kind !== 'changed';
</script>

<template>
  <Notice level="attention" data-test="fct-goods-draft">
    <template #title
      ><span tabindex="-1" data-test="fct-goods-heading">{{
        t('fctGoods.draft.title')
      }}</span></template
    >
    <div
      v-for="(n, i) in notes"
      :key="i"
      :class="['break-words', { 'mt-2': i > 0 }]"
      data-test="fct-goods-draft-row"
    >
      <p><LinkedText :text="text(n)" :documents="documents(n)" /></p>
      <p v-if="asks(n)">
        <router-link
          :to="{ path: '/contractor-tax', query: { party: n.party } }"
          class="link"
          data-test="fct-goods-draft-link"
          >{{
            t(
              isOwnerSignIn() && n.kind === 'ask'
                ? 'fctGoods.draft.answerLink'
                : 'fctGoods.draft.link',
              { party: n.party }
            )
          }}</router-link
        >
      </p>
    </div>
  </Notice>
</template>
