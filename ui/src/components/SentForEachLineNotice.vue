<script setup lang="ts">
/**
 * Issue 464, Month end: returns at the till whose quantity was sent for each
 * line of the same item (agent-tools/till/sentForEachLine.ts). Only the shop
 * knows whether that was too much, so it asks, and stops nothing.
 */
import { computed } from 'vue';
import { amt, day, num } from '../lib/format';
import type { SentForEachLineList } from '../lib/periodClose';
import { t } from '../lib/session';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ list: SentForEachLineList; currency: string }>();
const lines = computed(() =>
  props.list.returns.map((r) => ({
    text: t(`close.eachLine.${r.posted ? 'posted' : 'open'}`, {
      name: r.name,
      date: day(r.date),
      sale: r.returnAgainst,
      goods: r.goods
        .map((g) =>
          t('close.eachLine.goods', {
            item: g.item,
            typed: num(g.typed),
            recorded: num(g.recorded),
          })
        )
        .join('; '),
      total: `${amt(r.total, props.currency)} ${props.currency}`,
      session: r.session,
    }),
    documents: [
      { schemaName: 'SalesInvoice', name: r.name },
      { schemaName: 'SalesInvoice', name: r.returnAgainst },
      { schemaName: 'TillSession', name: r.session },
    ],
  }))
);
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.eachLine.title', { count: String(list.count) })"
    data-test="sent-for-each-line"
  >
    <p v-if="lines.length === 1" class="break-words">
      <LinkedText v-bind="lines[0]" />
    </p>
    <FirstFive v-else :items="lines">
      <template #default="{ item }"><LinkedText v-bind="item" /></template>
    </FirstFive>
    <p class="mt-2">{{ t('close.eachLine.compare') }}</p>
    <p class="mt-2">{{ t('close.eachLine.next') }}</p>
    <p v-if="list.returns.some((r) => !r.posted)" class="mt-2">
      {{ t('close.eachLine.nextOpen') }}
    </p>
    <p class="mt-2">{{ t('close.eachLine.nextPosted') }}</p>
  </Notice>
</template>
