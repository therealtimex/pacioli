<script setup lang="ts">
/**
 * Issue 231: the "Related records" card, on a journal entry's page (in place
 * of "Settlements"), on the page of each record an entry links, on an
 * approval and, compact, on a batch item. The rows and their order are
 * lib/related.ts's (Product/UX's answer A, B, S2-1, S2-2, S3-4).
 *
 * - At 640 px and up, a short table: relation, record, date, party or
 *   remark, amount. Below, two lines per row: relation and record, then
 *   date · party · amount (no labelled cards).
 * - A viewer reads the records as plain text, no links (`reader`).
 * - On an approval, the signed rows say so; the others say they aren't part
 *   of it. A link added or removed since the request is marked.
 * - The hint (a draft related to nothing) is the card's only line then; its
 *   drafter gets the picker in the default slot.
 */
import { computed } from 'vue';
import type { RelatedRow } from '../lib/related';
import { t } from '../lib/session';
import { amt, amtNamed, day } from '../lib/format';
import { documentTypeName } from '../lib/docTypes';
import { paymentText } from '../lib/paymentMoney';
import Badge from './ui/Badge.vue';
import PaymentMoney from './PaymentMoney.vue';

const props = withDefaults(
  defineProps<{
    rows: RelatedRow[];
    /** A viewer's sign-in: plain text, no links. */
    reader?: boolean;
    /** A batch item: no date column, a smaller heading. */
    compact?: boolean;
    /** On an approval: say what the approval signs. */
    approval?: boolean;
    /** The hint's words, when the draft is related to nothing. */
    hint?: string | null;
    /** Drawn as a card of its own. */
    boxed?: boolean;
  }>(),
  { reader: false, compact: false, approval: false, hint: null, boxed: true }
);

const changed = computed(() => props.rows.some((r) => r.change !== null));
const linkable = (r: RelatedRow) =>
  !props.reader &&
  r.schemaName !== 'BankStatementLine' &&
  r.status !== 'missing';
const typeName = (r: RelatedRow) =>
  r.schemaName === 'BankStatementLine'
    ? t('linkedRecords.bankLine')
    : documentTypeName(t, r.schemaName, {
        isReturn: r.isReturn === true,
        ...(r.schemaName === 'Payment' && r.kind
          ? { paymentType: r.kind }
          : {}),
      });
const how = (r: RelatedRow) =>
  r.how === 'settles' && r.line
    ? t('linkedRecords.how.settlesLine', { line: r.line })
    : r.how === 'revalues' && r.line
    ? t('linkedRecords.how.revaluesLine', { line: r.line })
    : t(`linkedRecords.how.${r.how}`);
/** A payment with a write-off, where its row says its own total. */
const wholePayment = (r: RelatedRow) =>
  r.amount?.kind === 'total' ? r.payment ?? null : null;
const money = (r: RelatedRow) =>
  r.amount === null
    ? ''
    : r.amount.kind === 'settled'
    ? amt(r.amount.value, r.amount.currency)
    : r.payment
    ? paymentText(t, r.payment, (a) => amt(a, r.currency))
    : t('linkedRecords.total', {
        amount: amtNamed(r.amount.value, r.amount.currency),
      });
/** Product/UX S4-1 (screens round): no "Party or remark" column when no row has one. */
const anyDetail = computed(() => props.rows.some((r) => Boolean(r.detail)));
const meta = (r: RelatedRow) =>
  [r.date ? day(r.date) : '', r.detail ?? '', money(r)]
    .filter(Boolean)
    .join(' · ');
</script>

