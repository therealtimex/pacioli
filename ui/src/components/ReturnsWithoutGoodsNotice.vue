<script setup lang="ts">
/**
 * Issue 468, Month end: returns at the till whose goods never came into stock
 * (agent-tools/till/returnsWithoutGoods.ts). The stock may have been corrected
 * since, which only the shop knows, so it asks first, and stops nothing.
 */
import { computed } from 'vue';
import { day, num } from '../lib/format';
import type { ReturnsWithoutGoodsList } from '../lib/periodClose';
import { t } from '../lib/session';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ list: ReturnsWithoutGoodsList }>();
const goods = computed(() => props.list.returns.flatMap((r) => r.goods));
const lines = computed(() =>
  props.list.returns.map((r) => ({
    text: [
      t('close.noGoods.line', {
        name: r.name,
        date: day(r.date),
        sale: r.returnAgainst,
        goods: r.goods
          .map((g) =>
            t(`close.noGoods.${g.serial ? 'serial' : 'goods'}`, {
              quantity: num(g.missing),
              item: g.item,
            })
          )
          .join('; '),
      }),
      r.entered?.length
        ? t('close.noGoods.entered', {
            names: r.entered
              .map((e) => `${e.name} (${day(e.date)})`)
              .join(', '),
          })
        : '',
    ]
      .filter(Boolean)
      .join(' '),
    documents: [
      { schemaName: 'SalesInvoice', name: r.name },
      { schemaName: 'SalesInvoice', name: r.returnAgainst },
      ...(r.entered ?? []).map((e) => ({
        schemaName: 'StockMovement',
        name: e.name,
      })),
    ],
  }))
);
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.noGoods.title', { count: String(list.count) })"
    data-test="returns-without-goods"
  >
    <p v-if="lines.length === 1" class="break-words">
      <LinkedText v-bind="lines[0]" />
    </p>
    <FirstFive v-else :items="lines">
      <template #default="{ item }"><LinkedText v-bind="item" /></template>
    </FirstFive>
    <p class="mt-2">{{ t('close.noGoods.what') }}</p>
    <p class="mt-2">{{ t('close.noGoods.ask') }}</p>
    <p v-if="goods.some((g) => !g.serial)" class="mt-2">
      {{ t('close.noGoods.next') }}
    </p>
    <p v-if="goods.some((g) => g.serial)" class="mt-2">
      {{ t('close.noGoods.nextSerial') }}
    </p>
  </Notice>
</template>
