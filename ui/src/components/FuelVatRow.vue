<script setup lang="ts">
/**
 * Issue 462: what has no VAT declared in a Vietnamese company, as fuel had up
 * to 31/12/2026: a row of its own in Settings' Tax group, after the 8% rate's
 * (Product/UX), read only. Pacioli can't know which goods are fuel, so it
 * asks; what to do stands above the lists, which can be long.
 */
import { computed } from 'vue';
import type { VatCutSettings } from '../lib/api';
import { day } from '../lib/format';
import { t } from '../lib/session';
import NamedLists from './NamedLists.vue';
import SettingsRow from './ui/SettingsRow.vue';

const props = defineProps<{
  value: NonNullable<VatCutSettings['notDeclared']>;
}>();

const date = computed(() => day(props.value.through));
const next = computed(() => {
  const { onRevenue, ended } = props.value;
  return t(
    onRevenue
      ? 'fuelVatRow.onRevenue'
      : ended
      ? 'fuelVatRow.nextEnded'
      : 'fuelVatRow.next',
    { date: date.value }
  );
});
/** The row in which the owner says how the company pays VAT. */
const saidIn = computed(() =>
  t(
    props.value.vatUnknown === 'microTaxGroup'
      ? 'settings.microGroup.title'
      : 'vatMethodRow.title'
  )
);
const lists = computed(() =>
  (['items', 'itemGroups', 'recurring', 'orders', 'quotes', 'drafts'] as const)
    .map((key) => ({ key, names: props.value[key].map((x) => x.name) }))
    .filter((l) => l.names.length)
    .map((l) => ({
      ...l,
      label: t(
        l.key === 'drafts' || l.key === 'itemGroups'
          ? `fuelVatRow.${l.key}`
          : `vatCutRow.list.${l.key}`,
        { n: String(l.names.length), date: date.value }
      ),
    }))
);
</script>

<template>
  <SettingsRow
    kind="open"
    id-base="fuel-vat"
    :label="t('fuelVatRow.title')"
    :value="
      t(value.ended ? 'fuelVatRow.ended' : 'fuelVatRow.ends', {
        date,
        basis: value.basis,
      })
    "
    data-row="fuel-vat"
    data-test="fuel-vat-row"
  >
    <template #body>
      <p
        v-if="value.vatUnknown"
        class="text-sm font-medium"
        data-test="fuel-vat-unknown"
      >
        {{ t('fuelVatRow.unknown', { row: saidIn }) }}
      </p>
      <p class="text-sm font-medium" data-test="fuel-vat-next">{{ next }}</p>
      <p
        v-if="value.lowerRate && !value.onRevenue"
        class="text-sm"
        data-test="fuel-vat-lower-rate"
      >
        {{ t('fuelVatRow.lowerRate') }}
      </p>
      <p class="text-sm">{{ t('fuelVatRow.these') }}</p>
      <NamedLists :lists="lists" id-base="fuel-vat" />
    </template>
  </SettingsRow>
</template>
