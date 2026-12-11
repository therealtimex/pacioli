<script setup lang="ts">
/**
 * ui r158 (issue 114, agent r205): a Vietnamese company's e-invoice template
 * (mẫu số) and series (ký hiệu) in Settings: the stored pair, the symbol
 * invoices print and whether e-invoicing is on; behind a
 * button, the owner's form (a reason, as every owner act), checked with the
 * core's rule before it is sent (lib/einvoiceSettings.ts). Only the owner
 * opens Settings; with `owner` false the card reads, as a guard.
 */
import { computed, nextTick, ref } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import {
  beforeSaveLine,
  einvoiceRefusal,
  faultWords,
  formPair,
  formSymbol,
  pairFaults,
  readLines,
  savedWords,
} from '../lib/einvoiceSettings';
import type { EInvoiceSettings } from '../lib/einvoiceSettings';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  /** The settings' `einvoice`. */
  settings: EInvoiceSettings;
  /** The owner's sign-in: the form; anyone else reads. */
  owner: boolean;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const lines = computed(() => readLines(props.settings, t));

const open = ref(false);
const template = ref('');
const series = ref('');
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');
const notice = ref('');

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}

function openForm() {
  template.value = props.settings.template ?? '';
  series.value = props.settings.series ?? '';
  reason.value = '';
  tried.value = false;
  error.value = '';
  notice.value = '';
  open.value = true;
  return focus('einv-settings-template');
}
function closeForm() {
  open.value = false;
  tried.value = false;
  error.value = '';
  return focus('einv-settings-open');
}

const faults = computed(() => pairFaults(template.value, series.value));
const templateFaults = computed(() =>
  faults.value.filter(
    (f) => f.kind === 'template' || f.kind === 'templateMissing'
  )
);
const seriesFaults = computed(() =>
  faults.value.filter(
    (f) => f.kind === 'seriesLength' || f.kind === 'templateDigit'
  )
);
const symbol = computed(() => formSymbol(template.value, series.value));
const before = computed(() =>
  beforeSaveLine(props.settings, template.value, series.value, t)
);
const reasonMissing = computed(() => !reason.value.trim());

async function save() {
  tried.value = true;
  error.value = '';
  notice.value = '';
  if (templateFaults.value.length) return focus('einv-settings-template');
  if (seriesFaults.value.length) return focus('einv-settings-series');
  if (reasonMissing.value) return focus('einv-settings-reason');
  const pair = formPair(template.value, series.value);
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      einvoice: pair,
      ...ownerAct(session.name, reason.value),
    });
    const r = out.einvoiceRequest;
    notice.value = r
      ? savedWords(r, r.auditRecord ?? out.actionId ?? '', t)
      : t('settings.unchanged');
    open.value = false;
    tried.value = false;
    emit('saved');
    await focus('einv-settings-notice');
  } catch (err) {
    error.value = einvoiceRefusal(err, pair, t) ?? handleError(err);
    await focus('einv-settings-error');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <section class="space-y-3" data-test="einv-settings">
    <p
      v-for="(line, i) in lines"
      :key="i"
      class="text-sm"
      data-test="einv-settings-line"
    >
      {{ line }}
    </p>

    <template v-if="owner">
      <Button
        v-if="!open"
        id="einv-settings-open"
        variant="outline"
        data-test="einv-settings-open"
        @click="openForm"
        >{{ t('einvSettings.open') }}</Button
      >
      <p
        v-if="notice && !open"
        id="einv-settings-notice"
        class="text-sm"
        role="status"
        tabindex="-1"
        data-test="einv-settings-notice"
      >
        {{ notice }}
      </p>

      <form
        v-if="open"
        class="space-y-3"
        novalidate
        data-test="einv-settings-form"
        @submit.prevent="save"
      >
        <div class="space-y-1 max-w-xs">
          <Label for="einv-settings-template">{{
            t('einvSettings.form.template')
          }}</Label>
          <Input
            id="einv-settings-template"
            v-model="template"
            maxlength="1"
            inputmode="numeric"
            autocomplete="off"
            aria-describedby="einv-settings-template-help"
            :aria-invalid="tried && templateFaults.length > 0"
            data-test="einv-settings-template"
          />
          <HelpText id="einv-settings-template-help">{{
            t('einvSettings.form.templateHelp')
          }}</HelpText>
          <FieldError
            v-if="tried && templateFaults.length"
            field="einvoiceTemplate"
            >{{
              templateFaults.map((f) => faultWords(f, t)).join(' ')
            }}</FieldError
          >
        </div>
        <div class="space-y-1 max-w-xs">
          <Label for="einv-settings-series">{{
            t('einvSettings.form.series')
          }}</Label>
          <Input
            id="einv-settings-series"
            v-model="series"
            maxlength="7"
            autocomplete="off"
            aria-describedby="einv-settings-series-help einv-settings-symbol"
            :aria-invalid="tried && seriesFaults.length > 0"
            data-test="einv-settings-series"
          />
          <HelpText id="einv-settings-series-help">{{
            t('einvSettings.form.seriesHelp')
          }}</HelpText>
          <FieldError
            v-if="tried && seriesFaults.length"
            field="einvoiceSeries"
            >{{
              seriesFaults.map((f) => faultWords(f, t)).join(' ')
            }}</FieldError
          >
        </div>
        <p
          id="einv-settings-symbol"
          class="text-sm"
          aria-live="polite"
          data-test="einv-settings-symbol"
        >
          {{ symbol ? t('einvSettings.form.symbol', { symbol }) : '' }}
        </p>
        <div class="space-y-1">
          <Label for="einv-settings-reason">{{
            t('companies.act.reason')
          }}</Label>
          <Textarea
            id="einv-settings-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            :aria-invalid="tried && reasonMissing"
            data-test="einv-settings-reason"
          />
          <FieldError v-if="tried && reasonMissing" field="einvoiceReason">{{
            t('decide.needReason')
          }}</FieldError>
        </div>
        <Alert v-if="before" tone="warn" data-test="einv-settings-before">{{
          before
        }}</Alert>
        <Alert
          v-if="error"
          id="einv-settings-error"
          tone="error"
          tabindex="-1"
          data-test="einv-settings-error"
          >{{ error }}</Alert
        >
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="sending"
            data-test="einv-settings-save"
            >{{ t('einvSettings.form.save') }}</Button
          >
          <Button
            type="button"
            variant="outline"
            data-test="einv-settings-cancel"
            @click="closeForm"
            >{{ t('einvSettings.form.cancel') }}</Button
          >
        </div>
      </form>
    </template>
  </section>
</template>
