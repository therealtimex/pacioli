<script setup lang="ts">
/**
 * Month end: posted invoices and bills in another currency at an exchange
 * rate of 1 (agent-tools/ratesOfOne.ts), and what not to do before they are
 * put right. Right only for two currencies of the same value, so it says so
 * and stops nothing.
 */
import { computed } from 'vue';
import { amt, day } from '../lib/format';
import type { PeriodCloseCheck } from '../lib/periodClose';
import { t } from '../lib/session';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

type RatesOfOne = NonNullable<PeriodCloseCheck['ratesOfOne']>;
const props = defineProps<{ list: RatesOfOne; currency: string }>();
const lines = computed(() =>
  props.list.documents.map((one) => ({
    text: t(`close.ratesOfOne.${Number(one.owed) ? 'owed' : 'settled'}`, {
      name: one.name,
      party: one.party,
      date: day(one.date),
      total: `${amt(one.total, one.currency)} ${one.currency}`,
      owed: `${amt(one.owed, one.currency)} ${one.currency}`,
      books: `${amt(one.total, props.currency)} ${props.currency}`,
    }),
    documents: [{ schemaName: one.schemaName, name: one.name }],
  }))
);
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.ratesOfOne.title', { count: String(list.count) })"
    data-test="rates-of-one"
  >
    <p v-if="lines.length === 1" class="break-words">
      <LinkedText v-bind="lines[0]" />
    </p>
    <FirstFive v-else :items="lines">
      <template #default="{ item }"><LinkedText v-bind="item" /></template>
    </FirstFive>
    <p class="mt-2">{{ t('close.ratesOfOne.right') }}</p>
    <p class="mt-2">{{ t('close.ratesOfOne.next') }}</p>
  </Notice>
</template>
