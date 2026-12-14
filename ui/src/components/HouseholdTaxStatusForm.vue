<script setup lang="ts">
/**
 * issue 112 v2 (task 112, Product/UX S2-2): the owner sets the household's
 * tax status where the page shows it: one of the three statuses, the day it
 * takes effect, and a reason. Save is the same audited settings call as
 * the API's (POST /api/approvals/settings `householdTaxStatus`, recorded as
 * set_household_tax_status), the owner's alone: the page shows this form to
 * the owner's sign-in only.
 *
 * issue 134 (Product/UX hh2 S3-2): behind its own button on the page, with
 * Cancel; focus starts on the chosen (else first) status.
 */
import { nextTick, onMounted, ref } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import {
  HOUSEHOLD_TAX_STATUSES,
  type HouseholdTaxStatusValue,
  notHouseholdWords,
} from '../lib/household';
import { typeWords } from '../lib/organizationType';
import { householdFromAfter, typesFor } from '../lib/typeHistory';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  /** The status in force now, if any: the form starts on it. */
  current: HouseholdTaxStatusValue | null;
  /** The day it starts on: the period's year's first day. */
  defaultFrom: string;
}>();
const emit = defineEmits<{ (e: 'saved'): void; (e: 'cancel'): void }>();

const status = ref<HouseholdTaxStatusValue | ''>(props.current ?? '');
const from = ref(props.defaultFrom);
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');

onMounted(() => {
  if (typeof document === 'undefined') return;
  const radios = document.querySelectorAll<HTMLInputElement>(
    '[data-test="household-tax-status-choice"]'
  );
  ([...radios].find((r) => r.checked) ?? radios[0])?.focus();
});

async function save() {
  tried.value = true;
  error.value = '';
  if (!status.value) return;
  if (!reason.value.trim()) {
    await nextTick();
    if (typeof document !== 'undefined')
      document.getElementById('household-tax-status-reason')?.focus();
    return;
  }
  sending.value = true;
  try {
    await api.setApprovalSettings(token(), {
      householdTaxStatus: { status: status.value, effectiveFrom: from.value },
      ...ownerAct(session.name, reason.value),
    });
    reason.value = '';
    tried.value = false;
    emit('saved');
  } catch (err) {
    // ui r153: the server's NOT_HOUSEHOLD (a day it wasn't one) in words.
    // ui r154 (Product/UX r153 S4-4): the day it becomes one, when known.
    error.value =
      notHouseholdWords(
        err,
        t,
        (x) => typeWords(x, t),
        (asOf) => householdFromAfter(typesFor(session.company?.id), asOf)
      ) ?? handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <form
    class="space-y-3 border-t border-border pt-3"
    novalidate
    data-test="household-tax-status-form"
    @submit.prevent="save"
  >
    <fieldset class="space-y-2">
      <legend class="text-sm font-medium mb-1">
        {{ t('household.taxStatusChoose') }}
      </legend>
      <label
        v-for="s in HOUSEHOLD_TAX_STATUSES"
        :key="s"
        class="radio break-words"
      >
        <input
          type="radio"
          name="household-tax-status"
          :value="s"
          :checked="status === s"
          autocomplete="off"
          data-test="household-tax-status-choice"
          @change="status = s"
        />
        <!-- ui r152 (verifier v0.4.10 S4-1): the words beside the radio,
             wrapping in their own box (vi at 390 put them under it). -->
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          t(`household.taxStatusName.${s}`)
        }}</span>
      </label>
      <FieldError v-if="tried && !status" field="householdTaxStatus">{{
        t('household.taxStatusRequired')
      }}</FieldError>
    </fieldset>
    <div class="space-y-1">
      <Label for="household-tax-status-from">{{
        t('household.taxStatusFrom')
      }}</Label>
      <DateField
        id="household-tax-status-from"
        v-model="from"
        data-test="household-tax-status-from"
      />
    </div>
    <div class="space-y-1">
      <Label for="household-tax-status-reason">{{
        t('companies.act.reason')
      }}</Label>
      <Textarea
        id="household-tax-status-reason"
        v-model="reason"
        rows="2"
        :aria-invalid="tried && !reason.trim()"
        data-test="household-tax-status-reason"
      />
      <FieldError v-if="tried && !reason.trim()" field="householdTaxReason">{{
        t('credentials.reasonRequired')
      }}</FieldError>
    </div>
    <Alert v-if="error" tone="error" data-test="household-tax-status-error">{{
      error
    }}</Alert>
    <div class="flex flex-wrap gap-2">
      <Button
        type="submit"
        :loading="sending"
        data-test="household-tax-status-save"
        >{{ t('household.taxStatusSave') }}</Button
      >
      <Button
        type="button"
        variant="outline"
        data-test="household-tax-status-cancel"
        @click="emit('cancel')"
        >{{ t('householdTax.cancel') }}</Button
      >
    </div>
  </form>
</template>
