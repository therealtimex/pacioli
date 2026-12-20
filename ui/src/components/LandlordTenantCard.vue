<script setup lang="ts">
/**
 * issue 139 (task hh5, Product/UX hh5 ask 1 Q2): card 3 of the Landlord
 * page, right after the appendix: the leases whose organization tenant
 * files and pays the tax for the landlord (Decree 68/2026 Art. 8(3)(đ)), in
 * the period, with the note on why they aren't on the return. Their rent
 * still counts toward the 1 billion; each deducts its contract's amount.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import { amt } from '../lib/format';
import { wordsIn } from '../lib/household';
import type { LandlordTax } from '../lib/landlord';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  tax: LandlordTax;
  periodName: string;
  /**
   * Task ga9 (Product/UX ga9 answer 1 §5): the page's reread after a saved
   * choice failed, so these figures (they follow that choice) are held
   * back: the heading stays, with one line saying why, until it reads.
   */
  withheld?: boolean;
}>();
const money = (v: string) => amt(v, 'VND');
const note = computed(
  () => props.tax.notes.find((n) => n.key === 'tenantFiles') ?? null
);
const COLS = [
  ['periodRent', 'landlord.tenant.rent'],
  ['allowanceUsed', 'landlord.tenant.allowance'],
  ['tenantVat', 'landlord.tenant.vat'],
  ['tenantPit', 'landlord.tenant.pit'],
] as const;
</script>

<template>
  <Card class="p-4 space-y-3" data-test="landlord-tenant-filed">
    <h2 class="text-lg font-semibold">
      {{ t('landlord.tenantTitle', { period: periodName }) }}
    </h2>
    <p
      v-if="withheld"
      class="text-sm text-text-muted"
      data-test="landlord-withheld"
    >
      {{ t('landlord.withheld') }}
    </p>
    <template v-else>
      <Notice v-if="note" level="note" data-test="landlord-tenant-note">{{
        wordsIn(note.words, session.lang)
      }}</Notice>
      <table class="tbl tbl-cards tbl-cards-wide" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('landlord.tenant.lease') }}</th>
            <th
              v-for="[k, key] in COLS"
              :key="k"
              role="columnheader"
              class="num th-wrap"
            >
              {{ t(key) }}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="x in tax.tenantFiled"
            :key="x.lease"
            role="row"
            data-test="landlord-tenant-row"
            :data-lease="x.lease"
          >
            <td role="cell" class="ll-bk-lead">
              <span class="block font-medium">{{ x.address }}</span>
              <span class="block text-sm text-text-muted">{{ x.tenant }}</span>
            </td>
            <td
              v-for="[k, key] in COLS"
              :key="k"
              role="cell"
              class="num ll-fig"
              :data-label="t(key)"
            >
              {{ money(x[k]) }}
            </td>
          </tr>
        </tbody>
      </table>
    </template>
  </Card>
</template>
