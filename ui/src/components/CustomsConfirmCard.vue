<script setup lang="ts">
/**
 * Issue 403 (Vietnam): customs papers on their approval. What is signed is the
 * paper as the agent entered it, so a person compares it here with the
 * declaration and the slips themselves. They post nothing: the entries that
 * they name are approved by themselves, and are linked with their state.
 */
import { computed } from 'vue';
import type { CustomsApprovalFacts } from '../../../agent-tools/viewTypes';
import type { Approval } from '../lib/view';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import CustomsGoodsTable from './CustomsGoodsTable.vue';
import Alert from './ui/Alert.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ approval: Approval }>();
const c = computed(() => props.approval.customs as CustomsApprovalFacts);
const cancel = computed(() => props.approval.action === 'cancel');
const VND = 'VND';
/** Not on the paper, which isn't 0. */
const money = (v: string | undefined) => (v ? amt(v, VND) : '—');
const goods = computed(() => c.value.goods ?? []);
const slips = computed(
  () => c.value.slips ?? (c.value.slip ? [c.value.slip] : [])
);
const statusOf = (name: string) =>
  c.value.entries.find((e) => e.name === name)?.status ?? 'missing';
const title = computed(() =>
  t(
    c.value.slip
      ? 'customsApproval.titleSlip'
      : c.value.goods
      ? 'customsApproval.titleDeclaration'
      : 'customsApproval.titleBooking',
    { no: c.value.declarationNo }
  )
);
const consequence = computed(() =>
  t(
    cancel.value
      ? 'customsApproval.consequenceCancel'
      : slips.value.length
      ? 'customsApproval.consequence'
      : c.value.goods && c.value.vat !== '0'
      ? 'customsApproval.consequenceNoSlip'
      : c.value.goods
      ? 'customsApproval.consequenceFree'
      : 'customsApproval.consequenceBooking'
  )
);
/** With slips that pay less than the declaration has. */
const unpaid = computed(() =>
  c.value.goods && slips.value.length && c.value.vat
    ? BigInt(c.value.vat) - BigInt(c.value.vatPaid)
    : BigInt(0)
);
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-4" data-test="customs-card">
    <div class="space-y-1">
      <h2 class="font-semibold text-lg break-words" data-test="customs-title">
        {{ title }}
      </h2>
      <p v-if="c.party" class="break-words" data-test="customs-head">
        <span class="font-medium">{{ c.party }}</span> ·
        <span class="tnum">{{
          t('customsApproval.registered', { date: day(c.date ?? '') })
        }}</span>
      </p>
    </div>
    <p data-test="customs-consequence">{{ consequence }}</p>
    <p v-if="!cancel" class="text-text-muted" data-test="customs-compare">
      {{ t('customsApproval.compare') }}
    </p>

    <section v-if="goods.length" class="space-y-2">
      <h3 class="font-semibold">{{ t('customsApproval.goods') }}</h3>
      <CustomsGoodsTable :goods="goods" />
      <p class="font-semibold tnum" data-test="customs-vat">
        {{ t('customsApproval.vatTotal', { amount: money(c.vat) }) }}
      </p>
    </section>

    <section v-if="!c.slip" class="space-y-1">
      <h3 class="font-semibold">{{ t('customsApproval.entry') }}</h3>
      <p data-test="customs-entry">
        <template v-if="c.entry">
          <router-link
            class="link"
            :to="{
              name: 'document',
              params: { schemaName: 'JournalEntry', name: c.entry },
            }"
            >{{ c.entry }}</router-link
          >
          · {{ t(`customsApproval.state.${statusOf(c.entry)}`) }}
        </template>
        <template v-else>{{ t('customsApproval.noEntry') }}</template>
      </p>
    </section>

    <section v-if="slips.length || goods.length" class="space-y-2">
      <h3 class="font-semibold">{{ t('customsApproval.slips') }}</h3>
      <p v-if="!slips.length" data-test="customs-no-slips">
        {{ t('customsApproval.noSlips') }}
      </p>
      <div v-else class="overflow-x-auto">
        <table
          class="tbl tbl-cards tbl-cards-wide"
          role="table"
          data-test="customs-slips"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('customsApproval.col.slip') }}</th>
              <th role="columnheader">{{ t('customsApproval.col.day') }}</th>
              <th role="columnheader" class="num">
                {{ t('customsApproval.col.vatPaid') }}
              </th>
              <th role="columnheader" class="num">
                {{ t('customsApproval.col.duty') }}
              </th>
              <th role="columnheader" class="num">
                {{ t('customsApproval.col.otherTaxes') }}
              </th>
              <th role="columnheader">
                {{ t('customsApproval.col.paidBy') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="s in slips"
              :key="s.slipNo"
              role="row"
              data-test="customs-slip-row"
            >
              <td role="cell" class="wrap-anywhere font-medium">
                {{ s.slipNo }}
              </td>
              <td
                role="cell"
                class="tnum"
                :data-label="t('customsApproval.col.day')"
              >
                {{ day(s.date) }}
              </td>
              <td
                role="cell"
                class="num"
                :data-label="t('customsApproval.col.vatPaid')"
              >
                {{ money(s.vat) }}
              </td>
              <td
                role="cell"
                class="num"
                :data-label="t('customsApproval.col.duty')"
              >
                {{ money(s.duty) }}
              </td>
              <td
                role="cell"
                class="num"
                :data-label="t('customsApproval.col.otherTaxes')"
              >
                {{ money(s.otherTaxes) }}
              </td>
              <td role="cell" :data-label="t('customsApproval.col.paidBy')">
                <router-link
                  class="link"
                  :to="{
                    name: 'document',
                    params: { schemaName: 'JournalEntry', name: s.paidBy },
                  }"
                  >{{ s.paidBy }}</router-link
                >
                · {{ t(`customsApproval.state.${statusOf(s.paidBy)}`) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="unpaid > 0" data-test="customs-unpaid">
        {{ t('customsApproval.unpaid', { amount: money(String(unpaid)) }) }}
      </p>
    </section>

    <Alert tone="info" data-test="customs-posts-nothing">{{
      t(
        cancel
          ? 'customsApproval.postsNothingCancel'
          : 'customsApproval.postsNothing'
      )
    }}</Alert>
  </Card>
</template>
