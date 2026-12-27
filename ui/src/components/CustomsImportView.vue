<script setup lang="ts">
/**
 * Issue 403 (Vietnam): one customs declaration: where it stands first, with
 * the one step that needs the owner; then its goods, the entry that booked it,
 * and each payment slip with the VAT return that has it.
 */
import { computed } from 'vue';
import { periodName } from '../lib/carLimit';
import {
  importStates,
  importSteps,
  vatOf,
  type ImportRow,
  type ImportSlip,
  type StepState,
} from '../lib/customsImports';
import { amt, day } from '../lib/format';
import { session, t } from '../lib/session';
import CustomsGoodsTable from './CustomsGoodsTable.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ importRow: ImportRow }>();
const money = (n: bigint | string) => `${amt(String(n), 'VND')} đồng`;
const period = (p: string) => periodName(p, session.lang, t);
const states = computed(() => importStates(props.importRow));
const steps = computed(() => importSteps(props.importRow));
const BADGE: Record<StepState, 'success' | 'warning' | 'info' | 'outline'> = {
  done: 'success',
  you: 'warning',
  part: 'info',
  waits: 'outline',
};
const unpaid = computed(
  () =>
    vatOf(props.importRow.goods) -
    vatOf(props.importRow.slips.filter((s) => s.status === 'approved'))
);
/** The return that has to say something, for the owner's one next step. */
const asking = computed(
  () =>
    props.importRow.returns.find((r) => r.state === 'asks' || r.state === 'unsaid')
      ?.onReturn
);
const placeOf = (s: ImportSlip) => {
  const r = props.importRow.returns.find((x) => x.slipNo === s.slipNo);
  if (!r) return null;
  const on = r.onReturn ?? r.period;
  return {
    on,
    words: t(`customs.place.${r.state}`, {
      period: period(on),
      rest: money(r.rest),
    }),
  };
};
const doc = (name: string) => ({
  name: 'document',
  params: { schemaName: 'JournalEntry', name },
});
</script>

<template>
  <div class="space-y-4" data-test="customs-view">
    <Card class="space-y-3 p-4 sm:p-6" data-test="customs-stands">
      <h2 class="font-semibold">{{ t('customs.steps') }}</h2>
      <ul class="space-y-1 text-sm" data-test="customs-states">
        <li v-for="s in states" :key="s">{{ t(`customs.state.${s}`) }}</li>
      </ul>
      <ol
        v-if="importRow.status !== 'cancelled'"
        class="grid gap-2 text-sm sm:grid-cols-4"
      >
        <li
          v-for="s in steps"
          :key="s.step"
          class="
            flex flex-wrap
            items-center
            justify-between
            gap-2
            sm:block sm:space-y-1
          "
          data-test="customs-step"
          :data-step="s.step"
          :data-state="s.state"
        >
          <span class="block">{{ t(`customs.step.${s.step}`) }}</span>
          <Badge :variant="BADGE[s.state]" size="compact">{{
            t(`customs.is.${s.state}`)
          }}</Badge>
        </li>
      </ol>
      <div
        v-if="importRow.openApprovals.length || asking"
        class="flex flex-wrap gap-2"
      >
        <Button
          v-for="a in importRow.openApprovals"
          :key="a.id"
          size="sm"
          :to="{ name: 'detail', params: { id: a.id } }"
          data-test="customs-open-request"
          >{{ t('customs.openRequest') }}</Button
        >
        <Button
          v-if="asking && !importRow.openApprovals.length"
          size="sm"
          :to="{ name: 'vat-return', query: { period: asking } }"
          data-test="customs-open-return"
          >{{ t('customs.openReturn', { period: period(asking) }) }}</Button
        >
      </div>
    </Card>

    <Card class="space-y-2 p-4 sm:p-6">
      <h2 class="font-semibold">{{ t('customsApproval.goods') }}</h2>
      <CustomsGoodsTable :goods="importRow.goods" />
      <p class="font-semibold tnum" data-test="customs-vat">
        {{
          t('customsApproval.vatTotal', {
            amount: money(vatOf(importRow.goods)),
          })
        }}
      </p>
    </Card>

    <Card class="space-y-1 p-4 sm:p-6">
      <h2 class="font-semibold">{{ t('customsApproval.entry') }}</h2>
      <p data-test="customs-entry">
        <router-link
          v-if="importRow.booking"
          class="link"
          :to="doc(importRow.booking.entry)"
          >{{ importRow.booking.entry }}</router-link
        >
        <template v-else>{{ t('customs.noEntry') }}</template>
      </p>
    </Card>

    <Card class="space-y-3 p-4 sm:p-6">
      <h2 class="font-semibold">{{ t('customsApproval.slips') }}</h2>
      <p
        v-if="!importRow.slips.length"
        class="text-sm"
        data-test="customs-no-slip"
      >
        {{ t('customs.noSlip') }}
      </p>
      <ul v-else class="space-y-4 text-sm">
        <li
          v-for="s in importRow.slips"
          :key="s.name"
          class="space-y-1"
          data-test="customs-slip"
        >
          <p class="wrap-anywhere font-medium">
            {{ t('customs.slip', { no: s.slipNo }) }}
          </p>
          <p class="tnum">
            {{
              t('customs.slipPaid', {
                date: day(s.date ?? ''),
                amount: money(s.vat),
              })
            }}
          </p>
          <p>
            {{ t('customsApproval.col.paidBy') }}:
            <router-link class="link" :to="doc(s.paidBy)">{{
              s.paidBy
            }}</router-link>
          </p>
          <p v-if="s.status === 'draft'">{{ t('customs.slipDraft') }}</p>
          <p v-else-if="placeOf(s)" data-test="customs-slip-place">
            {{ placeOf(s)!.words }}
            <router-link
              class="link"
              :to="{
                name: 'vat-return',
                query: { period: placeOf(s)!.on },
              }"
              >{{
                t('customs.openReturn', { period: period(placeOf(s)!.on) })
              }}</router-link
            >
          </p>
        </li>
      </ul>
      <p
        v-if="
          importRow.status === 'approved' &&
          importRow.slips.length &&
          unpaid > 0n
        "
        class="text-sm tnum"
        data-test="customs-unpaid"
      >
        {{ t('customs.unpaid', { amount: money(unpaid) }) }}
      </p>
    </Card>
  </div>
</template>
