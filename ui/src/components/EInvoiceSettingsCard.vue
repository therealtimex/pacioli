<script setup lang="ts">
/**
 * ui r158 (issue 114, agent r205): a Vietnamese company's e-invoice template
 * (mẫu số) and series (ký hiệu) in Settings: the stored pair, the symbol
 * invoices print and whether e-invoicing is on; behind a
 * button, the owner's form (a reason, as every owner act), checked with the
 * core before it is saved (ui r158b: the browser keeps no symbol rule of its
 * own; a refusal says which field, in the core's codes). Only the owner
 * opens Settings; with `owner` false the card reads, as a guard.
 * ui r160 (core r116, words-r160): once the owner changes a field, the core
 * previews the pair as a save would store and print it, and the card says
 * it in the session's words under the series (nothing is saved); the
 * warning above Save then knows C26TAA over a saved CTAA is the same pair.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import {
  beforeSaveLine,
  einvoiceRefusal,
  formPair,
  previewLine,
  previewOnOpen,
  previewRefuses,
  samePrint,
  readLines,
  previewIssueFields,
  refusedField,
  savedWords,
} from '../lib/einvoiceSettings';
import type {
  EInvoicePreview,
  EInvoiceSettings,
} from '../lib/einvoiceSettings';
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
  resetPreview();
  openedAs = pairKey();
  touched = false;
  open.value = true;
  // Product/UX Q2: a saved pair with an issue, or read otherwise than
  // stored, is likely why the owner came: said on open.
  if (previewOnOpen(props.settings)) {
    settled.value = true;
    void readPreview();
  }
  return focus('einv-settings-template');
}
function closeForm() {
  open.value = false;
  resetPreview();
  tried.value = false;
  error.value = '';
  refused.value = null;
  return focus('einv-settings-open');
}

/* ---- ui r160: the core's preview of the pair on screen ---- */
/** How long typing pauses before the core is asked (words-r160). */
const PREVIEW_WAIT_MS = 300;
const preview = ref<EInvoicePreview | null>(null);
/**
 * Product/UX S3-1: a refusal is said once the owner leaves a field (or
 * presses Save), not at each pause while typing; good news is live.
 */
const settled = ref(false);
/** The line on screen; a refusal while typing keeps the last one. */
const shown = ref('');
/** The line on screen says "would be refused" (Product/UX r160 S4-1). */
const shownRefused = ref(false);
/** The pair the preview answers for (template and series as typed). */
const previewFor = ref('');
/** The pair as typed when asked: the line says that pair, not the field now. */
const previewTyped = ref<{ template: string | null; series: string | null }>({
  template: null,
  series: null,
});
const pairKey = () => JSON.stringify([template.value, series.value]);
/** The pair the form opened with: filling it in isn't the owner's change. */
let openedAs = '';
let touched = false;
let asked = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
function resetPreview() {
  if (timer) clearTimeout(timer);
  timer = null;
  asked++;
  preview.value = null;
  previewFor.value = '';
  settled.value = false;
  shown.value = '';
  shownRefused.value = false;
}
/** Leaving a field: a refusal may be said now, without waiting. */
function leaveField() {
  if (!open.value) return;
  settled.value = true;
  if (timer) {
    clearTimeout(timer);
    void readPreview();
  }
}
async function readPreview() {
  timer = null;
  const mine = ++asked;
  const key = pairKey();
  const typed = formPair(template.value, series.value);
  try {
    const out = await api.einvoicePreview(token(), {
      template: template.value,
      series: series.value,
    });
    // An answer for an older pair, or after the form closed: dropped.
    if (mine !== asked || !open.value) return;
    preview.value = out.settings.einvoicePreview ?? null;
    previewFor.value = key;
    previewTyped.value = typed;
  } catch {
    // No line; Save still asks the core.
    if (mine !== asked) return;
    preview.value = null;
    previewFor.value = '';
  }
}
// Q2 (words-r160): read after the owner's first change, not on open.
watch([template, series], () => {
  if (!open.value || !props.owner) return;
  if (!touched && pairKey() === openedAs) return;
  touched = true;
  settled.value = false;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void readPreview(), PREVIEW_WAIT_MS);
});
onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
  asked++;
});
watch([preview, settled, () => session.lang], () => {
  const p = preview.value;
  if (!p) {
    shown.value = '';
    shownRefused.value = false;
    return;
  }
  const refuses = previewRefuses(p);
  // ui r160b (Product/UX r160 S3-1): while typing, a value with an issue
  // keeps a refusal from the last leave, but drops a good line: it would
  // describe another value.
  if (refuses && !settled.value) {
    if (!shownRefused.value) shown.value = '';
    return;
  }
  shown.value = previewLine(p, previewTyped.value, t, props.settings);
  shownRefused.value = refuses;
});
/**
 * The core's sameness, when it has answered for the pair on screen; the
 * saved pair as read counts as the same (Product/UX r160 S3-2: the printed
 * symbol doesn't change).
 */
const sameAsSaved = computed(() =>
  preview.value && previewFor.value === pairKey()
    ? samePrint(props.settings, preview.value)
    : null
);

/** The field the last refusal was about (the core's codes). */
const refused = ref<'template' | 'series' | null>(null);
/**
 * ui r175 (the bookkeeper's v0.4.15 note): a field is invalid when Save was
 * refused for it, or while the line on screen says it would be refused.
 */
const invalid = (f: 'template' | 'series') =>
  refused.value === f ||
  (shownRefused.value && previewIssueFields(preview.value).includes(f));
// Product/UX r160 S4-1: no change warning beside "would be refused".
// ui r180 (verifier-2 r130 S4-1): nor while the latest answer for the pair
// as typed refuses, said yet or not.
const before = computed(() =>
  shownRefused.value ||
  (previewFor.value === pairKey() && previewRefuses(preview.value))
    ? ''
    : beforeSaveLine(
        props.settings,
        template.value,
        series.value,
        t,
        sameAsSaved.value
      )
);
const reasonMissing = computed(() => !reason.value.trim());

async function save() {
  tried.value = true;
  settled.value = true;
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
                ? 'einv-settings-template-help einv-settings-preview einv-settings-error'
                : 'einv-settings-template-help einv-settings-preview'
            "
            :aria-invalid="invalid('template')"
            data-test="einv-settings-template"
            @blur="leaveField"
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
                ? 'einv-settings-series-help einv-settings-preview einv-settings-error'
                : 'einv-settings-series-help einv-settings-preview'
            "
            :aria-invalid="invalid('series')"
            data-test="einv-settings-series"
            @blur="leaveField"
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
        <p
          id="einv-settings-preview"
          class="text-sm"
          role="status"
          data-test="einv-settings-preview"
        >
          {{ shown }}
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
