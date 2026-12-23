<script setup lang="ts">
/**
 * Issue 330: a bill entered again after a sale kept the VAT of the cancelled
 * one. The server words it in the three languages: what this bill puts back
 * on the goods in stock, or that it can't be told (agent-tools/
 * keptVatNote.ts). Display only: the person can still approve.
 */
import { ref } from 'vue';
import { SHOWN } from '../lib/beforeItsBill';
import { focusAfter } from '../lib/focusHeading';
import { session, t } from '../lib/session';
import type { KeptVat } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

/** One on an approval or a draft; a batch's, each with its document. */
defineProps<{ notes: KeptVat[] }>();
const text = (n: KeptVat) =>
  (n.name ? `${n.name}. ` : '') + (n.words[session.lang] ?? n.words.en);
const documents = (n: KeptVat) => [
  ...(n.name ? [{ schemaName: 'PurchaseInvoice', name: n.name }] : []),
  ...n.bills.map((name) => ({ schemaName: 'PurchaseInvoice', name })),
  ...n.documents,
];
/** What the words leave out: they name the first five of each. */
const rest = (n: KeptVat) => [
  ...n.bills.slice(SHOWN).map((name) => ({
    schemaName: 'PurchaseInvoice',
    name,
  })),
  ...n.documents.slice(SHOWN),
];
/** The rows whose rest is shown. */
const whole = ref(new Set<number>());
/** To the first document that wasn't on screen. */
async function showRest(i: number) {
  whole.value = new Set([...whole.value, i]);
  await focusAfter(`[data-test=kept-vat-rest][data-row="${i}"] a`);
}
</script>

<template>
  <Notice
    v-if="notes.length"
    :level="notes.some((n) => n.unknown) ? 'attention' : 'note'"
    data-test="kept-vat"
  >
    <template #title
      ><span tabindex="-1" data-test="kept-vat-heading">{{
        t('keptVat.title')
      }}</span></template
    >
    <p
      v-for="(n, i) in notes"
      :key="i"
      :class="['break-words', { 'mt-2': i > 0 }]"
      data-test="kept-vat-row"
    >
      <LinkedText :text="text(n)" :documents="documents(n)" />
      <template v-if="rest(n).length"
        >{{ ' '
        }}<LinkedText
          v-if="whole.has(i)"
          :text="
            rest(n)
              .map((d) => d.name)
              .join(', ')
          "
          :documents="rest(n)"
          :data-row="i"
          data-test="kept-vat-rest"
        /><button
          v-else
          type="button"
          class="link"
          data-test="kept-vat-more"
          @click="showRest(i)"
        >
          {{ t('beforeItsBill.more', { count: rest(n).length }) }}
        </button></template
      >
    </p>
  </Notice>
</template>
