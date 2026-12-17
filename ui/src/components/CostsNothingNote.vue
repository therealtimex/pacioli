<script setup lang="ts">
/**
 * Issue 208: goods a stock document takes out at a cost of 0, because the
 * stock there is worth less than nothing. Said beside the document, also
 * where its lines are closed, so nobody reads it as a missing cost. Read
 * live, not part of what is signed. Once posted it is said in the past, and
 * without the value, which can have changed since.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import { t } from '../lib/session';
import { stockPosting } from '../lib/stock';
import type { CostsNothingRow } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  rows: CostsNothingRow[];
  /** The document's content: whether it posts an amount at all. */
  content: Record<string, unknown>;
  currency: string | null;
}>();
const past = computed(() => props.rows.some((r) => r.posted));
/** A whole sentence for one item, or its row in the list. */
const words = (r: CostsNothingRow, row: boolean) => {
  const why = r.reason === 'MADE_UP' ? 'madeUp' : 'below';
  const when = past.value ? 'Posted' : '';
  return t(`costsNothing.${why}${row ? 'Row' : ''}${when}`, {
    item: r.item,
    location: r.location,
    worth: r.worth === null ? '' : amt(r.worth, props.currency),
  });
};
const lead = computed(() =>
  props.rows.length === 1
    ? words(props.rows[0], false)
    : t(past.value ? 'costsNothing.severalPosted' : 'costsNothing.several')
);
/** Its ledger lines are all 0, or it has none. */
const noAmount = computed(
  () =>
    stockPosting(props.content)?.every(
      (l) => !Number(l.debit) && !Number(l.credit)
    ) ?? false
);
const one = computed(() => props.rows.length === 1);
/** After the reason: that it posts no amount, and that nothing is needed. */
const after = computed(() =>
  [
    noAmount.value && t('costsNothing.noAmount'),
    !past.value &&
      props.rows.some((r) => r.reason === 'BELOW_ZERO') &&
      t('costsNothing.noAction'),
  ]
    .filter(Boolean)
    .join(' ')
);
</script>

<template>
  <div v-if="rows.length" data-test="costs-nothing">
    <Notice level="note">{{ one && after ? `${lead} ${after}` : lead }}</Notice>
    <ul
      v-if="!one"
      class="mt-1 ml-[1.375rem] list-disc pl-4 text-sm text-text-muted"
    >
      <li v-for="(r, i) in rows" :key="i" class="break-words">
        {{ words(r, true) }}
      </li>
    </ul>
    <p v-if="!one && after" class="mt-1 ml-[1.375rem] text-sm text-text-muted">
      {{ after }}
    </p>
  </div>
</template>
