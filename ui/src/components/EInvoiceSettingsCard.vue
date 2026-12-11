<script setup lang="ts">
/**
 * ui r158 (issue 114, agent r205): a Vietnamese company's e-invoice template
 * (mẫu số) and series (ký hiệu) in Settings: the stored pair, the symbol
 * invoices print and whether e-invoicing is on; behind a
 * button, the owner's form (a reason, as every owner act), checked with the
 * core before it is saved (ui r158b: the browser keeps no symbol rule of its
 * own; a refusal says which field, in the core's codes). Only the owner
 * opens Settings; with `owner` false the card reads, as a guard.
 */
import { computed, nextTick, ref } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import {
  beforeSaveLine,
  einvoiceRefusal,
  formPair,
  readLines,
  refusedField,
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
  // ui r158b (Product/UX words-r158b Q2): the series as the core reads it
  // (without its year) when it says so; else as stored (Save stores it
  // without the year, and the notice says so).
  series.value = props.settings.seriesRead ?? props.settings.series ?? '';
  reason.value = '';
  tried.value = false;
  error.value = '';
  refused.value = null;
  notice.value = '';
  open.value = true;
  return focus('einv-settings-template');
}
function closeForm() {
  open.value = false;
  tried.value = false;
  error.value = '';
  refused.value = null;
  return focus('einv-settings-open');
}

/** The field the last refusal was about (the core's codes). */
const refused = ref<'template' | 'series' | null>(null);
const before = computed(() =>
  beforeSaveLine(props.settings, template.value, series.value, t)
);
const reasonMissing = computed(() => !reason.value.trim());

async function save() {
  tried.value = true;
  error.value = '';
  refused.value = null;
  notice.value = '';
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
    refused.value = refusedField(err);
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
            :aria-describedby="
              refused === 'template'
                ? 'einv-settings-template-help einv-settings-error'
                : 'einv-settings-template-help'
            "
            :aria-invalid="refused === 'template'"
            data-test="einv-settings-template"
          />
          <HelpText id="einv-settings-template-help">{{
            t('einvSettings.form.templateHelp')
          }}</HelpText>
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
            :aria-describedby="
              refused === 'series'
                ? 'einv-settings-series-help einv-settings-error'
                : 'einv-settings-series-help'
            "
            :aria-invalid="refused === 'series'"
            data-test="einv-settings-series"
          />
          <HelpText
            id="einv-settings-series-help"
            data-test="einv-settings-series-help"
            >{{
              `${t('einvSettings.form.seriesHelp')} ${t(
                settings.einvoicing === 'on'
                  ? 'einvSettings.form.bothNeededOn'
                  : 'einvSettings.form.clearOff'
              )}`
            }}</HelpText
          >
        </div>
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
