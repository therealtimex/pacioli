<script setup lang="ts">
/**
 * Issue 133 (Product/UX): the invoices a notice is about, linked. More than
 * five: the first five, and a control that shows them all with their date and
 * party, and folds them again.
 */
import { computed, ref } from 'vue';
import { day } from '../lib/format';
import { t } from '../lib/session';

const FIRST = 5;
const props = defineProps<{
  invoices: {
    schemaName: string;
    name: string;
    date?: string;
    party?: string;
  }[];
}>();
const open = ref(false);
const long = computed(() => props.invoices.length > FIRST);
const to = ({ schemaName, name }: { schemaName: string; name: string }) => ({
  name: 'document',
  params: { schemaName, name },
});
</script>

<template>
  <div data-test="invoice-names">
    <p v-if="!open" class="flex flex-wrap gap-x-3 gap-y-1">
      <router-link
        v-for="i in invoices.slice(0, FIRST)"
        :key="i.name"
        :to="to(i)"
        class="link wrap-anywhere"
        data-test="invoice-name"
        >{{ i.name }}</router-link
      >
    </p>
    <button
      v-if="long"
      type="button"
      class="link"
      :aria-expanded="open"
      data-test="invoice-names-toggle"
      @click="open = !open"
    >
      {{
        open
          ? t('invoiceNames.hide')
          : t('invoiceNames.showAll', { count: String(invoices.length) })
      }}
    </button>
    <ul v-if="open" class="list-disc space-y-1 pl-5">
      <li
        v-for="i in invoices"
        :key="i.name"
        class="wrap-anywhere"
        data-test="invoice-names-row"
      >
        <router-link :to="to(i)" class="link">{{ i.name }}</router-link>
        {{ [i.date ? day(i.date) : '', i.party].filter(Boolean).join(' · ') }}
      </li>
    </ul>
  </div>
</template>
