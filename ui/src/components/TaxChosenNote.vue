<script setup lang="ts">
/**
 * Issues 256 and 261: the taxes Pacioli chose on an invoice drafted from a
 * receipt, a shipment or an order: the item's own tax is for the other side,
 * or the order's line has another. One explanation for the lines that share it, then each line, item and tax; the
 * same words mark the line's tax in the table (DocumentContent). Read from
 * the recorded call; not part of what is signed.
 */
import { computed } from 'vue';
import { formatDay } from '../lib/i18n';
import { session, t } from '../lib/session';
import { chosenWords, groupChosen } from '../lib/taxChosen';
import type { TaxChosen } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = defineProps<{ chosen?: TaxChosen[]; schemaName: string }>();
const groups = computed(() =>
  groupChosen(props.chosen ?? [], props.schemaName)
);
const why = (c: TaxChosen) =>
  chosenWords(c, props.schemaName, (iso) => formatDay(session.lang, iso))
    .map((w) => t(w.key, w.params))
    .join(' ');
</script>

<template>
  <!-- In a box of its own: a Notice is as wide as its parent, so a margin set
       on it (a batch's row) would push it out of the card. -->
  <div v-if="groups.length" data-test="tax-chosen">
    <Notice level="attention" :title="t('taxChosen.title')">
      <div
        v-for="(g, i) in groups"
        :key="g[0].row"
        :class="{ 'mt-3': i > 0 }"
        data-test="tax-chosen-group"
      >
        <p>{{ why(g[0]) }}</p>
        <ul class="mt-2 max-w-xl space-y-1">
          <li
            v-for="c in g"
            :key="c.row"
            class="flex items-baseline gap-3"
            data-test="tax-chosen-line"
          >
            <span class="flex-shrink-0 tabular-nums">{{
              t('taxChosen.line', { line: String(c.line) })
            }}</span>
            {{ ' ' }}
            <span class="min-w-0 flex-1 break-words">{{ c.item }}</span>
            {{ ' ' }}
            <span class="flex-shrink-0 font-semibold">{{ c.tax }}</span>
          </li>
        </ul>
      </div>
    </Notice>
  </div>
</template>
