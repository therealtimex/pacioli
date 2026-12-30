<script setup lang="ts">
/**
 * #69 D1 (ui r124): an invoice's payments and credits, from the document
 * view (lib/settlements). Each posted row with its date, document, how and
 * amount; then Still owed, with the due date and days overdue; then each
 * draft not posted yet, with its approval's state and a link to it (lead
 * r129: waitingState).
 *
 * A credit note lists its refunds, after what it took off its original,
 * and what it still owes back.
 */
import { computed } from 'vue';
import {
  reviewKey,
  settlementKindKey,
  waitingState,
  type Settlements,
} from '../lib/settlements';
import { t, tn } from '../lib/session';
import { documentTypeName } from '../lib/docTypes';
import { amt, day } from '../lib/format';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import OpenAmountsInDoubtNotice from './OpenAmountsInDoubtNotice.vue';
import StatusBadge from './StatusBadge.vue';
import TiedBy from './TiedBy.vue';

const props = defineProps<{
  s: Settlements;
  /** The invoice's schema (a credit note's original is of the same). */
  schemaName: string;
  /** Issue 253: a person can draft a payment of it; needs its `name`. */
  canPay?: boolean;
  name?: string;
}>();

/** Another one is said as such while a draft waits. */
const payKey = computed(() =>
  props.s.waiting.length
    ? 'payForm.another'
    : props.schemaName === 'SalesInvoice'
    ? 'payForm.in.title'
    : 'payForm.out.title'
);
const kindWords = (kind: string) => {
  const k = settlementKindKey(kind);
  return k ? t(k) : kind;
};
/** A row's document in words: a credit note is named as one. */
const typeName = (schemaName: string | null, kind: string) =>
  schemaName
    ? documentTypeName(t, schemaName, { isReturn: kind === 'creditNote' })
    : '';
/**
 * Still owed, in the company currency; a foreign invoice adds what it is
 * in its own ("108.00 · 100.00 EUR").
 */
