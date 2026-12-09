<script setup lang="ts">
/**
 * #77 G2 (task 77): the till's payment fields, pulled out of pages/Till.vue
 * unchanged so the design gallery can draw the real ones. One amount per
 * method, cash first, each with "the rest"; under them what is still due,
 * the change, or why the amounts can't be taken (lib/till paymentState).
 * The page keeps the amounts and the sale; this only shows them.
 */
import { t } from '../../lib/session';
import { amt } from '../../lib/format';
import { methodLabel, type paymentState, type TillMethod } from '../../lib/till';
import Button from '../ui/Button.vue';
import Input from '../ui/Input.vue';
import Label from '../ui/Label.vue';

defineProps<{
  /** The till's methods, cash first (the page orders them). */
  methods: TillMethod[];
  /** What is typed for each method, by its name. */
  paid: Record<string, string>;
  /** Against the priced total; null before the cart is priced. */
  pay: ReturnType<typeof paymentState> | null;
  /** The till's currency. */
  currency: string | null;
  /** A sale is being sent. */
  disabled: boolean;
}>();
const emit = defineEmits<{
  /** The amounts with one field changed. */
  (e: 'update:paid', paid: Record<string, string>): void;
  /** "The rest" on this method's row. */
  (e: 'rest', method: string): void;
  /** Enter in an amount: sell. */
  (e: 'enter'): void;
}>();
</script>

<template>
  <fieldset class="space-y-2" :disabled="disabled">
    <legend class="font-semibold">{{ t('till.pay.title') }}</legend>
    <div
      v-for="(m, i) in methods"
      :key="m.name"
      class="flex flex-wrap items-end gap-2"
    >
      <div class="space-y-1 grow">
        <Label :for="`till-pay-${i}`">{{ methodLabel(m.name) }}</Label>
        <Input
          :id="`till-pay-${i}`"
          :model-value="paid[m.name] ?? ''"
          size="sm"
          class="tnum text-right"
          inputmode="decimal"
          autocomplete="off"
          :data-method="m.name"
          data-test="till-pay"
          @update:model-value="
            emit('update:paid', { ...paid, [m.name]: $event })
          "
          @keydown.enter.prevent="emit('enter')"
        />
      </div>
      <Button variant="outline" size="sm" @click="emit('rest', m.name)">{{
        t('till.pay.rest')
      }}</Button>
    </div>
  </fieldset>
  <p
    v-if="pay"
    class="text-lg font-semibold tnum"
    role="status"
    data-test="till-change"
  >
    <template v-if="pay.problem === 'short'">{{
      t('till.pay.due', { amount: amt(pay.due, currency) })
    }}</template>
    <template v-else-if="pay.problem === 'nonCashOver'">{{
      t('till.pay.nonCashOver')
    }}</template>
    <template v-else-if="pay.problem === 'amount'">{{
      t('till.pay.badAmount')
    }}</template>
    <template v-else>{{
      t('till.pay.change', { amount: amt(pay.change, currency) })
    }}</template>
  </p>
</template>
