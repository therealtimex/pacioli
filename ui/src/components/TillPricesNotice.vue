<script setup lang="ts">
/**
 * Issue 325: before a till session is approved, what changed since its sales,
 * which post at the price their customers paid; or, with `open`, the price
 * rules somebody changed while the till was open. Display only.
 */
import { computed, nextTick, ref } from 'vue';
import { amt } from '../lib/format';
import { session, t, tn } from '../lib/session';
import {
  changedWhileOpenWords,
  pricePaidWords,
  type ChangedWhileOpen,
  type PricePaid,
} from '../lib/tillPrices';
import LinkedText from './LinkedText.vue';
import Alert from './ui/Alert.vue';
import Card from './ui/Card.vue';

const props = defineProps<{
  paid?: PricePaid[];
  open?: ChangedWhileOpen[];
  /** Approved, and still to be posted. */
  decided?: boolean;
  /** Nothing is left to do: a plain note. */
  posted?: boolean;
}>();
const FIRST = 5;
const ROWS = 3;
const whole = ref(new Set<number>());
const all = ref(false);
const box = ref<HTMLElement | null>(null);
const shownOf = (sales: string[], i: number) =>
  whole.value.has(i) ? sales : sales.slice(0, FIRST);
/** The focus goes to the first sale that is new. */
async function showAll(i: number) {
  whole.value = new Set([...whole.value, i]);
  await nextTick();
  box.value
    ?.querySelectorAll<HTMLElement>(`[data-row="${i}"] a`)
    [FIRST]?.focus();
}
async function showRows() {
  all.value = true;
  await nextTick();
  box.value?.querySelector<HTMLElement>(`[data-row="${ROWS}"] a`)?.focus();
}
const currency = computed(() => session.company?.currency ?? null);
const kind = computed(() => (props.open ? 'open' : 'paid'));
const rows = computed(() =>
  props.open
    ? props.open.map((c) => ({
        text: changedWhileOpenWords(c, { t, tn }, currency.value),
        sales: c.sales,
        title: tn('tillPrices.open.sales', c.sales.length),
      }))
    : (props.paid ?? []).map((p) => ({
        text: pricePaidWords(p, { t, tn }, currency.value),
        sales: p.sales,
        title: tn('tillPrices.sales', p.sales.length, {
          total: amt(p.total, currency.value),
        }),
      }))
);
const shown = computed(() =>
  all.value ? rows.value : rows.value.slice(0, ROWS)
);
</script>

<template>
  <component
    :is="posted ? Card : Alert"
    v-if="rows.length"
    :tone="posted ? undefined : decided ? 'info' : 'warn'"
    :class="posted ? 'p-4 text-sm' : 'ui-notice'"
    :data-test="`till-prices-${kind}`"
  >
    <p :class="posted ? 'font-semibold' : 'ui-notice-title'">
      <span tabindex="-1" :data-test="`till-prices-${kind}-heading`">{{
        t(open ? 'tillPrices.open.title' : 'tillPrices.title')
      }}</span>
    </p>
    <div ref="box">
      <div
        v-for="(r, i) in shown"
        :key="i"
        :class="{ 'mt-3': i > 0 }"
        :data-test="`till-prices-${kind}-row`"
      >
        <p class="break-words">{{ r.text }}</p>
        <p class="break-words" :data-row="i">
          {{ r.title }}{{ ' '
          }}<LinkedText
            :text="shownOf(r.sales, i).join(', ')"
            :documents="
              r.sales.map((name) => ({ schemaName: 'SalesInvoice', name }))
            "
          /><template v-if="shownOf(r.sales, i).length < r.sales.length"
            >{{ ' '
            }}<button
              type="button"
              class="link"
              data-test="till-prices-more"
              @click="showAll(i)"
            >
              {{
                t('notByBank.showAll', {
                  count: String(r.sales.length - FIRST),
                })
              }}
            </button></template
          >
        </p>
      </div>
      <button
        v-if="shown.length < rows.length"
        type="button"
        class="link mt-3"
        data-test="till-prices-all"
        @click="showRows"
      >
        {{ t('tillPrices.showAll', { count: rows.length }) }}
      </button>
    </div>
  </component>
</template>
