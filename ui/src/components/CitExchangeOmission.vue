<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { amt, day } from '../lib/format';
import { t, tn } from '../lib/session';
import type { CitVndSource } from '../lib/citVnd';
import { toUnits, unitsToString } from '../lib/money';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
const props =
  defineProps<{ rows: CitVndSource['excluded']; currency: string }>();
const all = ref(false);
const shown = computed(() =>
  all.value ? props.rows : props.rows.slice(0, 10)
);
const unsigned = (amount: string) => {
  const value = toUnits(amount) ?? 0n;
  return amt(unitsToString(value < 0n ? -value : value), props.currency);
};
const total = (kind: string) =>
  amt(
    unitsToString(
      props.rows
        .filter((r) => r.kind === kind)
        .reduce((n, r) => n + (toUnits(r.amount) ?? 0n), 0n) *
        (kind === 'gain' ? -1n : 1n)
    ),
    props.currency
  );
async function showAll() {
  all.value = true;
  await nextTick();
  document.getElementById('cit-exchange-item-10')?.focus();
}
</script>
<template>
  <Alert tone="warn" data-test="cit-exchange-omission">
    <h2 id="cit-exchange-heading" tabindex="-1" class="font-semibold">
      {{ t('citVnd.exchangeTitle') }}
    </h2>
    <p>{{ t('citVnd.exchangeHelp') }}</p>
    <p>
      {{
        tn('citVnd.exchangeTotals', rows.length, {
          count: rows.length,
          gains: total('gain'),
          losses: total('loss'),
          currency,
        })
      }}
    </p>
    <div class="cit-screen-only">
      <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <li
          v-for="(d, i) in shown"
          :id="`cit-exchange-item-${i}`"
          :key="d.line ?? i"
          tabindex="-1"
        >
          <router-link
            class="link"
            :to="{
              name: 'document',
              params: { schemaName: d.schemaName, name: d.name },
            }"
            >{{ d.name }}</router-link
          >
          · <span class="whitespace-nowrap">{{ day(d.date) }}</span> ·
          {{
            t(
              d.kind === 'gain'
                ? 'citVnd.exchange.gain'
                : 'citVnd.exchange.loss'
            )
          }}
          <span class="whitespace-nowrap"
            >{{ unsigned(d.amount) }} {{ currency }}</span
          >
        </li>
      </ul>
      <Button
        v-if="!all && rows.length > 10"
        class="mt-2"
        variant="outline"
        size="sm"
        @click="showAll"
        >{{ t('citVnd.showAll', { count: rows.length }) }}</Button
      >
    </div>
  </Alert>
</template>

<style scoped>
@media print {
  .cit-screen-only {
    display: none !important;
  }
}
</style>
