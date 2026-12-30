<script setup lang="ts">
/**
 * Issue 405: a draft invoice made from a shipment, or a shipment made from an
 * invoice, whose goods a posted document of its own may have already. The
 * server words each (agent-tools/maybeTwice.ts). A batch is decided whole, so
 * what to do comes first and once, and each draft of it is named as one. After
 * the five nearest, the others are folded. Display only: a customer may buy
 * the same item again. For goods bought (issue 460, maybeReceived.ts): they may
 * have come in already, or the first delivery's bill is still to come.
 */
import { computed, ref } from 'vue';
import { dayInWords } from '../lib/format';
import { session, t } from '../lib/session';
import type { MaybeTwice } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval; a batch's, each with its document. */
const props = defineProps<{ notes: MaybeTwice[] }>();
type Words = MaybeTwice['documents'][number]['words'];
const said = (w: Words) => w[session.lang] ?? w.en;
const inBatch = computed(() => props.notes.some((n) => n.name));
const isBill = computed(() =>
  props.notes.some((n) => n.of === 'PurchaseInvoice')
);
const link = (n: MaybeTwice, name: string) => [{ schemaName: n.of, name }];
const isBought = (n: MaybeTwice) => n.of === 'PurchaseReceipt';
const draftWords = (n: MaybeTwice) =>
  t(
    isBought(n)
      ? 'maybeTwice.draftPurchaseReceipt'
      : n.of === 'Shipment'
      ? 'maybeTwice.draftShipment'
      : 'maybeTwice.draftSalesInvoice',
    { name: n.name ?? '' }
  );
const open = ref<Record<number, boolean>>({});
</script>

<template>
  <Notice v-if="notes.length" level="attention" data-test="maybe-twice">
    <template #title
      ><span tabindex="-1" data-test="maybe-twice-heading">{{
        t(notes.every(isBought) ? 'maybeTwice.titleBought' : 'maybeTwice.title')
      }}</span></template
    >
    <p v-if="inBatch && !notes.every(isBought)" data-test="maybe-twice-todo">
      {{ t(isBill ? 'maybeTwice.batchBill' : 'maybeTwice.batch') }}
    </p>
    <p v-if="inBatch && notes.some(isBought)" data-test="maybe-twice-bought">
      {{ t('maybeTwice.batchBought') }}
    </p>
    <div v-for="(n, i) in notes" :key="i" :class="{ 'mt-3': inBatch }">
      <p
        v-if="n.name"
        class="font-semibold wrap-anywhere"
        data-test="maybe-twice-draft"
      >
        <LinkedText :text="draftWords(n)" :documents="link(n, n.name)" />
      </p>
      <p
        v-for="(d, k) in n.documents"
        :key="d.name"
        :class="['break-words', { 'mt-2': k > 0 }]"
        data-test="maybe-twice-row"
      >
        <LinkedText
          :text="said(n.name ? d.fact : d.words)"
          :documents="link(n, d.name)"
        />
      </p>
      <template v-if="n.others?.length">
        <button
          type="button"
          class="link mt-1 block"
          :aria-expanded="!!open[i]"
          data-test="maybe-twice-toggle"
          @click="open[i] = !open[i]"
        >
          {{
            t(open[i] ? 'vatReturn.acrossHide' : 'vatReturn.acrossShow', {
              count: String(n.others.length),
            })
          }}
        </button>
        <ul
          v-if="open[i]"
          class="mt-1 list-disc space-y-1 pl-5"
          data-test="maybe-twice-others"
        >
          <li v-for="o in n.others" :key="o.name" class="wrap-anywhere">
            <LinkedText
              :text="
                t('maybeTwice.document', {
                  name: o.name,
                  date: dayInWords(o.date),
                })
              "
              :documents="link(n, o.name)"
            />
          </li>
        </ul>
      </template>
    </div>
    <p v-if="!inBatch" class="mt-2" data-test="maybe-twice-again">
      {{
        t(
          notes.some(isBought)
            ? 'maybeTwice.againBought'
            : isBill
            ? 'maybeTwice.againBill'
            : 'maybeTwice.again'
        )
      }}
    </p>
  </Notice>
</template>
