<script setup lang="ts">
/**
 * #77 G2 (task 77): the till's payment fields and its sale buttons, pulled
 * out of pages/Till.vue unchanged so the design gallery can draw the real
 * ones. #97: the cash received first, with quick amounts from the till's
 * notes; the other methods one tap away, each opening with the rest; what
 * is still due, the change, or why the amounts can't be taken; Sale, Sale
 * and print, and Clear sale. The page keeps the amounts and the sale.
 */
import { t } from '../../lib/session';
import { amt } from '../../lib/format';
import { hasMark, methodLabel, type TillMethod } from '../../lib/till';
import { currencyDecimals } from '../../lib/money';
import TypedNumber from '../TypedNumber.vue';
import Button from '../ui/Button.vue';
import Input from '../ui/Input.vue';
import Label from '../ui/Label.vue';

withDefaults(
  defineProps<{
  /** The amount fields shown: cash, and the methods opened or typed in. */
  methods: TillMethod[];
  /** What is typed for each method, by its name. */
  paid: Record<string, string>;
  /** The cart is priced ("the rest" and the other methods need it). */
  priced: boolean;
  /** The cash field the quick amounts go into; null: no cash method. */
  quickFor: string | null;
  /** Quick cash amounts (lib/till quickCash), the exact one first. */
  quick: string[];
  /** While the total is stale or being priced. */
  quickDisabled: boolean;
  /** The methods not shown yet, one tap each. */
  others: TillMethod[];
  /** Still due, the change, or why not; null before the cart is priced. */
  status: string | null;
  /** The till's currency. */
  currency: string | null;
  canSell: boolean;
  /** A sale is being sent. */
  sending: boolean;
  /**
   * ui r140 (task 77 S4): the fields' ids are <idPrefix>-<i>; the till
   * focuses till-pay-<i> (the default). The gallery shows several at once,
   * each with its own prefix, so no two fields share an id.
   */
  idPrefix?: string;
}>(),
  { idPrefix: 'till-pay' }
);
const emit = defineEmits<{
  /** An amount typed into a method's field. */
  (e: 'type', method: string, value: string): void;
  /** "The rest" on this method's row. */
  (e: 'rest', method: string): void;
  /** A quick cash amount. */
  (e: 'quick', amount: string): void;
  /** Another method: its field opens with the rest. */
  (e: 'other', method: string): void;
  /** Sale (Enter in an amount too), or Sale and print. */
  (e: 'sell', print: boolean): void;
  /** Clear sale: a customer who walks away. */
  (e: 'clear'): void;
}>();
/** Issue 347: a key held down is one press. */
function onEnter(e: KeyboardEvent) {
  if (!e.repeat) emit('sell', false);
}
</script>

<template>
  <fieldset class="space-y-2" :disabled="sending">
    <legend class="font-semibold">{{ t('till.pay.title') }}</legend>
    <div v-for="(m, i) in methods" :key="m.name" class="space-y-2">
      <div class="flex flex-wrap items-end gap-2">
        <div class="space-y-1 grow">
          <Label :for="`${idPrefix}-${i}`">{{
            m.type === 'Cash'
              ? t('till.pay.cashReceived', {
                  method: methodLabel(m.name),
                })
              : methodLabel(m.name)
          }}</Label>
          <Input
            :id="`${idPrefix}-${i}`"
            :model-value="paid[m.name] ?? ''"
            size="sm"
            class="tnum text-right"
            inputmode="decimal"
            autocomplete="off"
            :data-method="m.name"
            data-test="till-pay"
            @update:model-value="emit('type', m.name, $event)"
            @keydown.enter.prevent="onEnter"
          />
          <TypedNumber
            v-if="hasMark(paid[m.name] ?? '')"
            :text="paid[m.name] ?? ''"
            :how="currencyDecimals(currency)"
            :currency="currency ?? ''"
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          :disabled="!priced"
          @click="emit('rest', m.name)"
          >{{ t('till.pay.rest') }}</Button
        >
      </div>
      <!-- #97 item 3: quick amounts, into the first cash field. -->
      <div
        v-if="m.name === quickFor && quick.length"
        class="flex flex-wrap gap-2"
        role="group"
        :aria-label="t('till.pay.quick')"
      >
        <Button
          v-for="(a, n) in quick"
          :key="a"
          variant="secondary"
          size="sm"
          class="tnum"
          :disabled="quickDisabled"
          :data-amount="a"
          :aria-label="t('till.pay.quickLabel', { amount: amt(a, currency) })"
          data-test="till-quick"
          @click="emit('quick', a)"
          >{{
            n === 0
              ? t('till.pay.exact', { amount: amt(a, currency) })
              : amt(a, currency)
          }}</Button
        >
      </div>
    </div>
    <!-- #97 item 4: the other methods, one tap, with the rest. -->
    <div
      v-if="others.length"
      class="flex flex-wrap items-center gap-2 text-sm"
      data-test="till-pay-others"
    >
      <span class="text-text-muted">{{ t('till.pay.another') }}</span>
      <Button
        v-for="m in others"
        :key="m.name"
        variant="outline"
        size="sm"
        :disabled="!priced"
        :data-method="m.name"
        data-test="till-pay-other"
        @click="emit('other', m.name)"
        >{{ methodLabel(m.name) }}</Button
      >
    </div>
  </fieldset>
  <p
    v-if="status !== null"
    class="text-lg font-semibold tnum"
    role="status"
    data-test="till-change"
  >
    {{ status }}
  </p>
  <div class="flex flex-wrap gap-2">
    <Button
      :disabled="!canSell"
      :loading="sending"
      data-test="till-sell"
      @click="emit('sell', false)"
      >{{ t('till.sell') }}</Button
    >
    <Button
      variant="outline"
      :disabled="!canSell"
      data-test="till-sell-print"
      @click="emit('sell', true)"
      >{{ t('till.sellPrint') }}</Button
    >
    <!-- #97 v2: a customer who walks away. -->
    <Button
      variant="ghost"
      :disabled="sending"
      data-test="till-clear"
      @click="emit('clear')"
      >{{ t('till.clear') }}</Button
    >
  </div>
</template>
