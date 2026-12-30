<script setup lang="ts">
/**
 * Issue 253 (Product/UX 253-step2): a discount on the whole invoice, before
 * tax. A button, as most invoices have none; pressed, one field with what it
 * is given as. Where this invoice can't have one, that is said when the button
 * is pressed, before a number is typed: discounts are off for the company, or
 * the bill is a foreign contractor's.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { amt, decimalsFor } from '../lib/format';
import type { FctContractor } from '../lib/fctTerms';
import { discounted } from '../lib/invoiceDiscount';
import type { DiscountForm } from '../lib/invoiceDiscount';
import { session, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import type { CompanyView } from '../lib/views';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  modelValue: DiscountForm | null;
  side: 'sales' | 'purchase';
  party: string;
  /** The lines before tax. */
  lines: string;
  currency: string | null;
  /** The lines have more than one tax. */
  hasRates: boolean;
  /** What is wrong with it, said at the field. */
  issue: string;
}>();
const emit = defineEmits<{
  (e: 'update:modelValue', v: DiscountForm | null): void;
}>();

const why = ref('');
const checking = ref(false);
// Said of that supplier: another one is asked about again.
watch(
  () => [props.side, props.party.trim()].join(),
  () => (why.value = '')
);

async function areOn() {
  if (session.companyView?.settings?.enableDiscounting) return true;
  // The agent may have switched them on since this page was opened.
  try {
    const { company } = await api.view<{ company: CompanyView }>(
      token(),
      'company'
    );
    session.companyView = company;
    return company.settings?.enableDiscounting !== false;
  } catch {
    // Not known: the server says it on saving.
    return true;
  }
}
async function isContractor(party: string) {
  if (props.side !== 'purchase' || !party) return false;
  try {
    const { foreignContractors } = await api.view<{
      foreignContractors: { contractors: FctContractor[] };
    }>(token(), 'foreign-contractors');
    return foreignContractors.contractors.some((c) => c.party === party);
  } catch {
    return false;
  }
}
async function add() {
  why.value = '';
  checking.value = true;
  const party = props.party.trim();
  try {
    if (!(await areOn())) why.value = t('draft.discount.switchedOff');
    else if (await isContractor(party))
      why.value = t('draft.discount.contractor', { party });
  } finally {
    checking.value = false;
  }
  if (why.value) return;
  emit('update:modelValue', { value: '', as: 'percent' });
  await focus('inv-discount');
}
async function remove() {
  emit('update:modelValue', null);
  await focus('inv-discount-add');
}
async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
const set = (more: Partial<DiscountForm>) =>
  props.modelValue &&
  emit('update:modelValue', { ...props.modelValue, ...more });

const sums = computed(() =>
  props.modelValue
    ? discounted(props.modelValue, props.lines, decimalsFor(props.currency))
    : null
);
</script>

<template>
  <template v-if="!modelValue">
    <Button
      id="inv-discount-add"
      variant="outline"
      size="sm"
      :loading="checking"
      :aria-describedby="why ? 'inv-discount-why' : undefined"
      data-test="inv-discount-add"
      @click="add"
      >{{ t('draft.discount.add') }}</Button
    >
    <Alert
      v-if="why"
      id="inv-discount-why"
      tone="warn"
      data-test="inv-discount-why"
      >{{ why }}</Alert
    >
  </template>
  <div
    v-else
    class="w-full space-y-2"
    data-field="discount"
    data-test="inv-discount"
  >
    <div class="flex flex-wrap items-end gap-3">
      <div class="space-y-1">
        <Label for="inv-discount">{{ t(`draft.discount.${side}`) }}</Label>
        <Input
          id="inv-discount"
          :model-value="modelValue.value"
          inputmode="decimal"
          autocomplete="off"
          :aria-invalid="Boolean(issue)"
          aria-describedby="inv-discount-help"
          data-test="inv-discount-value"
          @update:model-value="set({ value: $event })"
        />
      </div>
      <div class="space-y-1">
        <Label for="inv-discount-as">{{ t('draft.discount.as') }}</Label>
        <Select
          id="inv-discount-as"
          class="block"
          :model-value="modelValue.as"
          data-test="inv-discount-as"
          @update:model-value="set({ as: $event as DiscountForm['as'] })"
        >
          <option value="percent">{{ t('draft.discount.percent') }}</option>
          <option value="amount">
            {{ currency ?? t('draft.discount.amount') }}
          </option>
        </Select>
      </div>
      <Button
        variant="ghost"
        size="sm"
        data-test="inv-discount-remove"
        @click="remove"
        >{{ t('draft.discount.remove') }}</Button
      >
    </div>
    <FieldError v-if="issue" field="discount">{{ issue }}</FieldError>
    <HelpText id="inv-discount-help">{{
      t(`draft.discount.help.${side}`)
    }}</HelpText>
    <HelpText
      v-if="side === 'purchase' && hasRates"
      data-test="inv-discount-rates"
      >{{ t('draft.discount.rates') }}</HelpText
    >
    <dl
      v-if="sums"
      class="tnum max-w-sm space-y-1"
      role="status"
      data-test="inv-discount-sums"
    >
      <div class="flex justify-between gap-4">
        <dt>{{ t('draft.discount.lines') }}</dt>
        <dd>{{ amt(lines, currency) }}</dd>
      </div>
      <div class="flex justify-between gap-4">
        <dt>
          {{
            modelValue.as === 'percent'
              ? t('draft.discount.offPercent', {
                  percent: modelValue.value.trim(),
                })
              : t('draft.discount.off')
          }}
        </dt>
        <dd>{{ amt(`-${sums.off}`, currency) }}</dd>
      </div>
      <div class="flex justify-between gap-4 font-semibold">
        <dt>{{ t('draft.discount.left') }}</dt>
        <dd>{{ amt(sums.left, currency) }}</dd>
      </div>
    </dl>
  </div>
</template>
