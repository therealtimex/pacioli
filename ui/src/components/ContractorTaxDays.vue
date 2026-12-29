<script setup lang="ts">
/**
 * Issue 226: when the VAT withheld for foreign contractors was paid to the
 * State. On which return it is deducted is the accountant's to say: named here,
 * and in no figure. Loud only where the books have no payment of it.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import { t } from '../lib/session';
import type { ContractorTaxDays } from '../lib/vatReturn';
import { taxDayNotes, taxUnpaidWords } from '../lib/vatReturnNotices';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ days: ContractorTaxDays; currency: string }>();
const unpaid = computed(() =>
  taxUnpaidWords(props.days, t, (v) => amt(v, props.currency))
);
const notes = computed(() =>
  taxDayNotes(props.days, t, (v) => amt(v, props.currency))
);
</script>

<template>
  <Notice
    v-if="unpaid"
    level="attention"
    data-test="vat-return-contractor-tax-unpaid"
    >{{ unpaid }}</Notice
  >
  <Notice
    v-for="n in notes"
    :key="n.key"
    level="note"
    :data-test="`vat-return-contractor-tax-${n.key}`"
  >
    <LinkedText :text="n.text" :documents="n.documents" />
  </Notice>
</template>
