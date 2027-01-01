<script setup lang="ts">
/**
 * Issue 287: a purchase invoice draft whose VAT is part of the cost, in a
 * company that can't deduct it (agent-tools/vatInCost.ts). Display only:
 * Approve stays.
 *
 * Why, and how much. Then only what needs someone: VAT the company has to pay
 * to the tax office itself (issue 351; also on the posted bill, there a plain
 * note, as it stays for good: Product/UX); goods that would leave an
 * amount on goods received not yet invoiced (3389), each with the way that
 * clears it, and VAT on goods that left in an earlier financial year. A batch
 * has one notice: the total once, then the bills that need something.
 */
import { computed, ref } from 'vue';
import { focusAfter } from '../lib/focusHeading';
import { cameInWays } from '../lib/cameIn';
import { amt } from '../lib/format';
import { sumUnits, unitsToString } from '../lib/money';
import { t } from '../lib/session';
import type { VatInCost } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

/** Ten documents, then all; one or two left over are shown, not hidden. */
const SHOWN = 10;
const LEFT_OVER = 2;

type Named = VatInCost & { schemaName?: string; name?: string };
const props = defineProps<{
  /** One on an approval or a draft; a batch's, each with its document. */
  notes: Named[];
  currency: string | null;
  /** On the draft's own page nothing is there to reject. */
  context: 'approval' | 'batch' | 'draft' | 'posted';
  /** The request's: only a waiting one can be rejected. */
  status?: string;
}>();

const total = (notes: Named[]) =>
  amt(unitsToString(sumUnits(notes.map((n) => n.amount))), props.currency);
/** By who can't deduct: one, unless the tax group changes between dates. */
const reasons = computed(() => {
  const by = new Map<string, Named[]>();
  for (const n of props.notes) {
    const k = `${n.who} ${n.group ?? ''}`;
    by.set(k, [...(by.get(k) ?? []), n]);
  }
  return [...by.entries()].map(([key, notes]) => ({
    key,
    text: [
      t(`vatNotDeducted.who.${notes[0].who}`, {
        group: String(notes[0].group ?? ''),
      }),
      notes.length > 1
        ? t('vatInCost.isMany', {
            count: String(notes.length),
            amount: total(notes),
          })
        : notes[0].before
        ? t('vatInCost.isAfterNotes', {
            amount: total(notes),
            before: amt(notes[0].before, props.currency),
          })
        : t('vatInCost.is', { amount: total(notes) }),
    ].join(' '),
  }));
});

