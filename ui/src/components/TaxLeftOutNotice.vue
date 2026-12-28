<script setup lang="ts">
/**
 * Issue 407 (United States): a sale to a customer who is marked as exempt
 * from sales tax, with lines that have no tax though their item has a usual
 * one. What to check comes before the decision; afterwards only the facts
 * stay. finance-architect's words. Display only; that a Delegate can't approve
 * it is the server's check (agent-tools/taxLeftOut.ts).
 *
 * `taxed`: the other way round, lines that do have sales tax. Right where the
 * certificate doesn't cover the goods. Only before the decision, and a
 * Delegate may approve it.
 */
import { computed, ref } from 'vue';
import { t } from '../lib/session';
import type { TaxLeftOut } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

/** One on an approval; a batch's, each with its document. */
const props = defineProps<{
  notes: TaxLeftOut[];
  decided?: boolean;
  taxed?: boolean;
}>();
const about = computed(() => (props.taxed ? 'exemptTaxed' : 'taxLeftOut'));
const mark = computed(() => (props.taxed ? 'exempt-taxed' : 'tax-left-out'));
const inBatch = computed(() => props.notes.some((n) => n.name));
const SHOWN = 5;
/** The notes whose lines are all named, by their place. */
const opened = ref(new Set<number>());
const toggle = (i: number) => {
  const next = new Set(opened.value);
  if (!next.delete(i)) next.add(i);
  opened.value = next;
};
const lines = (n: TaxLeftOut, all: boolean) => {
  const shown = all ? n.lines : n.lines.slice(0, SHOWN);
  const left = n.lines.length - shown.length;
  return [
    ...shown.map((l) =>
      t(`${about.value}.${l.since ? 'lineSince' : 'line'}`, {
        line: String(l.line),
        item: l.item,
        tax: l.tax,
      })
    ),
    ...(left ? [t('taxLeftOut.more', { n: String(left) })] : []),
  ].join('; ');
};
const rows = computed(() =>
  props.notes.map((n, i) => {
    const many = n.lines.length > 1 ? 'Lines' : 'Line';
    const said = t(`${about.value}.${n.certificate ? 'fact' : 'bare'}${many}`, {
      customer: n.customer,
      certificate: n.certificate ?? '',
      lines: lines(n, opened.value.has(i)),
    });
    return {
      said: n.name ? `${n.name}. ${said}` : said,
      documents: n.name ? [{ schemaName: 'SalesInvoice', name: n.name }] : [],
      // Its own check, as a batch can have sales with and without one.
      check: t(`${about.value}.${n.certificate ? 'check' : 'checkBare'}`),
      long: n.lines.length > SHOWN,
      count: String(n.lines.length),
      isOpen: opened.value.has(i),
    };
  })
);
</script>

<template>
  <Notice
    v-if="notes.length"
    :level="decided ? 'note' : 'attention'"
    :data-test="mark"
  >
    <template v-if="!decided" #title
      ><span tabindex="-1" :data-test="`${mark}-heading`">{{
        t(`${about}.title`)
      }}</span></template
    >
    <span v-if="inBatch && !decided" class="block mb-2">{{
      t('exemptionMoved.batch')
    }}</span>
    <span
      v-for="(r, i) in rows"
      :key="i"
      :class="['block break-words', { 'mt-3': i > 0 }]"
      :data-test="`${mark}-row`"
    >
      <LinkedText :text="r.said" :documents="r.documents" />
      <span v-if="r.long" class="block mt-1">
        <Button
          variant="outline"
          size="sm"
          :aria-expanded="r.isOpen"
          :data-test="`${mark}-all`"
          @click="toggle(i)"
          >{{
            r.isOpen
              ? t('taxLeftOut.fewer')
              : t('taxLeftOut.all', { n: r.count })
          }}</Button
        >
      </span>
      <span v-if="!decided" class="block mt-1" :data-test="`${mark}-check`">{{
        r.check
      }}</span>
    </span>
    <span v-if="!decided && !taxed" class="block mt-3">{{
      t('taxLeftOut.owed')
    }}</span>
  </Notice>
</template>
