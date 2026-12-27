<script setup lang="ts">
/**
 * Issue 245: a write-off that goes onto cash, or onto what a customer or a
 * supplier owes, so that account is wrong by it. Directly above the decision
 * on an approval or a batch, and on the draft's own page. It never refuses.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import { session, t } from '../lib/session';
import type { WriteOffOnto } from '../lib/view';
import { writeOffOntoWords } from '../lib/writeOffOnto';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** `name` in a batch: the payment. */
  writeOffs: { name?: string; writeOffOnto: WriteOffOnto }[];
}>();
const currency = computed(() => session.company?.currency ?? null);
const named = computed(() => props.writeOffs.filter((w) => w.name));
</script>

<template>
  <Notice
    v-if="writeOffs.length"
    level="attention"
    :title="t('writeOffOnto.title')"
    data-test="write-off-onto"
  >
    <p
      v-for="(line, k) in writeOffOntoWords(
        writeOffs.map((w) => w.writeOffOnto),
        currency,
        t
      )"
      :key="k"
      class="break-words"
    >
      {{ line }}
    </p>
    <FirstFive v-if="named.length" :items="named" class="mt-1">
      <template #default="{ item }">
        <LinkedText
          :text="`${item.name}: ${amt(item.writeOffOnto.amount, currency)}`"
          :documents="[{ schemaName: 'Payment', name: item.name ?? '' }]"
        />
      </template>
    </FirstFive>
  </Notice>
</template>
