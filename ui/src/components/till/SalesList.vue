<script setup lang="ts">
/**
 * #21: the session's sales and returns so far, from its drafts. A sale of
 * this session is undone by discarding its drafts (recorded), never by a
 * return; a discarded sale stays in the list, struck through, with who
 * discarded it and why.
 */
import { computed } from 'vue';
import type { TillSale } from '../../lib/till';
import { methodLabel } from '../../lib/till';
import { t } from '../../lib/session';
import { amt, whenBare, zoned } from '../../lib/format';
import Badge from '../ui/Badge.vue';
import Button from '../ui/Button.vue';

const props = defineProps<{
  /** Issue 156: may be missing on a half-loaded session view. */
  sales?: TillSale[] | null;
  currency: string;
  open: boolean;
}>();
const rows = computed(() => props.sales ?? []);
defineEmits<{ (e: 'discard', sale: TillSale): void }>();
</script>

<template>
  <div class="overflow-x-auto">
    <p
      v-if="!rows.length"
      class="text-text-muted text-sm"
      data-test="till-no-sales"
    >
      {{ t('till.sales.none') }}
    </p>
    <!-- Task ga5 (gp3 follow-up 1; Product/UX ga5 Q6): cards up to 639 px,
         so the actions stay in the window at 480 in every language; the
         time zone said once, in the Time heading. -->
    <table
      v-else
      class="tbl tbl-cards tbl-cards-wide"
      role="table"
      data-test="till-sales"
    >
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">{{ t('till.col.invoice') }}</th>
          <th role="columnheader">{{ zoned(t('till.col.time')) }}</th>
          <th role="columnheader">{{ t('till.col.customer') }}</th>
          <th class="num" role="columnheader">{{ t('till.col.total') }}</th>
          <th role="columnheader">{{ t('till.col.paidBy') }}</th>
          <th role="columnheader">
            <span class="sr-only">{{ t('till.col.actions') }}</span>
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        <tr
          v-for="(s, i) in rows"
          :key="`${s.discarded ? 'x' : 's'}-${s.invoice ?? i}`"
          role="row"
          :class="{ 'text-text-muted': s.discarded }"
          :data-invoice="s.invoice"
          data-test="till-sale"
        >
          <td role="cell">
            <!-- A discarded sale's drafts are gone: its number, not a link. -->
            <span
              v-if="s.discarded || !s.invoice"
              class="id whitespace-nowrap line-through"
              >{{ s.invoice ?? '' }}</span
            >
            <router-link
              v-else
              class="link id whitespace-nowrap"
              :to="{
                name: 'document',
                params: { schemaName: 'SalesInvoice', name: s.invoice },
              }"
              >{{ s.invoice }}</router-link
            >
            {{ ' ' }}
            <Badge v-if="s.isReturn" variant="info" class="ml-1">{{
              t('till.sales.return')
            }}</Badge>
            {{ ' ' }}
            <Badge v-if="s.paperReceipt" variant="outline" class="ml-1">{{
              t('till.sales.paper', { number: s.paperReceipt })
            }}</Badge>
          </td>
          <td class="tnum" role="cell" :data-label="zoned(t('till.col.time'))">
            {{ whenBare(s.at) }}
          </td>
          <!-- ui r140 (task 77 S3): break-words doesn't narrow a table
               cell; anywhere does, so a long name wraps at 390 and 560. -->
          <td
            class="wrap-anywhere"
            role="cell"
            :data-label="t('till.col.customer')"
          >
            {{ s.customer }}
          </td>
          <td class="num" role="cell" :data-label="t('till.col.total')">
            <span :class="{ 'line-through': s.discarded }">{{
              amt(s.grandTotal, currency)
            }}</span>
          </td>
          <td role="cell" :data-label="t('till.col.paidBy')">
            {{ s.payments.map((p) => methodLabel(p.method)).join(', ') }}
          </td>
          <td role="cell">
            <span
              v-if="s.discarded"
              class="text-sm"
              data-test="till-sale-discarded"
              >{{
                t('till.sales.discarded', {
                  by: s.discarded.by ?? '',
                  reason: s.discarded.reason ?? '',
                })
              }}</span
            >
            <Button
              v-else-if="open"
              variant="outline"
              size="sm"
              data-test="till-discard"
              @click="$emit('discard', s)"
              >{{ t('till.sales.discard') }}</Button
            >
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