type Left = VatInCost['left'][number];
function leftText(l: Left): string {
  const words = {
    item: l.item,
    receipts: l.receipts.join(', '),
    units: String(l.units ?? 0),
    amount: l.amount ? amt(l.amount.replace(/^-/, ''), props.currency) : '',
    bills: (l.bills ?? []).join(', '),
    currency: l.byRate ?? '',
  };
  // Issue 434: the exchange rate alone can be why; the VAT stays all the same.
  if (l.kind === 'price' && l.byRate)
    return t(
      l.amount === null ? 'vatInCost.rateUnits' : 'vatInCost.rate',
      words
    );
  if (l.kind === 'notReceived') return t('vatInCost.notReceived', words);
  // Issue 343: a receipt with units that no bill is for now; and goods billed
  // again at another price.
  if (l.kind === 'billed') return t('vatInCost.billed', words);
  if (l.kind === 'noted') return t('vatInCost.noted', words);
  if (l.kind === 'cameIn') return t('vatInCost.cameIn', words);
  // Issue 421: `receipts` are others they may have come in with.
  if (l.kind === 'toCome')
    return t(
      l.receipts.length ? 'vatInCost.toComeOther' : 'vatInCost.toCome',
      words
    );
  if (l.kind === 'priceAgain') return t('vatInCost.priceAgain', words);
  // Issue 355: whether the receipt's prices have the VAT.
  if (l.kind === 'pricesAssumed') return t('vatInCost.pricesAssumed', words);
  if (l.kind === 'pricesOther')
    return t(
      l.amount ? 'vatInCost.pricesOther' : 'vatInCost.pricesBack',
      words
    );
  if (l.kind === 'price')
    return t(
      l.amount === null
        ? 'vatInCost.priceUnits'
        : l.amount.startsWith('-')
        ? 'vatInCost.priceLess'
        : 'vatInCost.priceMore',
      words
    );
  if (l.check) return t('vatInCost.receiptsFit', words);
  return t(
    l.receipts.length > 1
      ? 'vatInCost.severalReceipts'
      : l.amount
      ? 'vatInCost.otherReceipt'
      : 'vatInCost.otherReceiptPrice',
    words
  );
}
/** Issue 460: goods that came in already are said last, with the two ways. */
const rest = (n: Named) => [
  // Issue 351: said first, as nothing else tells the owner to declare it.
  ...(n.selfOwed
    ? [t('vatInCost.selfOwed', { vat: amt(n.selfOwed, props.currency) })]
    : []),
  ...n.left.filter((l) => l.kind !== 'cameIn').map(leftText),
  ...(n.earlierYear
    ? [
        t('vatInCost.earlierYear', {
          amount: amt(n.earlierYear, props.currency),
        }),
      ]
    : []),
];
const cameIn = (n: Named) => [
  ...n.left.filter((l) => l.kind === 'cameIn').map(leftText),
  ...cameInWays(n, props.context, props.status, t),
];
const said = (n: Named) => [...rest(n), ...cameIn(n)];
/** In a batch's list: what there was in a sentence, those a paragraph each. */
const inList = (n: Named) => {
  const [first = '', ...more] = [
    ...(rest(n).length ? [rest(n).join(' ')] : []),
    ...cameIn(n),
  ];
  return [`${n.name ?? ''}. ${first}`, ...more];
};
/** The bills with something to do; the rest are right as they are. */
const open = computed(() => props.notes.filter((n) => said(n).length));
/** Only what is put right before it posts. */
const stops = computed(() =>
  open.value.some((n) =>
    n.left.some((l) => l.kind === 'price' || l.kind === 'notTied')
  )
);
const first = computed(() =>
  !stops.value
    ? ''
    : props.status === 'approved'
    ? t('vatInCost.approved')
    : props.status === 'pending' && props.context !== 'draft'
    ? t(
        props.context === 'batch' ? 'vatInCost.rejectBatch' : 'vatInCost.reject'
      )
    : ''
);
const documents = (n: Named) =>
  n.left.flatMap((l) => [
    ...l.receipts.map((name) => ({ schemaName: 'PurchaseReceipt', name })),
    ...(l.bills ?? []).map((name) => ({ schemaName: 'PurchaseInvoice', name })),
  ]);

const all = ref(false);
const shown = computed(() =>
  all.value || open.value.length <= SHOWN + LEFT_OVER
    ? open.value
    : open.value.slice(0, SHOWN)
);
const rowId = (n: Named) =>
  `vat-in-cost-${(n.name ?? '').replace(/[^\w-]/g, '_')}`;
/** To the first document that wasn't on screen. */
async function showAll() {
  all.value = true;
  const next = open.value[SHOWN];
  if (next) await focusAfter(`#${rowId(next)}`);
}
</script>

<template>
  <Notice
    :level="open.length && context !== 'posted' ? 'attention' : 'note'"
    data-test="vat-in-cost"
  >
    <template #title
      ><span tabindex="-1" data-test="vat-in-cost-heading">{{
        t('vatInCost.title')
      }}</span></template
    >
    <p
      v-for="r in reasons"
      :key="r.key"
      class="break-words"
      data-test="vat-in-cost-said"
    >
      {{ r.text }}
    </p>
    <ul
      v-if="context === 'batch' && open.length"
      class="mt-2 list-disc pl-5"
      data-test="vat-in-cost-documents"
    >
      <li
        v-for="n in shown"
        :id="rowId(n)"
        :key="`${n.schemaName}/${n.name}`"
        tabindex="-1"
        class="break-words"
      >
        <span
          v-for="(line, i) in inList(n)"
          :key="i"
          :class="['block', { 'mt-2': i > 0 }]"
        >
          <LinkedText
            :text="line"
            :documents="[
              { schemaName: n.schemaName ?? '', name: n.name ?? '' },
              ...documents(n),
            ]"
          />
        </span>
      </li>
    </ul>
    <template v-else>
      <p
        v-for="(line, i) in open.flatMap(said)"
        :key="i"
        class="mt-2 break-words"
        data-test="vat-in-cost-left"
      >
        <LinkedText :text="line" :documents="open.flatMap(documents)" />
      </p>
    </template>
    <Button
      v-if="shown.length < open.length"
      class="mt-2"
      variant="outline"
      size="sm"
      data-test="vat-in-cost-all"
      @click="showAll"
      >{{ t('close.rates.showAll', { count: String(open.length) }) }}</Button
    >
    <p v-if="first" class="mt-2 break-words" data-test="vat-in-cost-first">
      {{ first }}
    </p>
  </Notice>
</template>
