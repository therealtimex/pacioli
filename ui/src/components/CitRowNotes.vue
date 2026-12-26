<script setup lang="ts">
/**
 * Issue 400: what is said after an entry in the ledger check of corporate tax:
 * why it isn't counted, and what came back of it. The entry that brought the
 * money back is a link; so is the way to the owner's choice, where the reason
 * asks for it (Product/UX).
 */
import { computed } from 'vue';
import { day } from '../lib/format';
import { t } from '../lib/session';
import { citRowNotes } from '../lib/citQuarters';
import type { TaxLedgerRow } from '../lib/pitReturn';
import LinkedText from './LinkedText.vue';

const props = defineProps<{
  row: TaxLedgerRow;
  money: (v: string) => string;
  /** The page has the section to choose in; else the year to open it for. */
  choose?: 'here' | number;
}>();
const emit = defineEmits<{ (e: 'choose-payments'): void }>();
const notes = computed(() => citRowNotes(props.row, t, props.money, day));
const documents = computed(() =>
  (props.row.takenBack ?? []).map((x) => ({
    schemaName: 'JournalEntry',
    name: x.name,
  }))
);
const asks = computed(
  () => props.row.reason === 'contractors' && props.choose !== undefined
);
</script>

<template>
  <span
    ><template v-for="w in notes" :key="w">
      · <LinkedText :text="w" :documents="documents" /></template
    ><template v-if="asks"
      >{{ ' '
      }}<a
        v-if="choose === 'here'"
        href="#fct-payments"
        class="link cit-quarters-no-print cit-return-no-print"
        data-test="cit-row-choose"
        @click.prevent="emit('choose-payments')"
        >{{ t('fct.choosePayments') }}</a
      ><router-link
        v-else
        :to="{
          path: '/cit-quarters',
          query: { year: String(choose) },
          hash: '#fct-payments',
        }"
        class="link cit-quarters-no-print cit-return-no-print"
        data-test="cit-row-choose"
        >{{ t('fct.choosePaymentsThere') }}</router-link
      ></template
    ></span
  >
</template>