<template>
  <section
    class="space-y-2"
    :class="boxed ? 'ui-card p-4 sm:p-6' : ''"
    data-test="related"
    :aria-label="t('linkedRecords.title')"
  >
    <h2 class="font-semibold" :class="compact ? 'text-base' : 'text-lg'">
      {{ t('linkedRecords.title') }}
    </h2>
    <p v-if="hint" class="text-text-muted" data-test="related-hint">
      {{ hint }}
    </p>
    <p
      v-if="approval && changed"
      class="text-sm text-status-warn-fg"
      data-test="related-changed"
    >
      {{ t('linkedRecords.changedSince') }}
    </p>
    <table
      v-if="rows.length"
      class="related-tbl w-full text-sm"
      :class="compact ? 'related-compact' : ''"
      data-test="related-rows"
    >
      <thead class="related-head">
        <tr>
          <th scope="col">{{ t('linkedRecords.col.how') }}</th>
          <th scope="col">{{ t('linkedRecords.col.record') }}</th>
          <th v-if="!compact" scope="col">{{ t('linkedRecords.col.date') }}</th>
          <th v-if="anyDetail" scope="col">
            {{ t('linkedRecords.col.detail') }}
          </th>
          <th scope="col" class="num">{{ t('linkedRecords.col.amount') }}</th>
          <th v-if="approval" scope="col">
            <span class="sr-only">{{ t('linkedRecords.col.signed') }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="r in rows"
          :key="`${r.how} ${r.schemaName} ${r.name} ${r.line ?? ''}`"
          :data-how="r.how"
          :data-change="r.change ?? undefined"
          :class="r.change === 'removed' ? 'line-through text-text-muted' : ''"
          data-test="related-row"
        >
          <td class="text-text-muted whitespace-nowrap" data-test="related-how">
            {{ how(r) }}
          </td>
          <td class="wrap-anywhere">
            <router-link
              v-if="linkable(r)"
              :to="{
                name: 'document',
                params: { schemaName: r.schemaName, name: r.name },
              }"
              class="link font-medium"
              data-test="related-record"
              >{{ typeName(r) }}
              <span class="id">{{ r.name }}</span></router-link
            >
            <span v-else class="font-medium" data-test="related-record"
              >{{ typeName(r) }} <span class="id">{{ r.name }}</span></span
            >
            {{ ' '
            }}<Badge
              v-if="r.badge"
              size="compact"
              :variant="r.badge === 'draft' ? 'outline' : 'warning'"
              class="ml-1"
              data-test="related-badge"
              >{{ t(`linkedRecords.status.${r.badge}`) }}</Badge
            >
            {{ ' '
            }}<Badge
              v-if="r.change"
              size="compact"
              variant="warning"
              class="ml-1"
              data-test="related-change"
              >{{ t(`linkedRecords.change.${r.change}`) }}</Badge
            >
            {{ ' '
            }}<!-- Below 640 px: the row's second line. -->
            <span
              v-if="meta(r)"
              class="related-meta"
              data-test="related-meta"
              >{{ meta(r) }}</span
            >
          </td>
          <td v-if="!compact" class="related-wide whitespace-nowrap">
            {{ r.date ? day(r.date) : '' }}
          </td>
          <td v-if="anyDetail" class="related-wide wrap-anywhere">
            {{ r.detail ?? '' }}
          </td>
          <td
            class="related-wide num"
            :class="wholePayment(r) ? '' : 'whitespace-nowrap'"
            data-test="related-amount"
          >
            <!-- Task ac1 (issue 245): with a write-off, what moved comes first. -->
            <PaymentMoney
              v-if="wholePayment(r)"
              :payment="wholePayment(r)!"
              :currency="null"
            />
            <template v-else-if="r.amount && r.amount.kind === 'total'"
              ><span class="text-text-muted">{{
                t('linkedRecords.totalWord')
              }}</span>
              {{ amtNamed(r.amount.value, r.amount.currency) }}</template
            >
            <template v-else-if="r.amount">{{
              amt(r.amount.value, r.amount.currency)
            }}</template>
          </td>
          <td
            v-if="approval"
            class="related-signed text-xs whitespace-nowrap"
            data-test="related-signed"
          >
            <span v-if="r.signed" class="text-status-success-fg">{{
              t('linkedRecords.signed')
            }}</span>
            <span v-else class="text-text-muted">{{
              t('linkedRecords.notSigned')
            }}</span>
          </td>
        </tr>
      </tbody>
    </table>
    <slot />
  </section>
</template>

<style>
.related-tbl th {
  text-align: left;
  font-weight: 500;
  color: var(--color-text-muted);
  padding: 0.25rem 0.5rem 0.25rem 0;
}
.related-tbl th.num {
  text-align: right;
}
.related-tbl td {
  padding: 0.375rem 0.5rem 0.375rem 0;
  border-top: 1px solid var(--color-border);
  vertical-align: top;
}
.related-meta {
  display: none;
}
/* Below 640 px: two lines per row, relation and record, then date · party ·
   amount (Product/UX A). */
@media (max-width: 639px) {
  .related-head {
    display: none;
  }
  .related-tbl tr {
    display: block;
    border-top: 1px solid var(--color-border);
    padding: 0.375rem 0;
  }
  .related-tbl td {
    display: inline;
    border: 0;
    padding: 0 0.375rem 0 0;
  }
  .related-tbl td.related-wide {
    display: none;
  }
  .related-meta {
    display: block;
    color: var(--color-text-muted);
  }
  /* Product/UX S4-2 (screens round): its own line, flush with the lines
     above it (inline, it followed the cell's spacing). */
  .related-tbl td.related-signed {
    display: block;
    padding: 0;
  }
}
</style>
