<script setup lang="ts">
/**
 * Issue 321: a sales invoice draft with VAT, in a company that pays VAT as a
 * percentage of revenue (agent-tools/vatOnDirectSale.ts). Display only:
 * Approve stays.
 *
 * Why, and how much. Then the way out, which differs: a sale the customer has
 * a VAT invoice for goes to the accountant first; a till sale is paid and
 * counted, so its session is approved; any other is entered again. Where only
 * the accountant can say which VAT it has, nothing else is said. A batch
 * has one notice, with its documents under the way out that is theirs.
 */
import { computed, ref } from 'vue';
import { focusAfter } from '../lib/focusHeading';
import { amt, day } from '../lib/format';
import { sumUnits, unitsToString } from '../lib/money';
import { t } from '../lib/session';
import type { VatOnDirectSale } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

/** Ten documents, then all; one or two left over are shown, not hidden. */
const SHOWN = 10;
const LEFT_OVER = 2;

type Named = VatOnDirectSale & { schemaName?: string; name?: string };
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
/** By who the company is: one, unless it changes between dates. */
const reasons = computed(() => [
  ...new Set(
    props.notes
      .filter((n) => !n.ask)
      .map((n) =>
        t(
          `vatOnSale.who.${
            n.who === 'direct' || n.who === 'micro' ? n.who : 'household'
          }`
        )
      )
  ),
]);
const books = computed(() => {
  const amount = amt(
    props.notes.length === 1
      ? props.notes[0].amount
      : unitsToString(sumUnits(props.notes.map((n) => n.amount))),
    props.currency
  );
  return props.notes.length === 1
    ? t('vatOnSale.books', { amount })
    : t('vatOnSale.booksMany', { count: String(props.notes.length), amount });
});

type Kind = 'askMethod' | 'askTaxpayer' | 'issued' | 'again' | 'till';
const kindOf = (n: Named): Kind =>
  n.ask ?? (n.issued ? 'issued' : n.till ? 'till' : 'again');
/** Goods delivered before the change keep their VAT: one for each change. */
const deliveredBefore = (notes: Named[]) => [
  ...new Set(
    notes.flatMap((n) =>
      n.since
        ? [
            t(
              n.since.taxpayer ? 'vatOnSale.sinceTaxpayer' : 'vatOnSale.since',
              { day: day(n.since.day) }
            ),
          ]
        : []
    )
  ),
];
const own = (notes: Named[]) =>
  notes.some((n) => n.items.some((i) => !i.group));
/** The group's tax stays when the item's is taken off. */
const grouped = (notes: Named[]) =>
  notes.some((n) => n.items.some((i) => i.group));
const priced = (notes: Named[]) =>
  notes.some((n) =>
    n.items.some((i) => i.priceLists.length || i.pricingRules.length)
  );
function wayOut(kind: Kind, notes: Named[]): string {
  const one = props.notes.length === 1;
  if (kind === 'askMethod' || kind === 'askTaxpayer')
    return one
      ? t(`vatOnSale.${kind}`, { day: day(notes[0].date) })
      : t(`vatOnSale.${kind}Many`);
  const words = [];
  if (kind === 'issued')
    words.push(
      one
        ? t('vatOnSale.issued', { number: notes[0].issued ?? '' })
        : t('vatOnSale.issuedMany')
    );
  else if (kind === 'till') {
    words.push(t('vatOnSale.till', { list: t('purchaseVat.title') }));
    if (own(notes)) words.push(t('vatOnSale.tillItems'));
  } else {
    words.push(t(waiting.value ? 'vatOnSale.reject' : 'vatOnSale.change'));
    if (own(notes)) words.push(t('vatOnSale.items'));
  }
  if (kind !== 'issued' && grouped(notes))
    words.push(t('vatOnSale.itemsGroup'));
  if (kind !== 'issued' && priced(notes)) words.push(t('vatOnSale.prices'));
  return words.join(' ');
}
const all = ref(false);
const groups = computed(() =>
  (['askMethod', 'askTaxpayer', 'issued', 'again', 'till'] as const)
    .map((kind) => {
      const notes = props.notes.filter((n) => kindOf(n) === kind);
      return {
        kind,
        notes,
        text: notes.length ? wayOut(kind, notes) : '',
        before: kind === 'again' ? deliveredBefore(notes) : [],
        shown:
          all.value || props.notes.length <= SHOWN + LEFT_OVER
            ? notes
            : notes.slice(0, SHOWN),
      };
    })
    .filter((g) => g.notes.length)
);
const hidden = computed(() =>
  groups.value.some((g) => g.shown.length < g.notes.length)
);
const template = (n: Named) =>
  n.template ? t('vatNotDeducted.template', { name: n.template }) : '';
const line = (n: Named) =>
  [
    n.ask
      ? t('vatOnSale.documentDay', { name: n.name ?? '', day: day(n.date) })
      : n.issued
      ? t('vatOnSale.document', { name: n.name ?? '', number: n.issued })
      : n.name ?? '',
    template(n),
  ]
    .filter(Boolean)
    .join('. ');
const rowId = (n: Named) =>
  `vat-on-sale-${(n.name ?? '').replace(/[^\w-]/g, '_')}`;
/** To the first document that wasn't on screen. */
async function showAll() {
  const first = groups.value.find((g) => g.shown.length < g.notes.length);
  const next = first?.notes[first.shown.length];
  all.value = true;
  if (next) await focusAfter(`#${rowId(next)}`);
}
</script>

<template>
  <Notice level="attention" data-test="vat-on-sale">
    <!-- Focus lands here from VatOnDirectSaleAbove.vue. -->
    <template #title
      ><span tabindex="-1" data-test="vat-on-sale-heading">{{
        t('vatOnSale.title')
      }}</span></template
    >
    <p class="break-words" data-test="vat-on-sale-said">
      {{ [...reasons, books].join(' ') }}
    </p>
    <template v-for="g in groups" :key="g.kind">
      <p
        v-for="text in g.before"
        :key="text"
        class="mt-2 break-words"
        data-test="vat-on-sale-since"
      >
        {{ text }}
      </p>
      <p class="mt-2 break-words" :data-test="`vat-on-sale-${g.kind}`">
        {{ g.text }}
      </p>
      <!-- Which documents: a batch's, by number. -->
      <ul
        v-if="context === 'batch'"
        class="mt-1 list-disc pl-5"
        :data-test="`vat-on-sale-${g.kind}-documents`"
      >
        <li
          v-for="n in g.shown"
          :id="rowId(n)"
          :key="n.name"
          tabindex="-1"
          class="break-words"
        >
          <LinkedText
            :text="line(n)"
            :documents="[
              { schemaName: n.schemaName ?? '', name: n.name ?? '' },
            ]"
          />
        </li>
      </ul>
    </template>
    <p
      v-if="context !== 'batch' && notes[0]?.template"
      class="mt-2 break-words"
      data-test="vat-on-sale-template"
    >
      {{ template(notes[0]) }}
    </p>
    <Button
      v-if="hidden"
      class="mt-2"
      variant="outline"
      size="sm"
      data-test="vat-on-sale-all"
      @click="showAll"
      >{{ t('close.rates.showAll', { count: String(notes.length) }) }}</Button
    >
  </Notice>
</template>
