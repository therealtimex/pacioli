<script setup lang="ts">
import { computed } from 'vue';
import { amt, day } from '../lib/format';
import { t } from '../lib/session';
import { accountCode } from '../lib/vatReturn';
import type { CitLedger } from '../lib/citVnd';
import type { TaxLedgerRow } from '../lib/pitReturn';
import { citRowNotes } from '../lib/citQuarters';
import Card from './ui/Card.vue';
import Badge from './ui/Badge.vue';
const props = defineProps<{ ledger: CitLedger; currency: string }>();
const rows = computed(() => [
  ['opening', '', props.ledger.opening],
  ['setAside', '+', props.ledger.setAside],
  ...(Number(props.ledger.fctWithheld)
    ? [['fctWithheld', '+', props.ledger.fctWithheld!]]
    : []),
  ['paidInYear', '−', props.ledger.paidInYear],
  ...(Number(props.ledger.fctPaidInYear)
    ? [['fctPaidInYear', '−', props.ledger.fctPaidInYear!]]
    : []),
  ['closing', '=', props.ledger.closing],
]);
const lists = computed(() =>
  [
    { key: 'entries', rows: props.ledger.entries },
    { key: 'payments', rows: props.ledger.payments },
    { key: 'fctWithheld', rows: props.ledger.fct?.withheld ?? [] },
    { key: 'fctPaidInYear', rows: props.ledger.fct?.payments ?? [] },
    { key: 'differences', rows: props.ledger.differences },
  ].filter((l) => l.rows.length)
);
const notesOf = (d: TaxLedgerRow) =>
  citRowNotes(d, t, (v) => `${amt(v, props.currency)} ${props.currency}`, day);
</script>
<template>
  <section class="space-y-2" data-test="cit-ledger-check">
    <div class="flex flex-wrap items-center gap-2">
      <h2 class="text-lg font-semibold">
        {{
          t('citVnd.ledgerTitle', {
            account: accountCode(ledger.account),
            currency,
          })
        }}
      </h2>
      <Badge :variant="ledger.ties ? 'success' : 'warning'">{{
        t(ledger.ties ? 'vatReturn.ties' : 'vatReturn.differs')
      }}</Badge>
    </div>
    <Card as="div">
      <table
        class="tbl tbl-statement"
        :aria-label="
          t('citVnd.ledgerTitle', {
            account: accountCode(ledger.account),
            currency,
          })
        "
      >
        <tbody>
          <tr
            v-for="[key, sign, value] in rows"
            :key="key"
            :class="{ 'font-semibold': key === 'closing' }"
            :data-row="key"
          >
            <th scope="row" class="th-row">
              {{ sign }} {{ t(`citVnd.ledger.${key}`) }}
            </th>
            <td class="text-right whitespace-nowrap">
              {{ amt(value, currency) }} {{ currency }}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
    <div v-for="list in lists" :key="list.key" class="space-y-1">
      <h3 class="font-semibold">{{ t(`citVnd.ledger.${list.key}`) }}</h3>
      <ul class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <li
          v-for="(d, i) in list.rows"
          :key="`${d.schemaName}/${d.name}/${i}`"
          class="max-w-full"
        >
          <router-link
            class="link whitespace-nowrap"
            :to="{
              name: 'document',
              params: { schemaName: d.schemaName, name: d.name },
            }"
            >{{ d.name }}</router-link
          >
          · {{ day(d.date) }} ·
          <span class="whitespace-nowrap"
            >{{ amt(d.amount, currency) }} {{ currency }}</span
          >
          <template v-for="w in notesOf(d)" :key="w"> · {{ w }}</template>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.tbl th.th-row {
  font-weight: inherit;
}
</style>
