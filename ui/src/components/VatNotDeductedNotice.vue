<script setup lang="ts">
/**
 * Issue 287: a journal entry draft puts VAT on account 133 in a company that
 * can't deduct it (agent-tools/vatNotDeducted.ts). Display only: Approve
 * stays. A purchase invoice has VatInCostNotice.vue instead.
 *
 * Who can't deduct and what the draft does, then the way out. In a batch it
 * is one notice for all its entries (Product/UX, S2): the reason once with
 * their total, then the way out with its documents.
 */
import { computed, ref } from 'vue';
import { focusAfter } from '../lib/focusHeading';
import { amt } from '../lib/format';
import { sumUnits, unitsToString } from '../lib/money';
import { t } from '../lib/session';
import type { VatNotDeducted } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

/** Ten documents, then all; one or two left over are shown, not hidden. */
const SHOWN = 10;
const LEFT_OVER = 2;

type Named = VatNotDeducted & { schemaName?: string; name?: string };
const props = defineProps<{
  /** One on an approval or a draft; a batch's, each with its document. */
  notes: Named[];
  currency: string | null;
  /** On the draft's own page nothing is there to reject. */
  context: 'approval' | 'batch' | 'draft';
  /** The request's: only a waiting one can be rejected. */
  status?: string;
}>();

const waiting = computed(
  () => props.context !== 'draft' && props.status === 'pending'
);
const many = computed(() => props.notes.length > 1);
const amount = (notes: Named[]) =>
  amt(
    notes.length === 1
      ? notes[0].amount
      : unitsToString(sumUnits(notes.map((n) => n.amount))),
    props.currency
  );
/** By who can't deduct: one, unless the tax group changes between dates. */
const reasons = computed(() => {
  const by = new Map<string, Named[]>();
  for (const n of props.notes) {
    const k = `${n.who} ${n.group ?? ''} ${String(n.incomeTax)}`;
    by.set(k, [...(by.get(k) ?? []), n]);
  }
  return [...by.entries()].map(([key, notes]) => ({
    key,
    text: [
      t(`vatNotDeducted.who.${notes[0].who}`, {
        group: String(notes[0].group ?? ''),
      }),
      notes.length > 1
        ? t('vatNotDeducted.putsMany', {
            count: String(notes.length),
            amount: amount(notes),
          })
        : t('vatNotDeducted.puts', { amount: amount(notes) }),
      ...(notes[0].incomeTax ? [t('vatNotDeducted.incomeTax')] : []),
    ].join(' '),
  }));
});
/** An approved entry can't be changed or discarded: it posts first. */
const todo = computed(() =>
  t(
    props.status === 'approved'
      ? 'vatNotDeducted.approvedEntry'
      : waiting.value && !many.value
      ? 'vatNotDeducted.reject.entry'
      : 'vatNotDeducted.draft.entry'
  )
);
const template = (n: Named) =>
  n.template ? t('vatNotDeducted.template', { name: n.template }) : '';

const all = ref(false);
const shown = computed(() =>
  all.value || props.notes.length <= SHOWN + LEFT_OVER
    ? props.notes
    : props.notes.slice(0, SHOWN)
);
const rowId = (n: Named) =>
  `vat-not-deducted-${(n.name ?? '').replace(/[^\w-]/g, '_')}`;
/** To the first document that wasn't on screen. */
async function showAll() {
  all.value = true;
  const first = props.notes[SHOWN];
  if (first) await focusAfter(`#${rowId(first)}`);
}
</script>

<template>
  <Notice
    level="attention"
    :title="t('vatNotDeducted.title')"
    data-test="vat-not-deducted"
  >
    <p
      v-for="r in reasons"
      :key="r.key"
      class="break-words"
      data-test="vat-not-deducted-said"
    >
      {{ r.text }}
    </p>
    <p
      v-if="many && status !== 'approved'"
      class="mt-2 break-words"
      data-test="vat-not-deducted-each"
    >
      {{ t(waiting ? 'vatNotDeducted.each' : 'vatNotDeducted.eachListed') }}
    </p>
    <p class="mt-2 break-words" data-test="vat-not-deducted-do">{{ todo }}</p>
    <!-- Which documents: a batch's, by number. -->
    <ul
      v-if="context === 'batch'"
      class="mt-1 list-disc pl-5"
      data-test="vat-not-deducted-documents"
    >
      <li
        v-for="n in shown"
        :id="rowId(n)"
        :key="`${n.schemaName}/${n.name}`"
        tabindex="-1"
        class="break-words"
      >
        <LinkedText
          :text="
            many && template(n) ? `${n.name}. ${template(n)}` : n.name ?? ''
          "
          :documents="[{ schemaName: n.schemaName ?? '', name: n.name ?? '' }]"
        />
      </li>
    </ul>
    <p
      v-if="!many && notes[0]?.template"
      class="mt-2 break-words"
      data-test="vat-not-deducted-template"
    >
      {{ template(notes[0]) }}
    </p>
    <Button
      v-if="shown.length < notes.length"
      class="mt-2"
      variant="outline"
      size="sm"
      data-test="vat-not-deducted-all"
      @click="showAll"
      >{{ t('close.rates.showAll', { count: String(notes.length) }) }}</Button
    >
  </Notice>
</template>