const owed = computed(() => {
  const { stillOwed, foreignOwed, foreignCurrency } = props.s;
  if (stillOwed === null) return '';
  return foreignCurrency && foreignOwed !== null
    ? `${amt(stillOwed)} · ${amt(foreignOwed, foreignCurrency)} ${foreignCurrency}`
    : amt(stillOwed);
});
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-3" data-test="doc-payments">
    <h2 class="font-semibold text-lg">
      {{ t(s.isCreditNote ? 'settle.titleNote' : 'settle.title') }}
    </h2>

    <p v-if="s.creditNote" class="text-sm" data-test="doc-applied">
      {{ t('settle.applied', { amount: amt(s.creditNote.applied) }) }}{{ ' '
      }}<router-link
        :to="{
          name: 'document',
          params: {
            schemaName,
            name: s.creditNote.original,
          },
        }"
        class="link id"
        >{{ s.creditNote.original }}</router-link
      >
    </p>

    <p
      v-if="!s.rows.length"
      class="text-text-muted"
      data-test="doc-payments-none"
    >
      {{ t(s.isCreditNote ? 'settle.noneNote' : 'settle.none') }}
    </p>
    <div v-else class="overflow-x-auto">
      <table class="tbl tbl-cards" role="table" data-test="doc-payments-rows">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('settle.col.date') }}</th>
            <th role="columnheader">{{ t('settle.col.document') }}</th>
            <th role="columnheader">{{ t('settle.col.how') }}</th>
            <th class="num" role="columnheader">
              {{ t('settle.col.amount') }}
            </th>
            <th v-if="s.foreignCurrency" class="num" role="columnheader">
              {{ t('settle.col.inCurrency', { currency: s.foreignCurrency }) }}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="(r, i) in s.rows"
            :key="`${r.kind} ${r.name} ${i}`"
            role="row"
            data-test="doc-payment"
            :data-kind="r.kind"
          >
            <td class="whitespace-nowrap" role="cell">{{ day(r.date) }}</td>
            <td
              class="cell-doc"
              :class="{ 'cell-none': !(r.schemaName && r.name) }"
              role="cell"
              :data-label="t('settle.col.document')"
            >
              <router-link
                v-if="r.schemaName && r.name"
                :to="{
                  name: 'document',
                  params: { schemaName: r.schemaName, name: r.name },
                }"
                class="link"
                data-test="doc-payment-link"
                >{{ typeName(r.schemaName, r.kind) }}
                <span class="id">{{ r.name }}</span></router-link
              >
              <TiedBy v-if="r.tiedBy" :name="r.tiedBy" />
            </td>
            <td
              class="cell-remark"
              role="cell"
              :data-label="t('settle.col.how')"
            >
              {{ kindWords(r.kind)
              }}<template v-if="r.method"> · {{ r.method }}</template>
            </td>
            <td class="num" role="cell" :data-label="t('settle.col.amount')">
              {{ amt(r.amount) }}
            </td>
            <td
              v-if="s.foreignCurrency"
              class="num"
              role="cell"
              :data-label="
                t('settle.col.inCurrency', { currency: s.foreignCurrency })
              "
            >
              {{
                r.foreignAmount === undefined
                  ? ''
                  : amt(r.foreignAmount, s.foreignCurrency)
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p
      v-if="s.stillOwed !== null"
      class="flex flex-wrap items-center gap-x-4 gap-y-1"
      data-test="doc-still-owed"
    >
      <strong
        >{{ t(s.isCreditNote ? 'settle.owedBack' : 'settle.owed') }}:
        <span class="num" data-test="doc-still-owed-amount">{{
          owed
        }}</span></strong
      >
      <span v-if="s.dueDate && !s.isCreditNote" data-test="doc-due">{{
        t('settle.due', { date: day(s.dueDate) })
      }}</span>
      <Badge v-if="s.daysOverdue" variant="danger" data-test="doc-overdue">{{
        tn('settle.overdue', s.daysOverdue)
      }}</Badge>
    </p>
    <Button
      v-if="canPay && name"
      :to="{ name: 'new-payment', params: { schemaName, name } }"
      variant="outline"
      data-test="doc-pay"
      >{{ t(payKey) }}</Button
    >
    <Alert v-if="s.owedTies === false" tone="warn" data-test="doc-no-tie">{{
      t('settle.noTie')
    }}</Alert>
    <OpenAmountsInDoubtNotice :doubt="s.inDoubt" />

    <ul
      v-if="s.waiting.length"
      class="divide-y divide-border-subtle border-t border-border-subtle"
      data-test="doc-waiting"
    >
      <li
        v-for="w in s.waiting"
        :key="w.name"
        class="py-2 flex flex-wrap items-center gap-x-3 gap-y-1"
        data-test="doc-waiting-row"
      >
        <span class="text-text-muted">{{ t('settle.waiting') }}</span>
        <router-link
          :to="{
            name: 'document',
            params: { schemaName: w.schemaName, name: w.name },
          }"
          class="link"
          >{{ typeName(w.schemaName, w.kind) }}
          <span class="id">{{ w.name }}</span></router-link
        >
        <span v-if="w.date" class="whitespace-nowrap">{{ day(w.date) }}</span>
        <span class="num whitespace-nowrap font-medium">{{
          amt(w.amount)
        }}</span>
        <span
          v-if="s.foreignCurrency && w.foreignAmount !== undefined"
          class="num whitespace-nowrap text-text-muted"
          >{{ amt(w.foreignAmount, s.foreignCurrency) }}
          {{ s.foreignCurrency }}</span
        >
        <span
          v-if="waitingState(w).key"
          class="text-sm"
          :class="w.approval ? '' : 'text-text-muted'"
          data-test="doc-waiting-state"
          :data-state="w.approval?.status ?? 'none'"
          >{{ t(waitingState(w).key!) }}</span
        >
        <StatusBadge
          v-else-if="w.approval"
          :status="w.approval.status"
          data-test="doc-waiting-state"
          :data-state="w.approval.status"
        />
        <Button
          v-if="w.approval && waitingState(w).link"
          :to="{ name: 'detail', params: { id: w.approval.id } }"
          variant="outline"
          size="sm"
          :data-test="
            waitingState(w).link === 'review'
              ? 'doc-waiting-review'
              : 'doc-waiting-see'
          "
          >{{
            t(
              waitingState(w).link === 'review'
                ? reviewKey(w.kind)
                : 'settle.seeApproval'
            )
          }}</Button
        >
      </li>
    </ul>
  </Card>
</template>
