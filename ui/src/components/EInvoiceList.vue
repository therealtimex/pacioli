<script setup lang="ts">
/**
 * issue 114 (task 114p): the e-invoices list, as the view gives it: the
 * counts by state (each a filter), then one row per invoice: its date,
 * customer, total, the state in words and, once issued, its series and
 * number. Each invoice opens its e-invoice's own page. Below 640 px, one
 * card per row. An invoice Pacioli doesn't issue isn't listed (the view
 * holds records only): one line says where its reason is.
 *
 * ui r146 (tools r138): a credit note's row says which invoice it adjusts
 * and, queued behind it, that it waits for that one.
 *
 * Task ga2 (G3 area 2, issue 144): the page pages the rows 25 at a time
 * and passes this page's (`pageRows`); the counts, the empty words and
 * "the first N of M" stay about the whole list read.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import {
  countsShown,
  einvoiceTone,
  hasNumber,
  stateKey,
  type EInvoiceEntry,
  type EInvoiceList,
  type EInvoiceState,
} from '../lib/einvoices';
import Badge from './ui/Badge.vue';
import EmptyState from './ui/EmptyState.vue';

const props = defineProps<{
  list: EInvoiceList;
  /** The state filtered on, if any (its count is marked current). */
  state?: EInvoiceState | null;
  /** The address's other filters, kept by the count links. */
  query?: Record<string, string>;
  /** The list is limited by dates (its empty words say so). */
  dated?: boolean;
  /** The rows of the page shown (task ga2); else every row read. */
  pageRows?: EInvoiceEntry[] | null;
}>();

const counts = computed(() => countsShown(props.list.counts));
/** Every row read; the page shows `shown`. */
const rows = computed(() => props.list.invoices ?? []);
const shown = computed(() => props.pageRows ?? rows.value);
const stateWords = (s: string) => {
  const k = stateKey(s);
  return k ? t(k) : s;
};
const countTo = (s: EInvoiceState | null) => ({
  name: 'einvoices',
  query: { ...(props.query ?? {}), ...(s ? { state: s } : {}) },
});
const number = (series: string | null, n: string | null) =>
  [series, n].filter(Boolean).join(' ');
</script>

<template>
  <div class="einvoice-list space-y-3" data-test="einvoice-list">
    <nav
      v-if="counts.length || state"
      class="flex flex-wrap gap-2"
      :aria-label="t('einv.counts')"
      data-test="einvoice-counts"
    >
      <router-link
        :to="countTo(null)"
        class="einv-count"
        :aria-current="!state ? 'true' : undefined"
        data-test="einvoice-count-all"
        >{{ t('einv.all') }}</router-link
      >
      <router-link
        v-for="c in counts"
        :key="c.state"
        :to="countTo(c.state)"
        class="einv-count"
        :aria-current="state === c.state ? 'true' : undefined"
        :data-state="c.state"
        data-test="einvoice-count"
        >{{ stateWords(c.state) }}
        <span class="tabular-nums font-semibold">{{
          c.count
        }}</span></router-link
      >
    </nav>

    <EmptyState v-if="!rows.length" data-test="einvoice-empty">{{
      state
        ? t('einv.noneInState')
        : dated
        ? t('einv.noneForDates')
        : t('einv.none')
    }}</EmptyState>
    <div v-else class="overflow-x-auto">
      <table class="tbl tbl-cards tbl-cards-wide" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('einv.col.invoice') }}</th>
            <th role="columnheader">{{ t('einv.col.date') }}</th>
            <th role="columnheader">{{ t('einv.col.customer') }}</th>
            <th class="num" role="columnheader">{{ t('einv.col.total') }}</th>
            <th role="columnheader">{{ t('einv.col.state') }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="r in shown"
            :key="r.invoice"
            role="row"
            :data-state="r.state"
            data-test="einvoice-row"
          >
            <td role="cell" class="cell-text">
              <router-link
                :to="{ name: 'einvoice', params: { invoice: r.invoice } }"
                class="link font-medium break-all"
                data-test="einvoice-open"
                >{{ r.invoice }}</router-link
              >
              <span
                v-if="r.kind === 'adjusting' && r.adjusts"
                class="block text-sm text-text-muted break-all"
                data-test="einvoice-row-adjusts"
                >{{ t('einv.list.adjusts', { invoice: r.adjusts }) }}</span
              >
            </td>
            <td
              role="cell"
              class="whitespace-nowrap"
              :data-label="t('einv.col.date')"
            >
              {{ day(r.date) }}
            </td>
            <td
              role="cell"
              class="cell-text"
              :class="{ 'cell-none': !r.party }"
              :data-label="t('einv.col.customer')"
            >
              {{ r.party ?? '' }}
            </td>
            <td role="cell" class="num" :data-label="t('einv.col.total')">
              {{ amt(r.grandTotal, r.currency) }}
            </td>
            <td role="cell" :data-label="t('einv.col.state')">
              <Badge
                :variant="einvoiceTone(r.state)"
                data-test="einvoice-state"
                >{{ stateWords(r.state) }}</Badge
              >
              <span
                v-if="hasNumber(r)"
                class="block text-sm break-all"
                data-test="einvoice-number"
                >{{ number(r.issue!.series, r.issue!.number) }}</span
              >
              <span
                v-if="r.waitingFor"
                class="block text-sm break-all"
                data-test="einvoice-row-waiting"
                >{{ t('einv.list.waiting', { invoice: r.waitingFor }) }}</span
              >
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p
      v-if="list.truncated"
      class="text-sm text-text-muted"
      data-test="einvoice-truncated"
    >
      {{
        t('einv.truncated', {
          shown: rows.length,
          total: list.total ?? rows.length,
        })
      }}
    </p>
    <p class="text-sm text-text-muted" data-test="einvoice-missing">
      {{ t('einv.missing') }}
    </p>
  </div>
</template>

<style scoped>
.einv-count {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 2.25rem;
  padding: 0.25rem 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: 9999px;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.einv-count[aria-current='true'] {
  border-color: var(--color-accent);
  background: var(--color-accent-subtle);
  font-weight: 600;
}
.einv-count:hover {
  background: var(--color-hover);
}
.einv-count:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}
</style>
