<script setup lang="ts">
/**
 * Issue 472: a draft shipment or goods receipt with units that a credit or
 * debit note took off (agent-tools/creditedBeforeSent.ts words it). It asks,
 * as the note may be for the price only. In a batch each draft is named, and
 * what to do comes once, at the end. Display only.
 */
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import type { CreditedBeforeSent } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval; a batch's, each with its document. */
defineProps<{ notes: CreditedBeforeSent[] }>();
type Goods = CreditedBeforeSent['goods'][number];
const links = (n: CreditedBeforeSent, g: Goods) => [
  ...(n.name ? [{ schemaName: n.of, name: n.name }] : []),
  ...g.notes.map((name) => ({
    schemaName: n.of === 'Shipment' ? 'SalesInvoice' : 'PurchaseInvoice',
    name,
  })),
  ...(g.returns ?? []).map((name) => ({ schemaName: n.of, name })),
];
</script>

<template>
  <Notice v-if="notes.length" level="attention" data-test="credited-units">
    <template #title
      ><span tabindex="-1" data-test="credited-units-heading">{{
        t('creditedUnits.title')
      }}</span></template
    >
    <div v-for="(n, i) in notes" :key="i" :class="{ 'mt-2': i > 0 }">
      <p
        v-for="(g, k) in n.goods"
        :key="g.item"
        :class="['wrap-anywhere', { 'mt-2': k > 0 }]"
        data-test="credited-units-row"
      >
        <LinkedText
          :text="
            n.name
              ? t('creditedUnits.inBatch', {
                  name: n.name,
                  fact: wordsIn(g.fact, session.lang),
                })
              : wordsIn(g.words, session.lang)
          "
          :documents="links(n, g)"
        />
      </p>
    </div>
    <p
      v-if="notes.some((n) => n.name)"
      class="mt-2"
      data-test="credited-units-todo"
    >
      {{ t('creditedUnits.batch') }}
    </p>
  </Notice>
</template>
