<script setup lang="ts">
/**
 * Issue 258: sales delivered in one period and invoiced in another, and goods
 * delivered without an invoice. On which return their VAT belongs is the
 * accountant's to say: named here, and in no figure.
 */
import { computed, ref } from 'vue';
import { amt, day } from '../lib/format';
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import { restWords } from '../lib/shipmentRest';
import type { SalesAcross, SalesAcrossPeriods } from '../lib/vatReturn';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ across: SalesAcrossPeriods }>();
/** More than these are folded, or the figures are a screen away on a phone. */
const IN_THE_SENTENCE = 3;

interface Named {
  schemaName: string;
  name: string;
  party: string;
  /** With what happened on it: the day to compare with the paper. */
  when: string;
}
type When = 'acrossInvoiced' | 'acrossDelivered' | 'acrossBoth';
const sales = (x: SalesAcross, key: When) =>
  x.sales.map((s) => ({
    schemaName: 'SalesInvoice',
    name: s.name,
    party: s.party,
    when:
      key === 'acrossBoth'
        ? t('vatReturn.acrossBoth', {
            delivered: day(s.delivered),
            invoiced: day(s.invoiceDate),
            net: amt(s.net, x.currency),
            vat: amt(s.vat, x.currency),
          })
        : t(`vatReturn.${key}`, {
            date: day(key === 'acrossInvoiced' ? s.invoiceDate : s.delivered),
          }),
  }));
function noticeOf(
  key: string,
  count: number,
  documents: Named[],
  vars: Record<string, string> = {},
  words: string[] = []
) {
  const isFolded = count > IN_THE_SENTENCE;
  return {
    key,
    documents,
    words,
    isFolded,
    more: count - documents.length,
    text: isFolded
      ? t(`vatReturn.${key}Many`, { ...vars, count: String(count) })
      : t(`vatReturn.${key}`, {
          ...vars,
          count: String(count),
          names: documents.map((d) => `${d.name}, ${d.when}`).join('; '),
        }),
  };
}
const notices = computed(() => {
  const { invoicedLater, deliveredEarlier, notInvoiced } = props.across;
  const { beforeDirect, maybeBeforeDirect, beforeDeduction } = props.across;
  const { saidAfterDirect } = props.across;
  const vat = (x: SalesAcross) => ({ vat: amt(x.vat, x.currency) });
  return [
    beforeDirect &&
      noticeOf(
        'beforeDirect',
        beforeDirect.count,
        sales(beforeDirect, 'acrossBoth'),
        {
          ...vat(beforeDirect),
          net: amt(beforeDirect.net, beforeDirect.currency),
        },
        [t('vatReturn.beforeDirectWhy')]
      ),
    maybeBeforeDirect &&
      noticeOf(
        'maybeBeforeDirect',
        maybeBeforeDirect.count,
        sales(maybeBeforeDirect, 'acrossInvoiced'),
        { ...vat(maybeBeforeDirect), since: day(maybeBeforeDirect.since) },
        [t('vatReturn.maybeBeforeDirectWhy')]
      ),
    saidAfterDirect &&
      noticeOf(
        'saidAfterDirect',
        saidAfterDirect.count,
        sales(saidAfterDirect, 'acrossDelivered'),
        { since: day(saidAfterDirect.since) }
      ),
    invoicedLater &&
      noticeOf(
        'invoicedLater',
        invoicedLater.count,
        sales(invoicedLater, 'acrossInvoiced'),
        vat(invoicedLater)
      ),
    deliveredEarlier &&
      noticeOf(
        'deliveredEarlier',
        deliveredEarlier.count,
        sales(deliveredEarlier, 'acrossDelivered'),
        vat(deliveredEarlier)
      ),
    beforeDeduction &&
      noticeOf(
        'beforeDeduction',
        beforeDeduction.count,
        sales(beforeDeduction, 'acrossDelivered'),
        vat(beforeDeduction),
        [t('vatReturn.beforeDeductionWhy')]
      ),
    notInvoiced &&
      noticeOf(
        'notInvoiced',
        notInvoiced.count,
        notInvoiced.shipments.map((s) => ({
          schemaName: 'Shipment',
          name: s.name,
          party: s.party,
          when:
            t('vatReturn.acrossDelivered', { date: day(s.date) }) +
            (s.partly
              ? `, ${t('vatReturn.acrossPartly', {
                  goods: restWords(s.partly),
                })}`
              : ''),
        })),
        {},
        notInvoiced.words
          ? wordsIn(notInvoiced.words, session.lang).split('\n')
          : []
      ),
  ].flatMap((n) => n || []);
});
const open = ref<Record<string, boolean>>({});
/** The longer guidance, folded so that the figures stay near on a phone. */
const told = ref<Record<string, boolean>>({});
</script>

<template>
  <Notice
    v-for="n in notices"
    :key="n.key"
    level="attention"
    :data-test="`vat-return-${n.key}`"
  >
    <LinkedText :text="n.text" :documents="n.isFolded ? [] : n.documents" />
    <template v-if="n.words.length">
      <button
        type="button"
        class="link vat-return-no-print mt-2 block"
        :aria-expanded="!!told[n.key]"
        :data-test="`vat-return-${n.key}-details`"
        @click="told[n.key] = !told[n.key]"
      >
        {{ t(told[n.key] ? 'close.stockHideDetails' : 'close.stockDetails') }}
      </button>
      <!-- On paper it is always there, as the list is. -->
      <div :class="told[n.key] ? '' : 'vat-return-print-only'">
        <p
          v-for="w in n.words"
          :key="w"
          class="mt-2"
          :data-test="`vat-return-${n.key}-words`"
        >
          {{ w }}
        </p>
      </div>
    </template>
    <template v-if="n.isFolded">
      <button
        type="button"
        class="link vat-return-no-print mt-2 block"
        :aria-expanded="!!open[n.key]"
        :data-test="`vat-return-${n.key}-toggle`"
        @click="open[n.key] = !open[n.key]"
      >
        {{
          t(open[n.key] ? 'vatReturn.acrossHide' : 'vatReturn.acrossShow', {
            count: String(n.documents.length + n.more),
          })
        }}
      </button>
      <!-- On paper the list is always there. -->
      <ul
        class="mt-2 list-disc space-y-1 pl-5"
        :class="open[n.key] ? '' : 'vat-return-print-only'"
        :data-test="`vat-return-${n.key}-list`"
      >
        <li v-for="d in n.documents" :key="d.name" class="wrap-anywhere">
          <LinkedText
            :text="`${d.name}, ${d.party}, ${d.when}`"
            :documents="[d]"
          />
        </li>
        <li v-if="n.more > 0">
          {{ t('vatReturn.acrossMore', { count: String(n.more) }) }}
        </li>
      </ul>
    </template>
  </Notice>
</template>
