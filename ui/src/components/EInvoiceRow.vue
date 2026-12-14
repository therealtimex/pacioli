<script setup lang="ts">
/**
 * Task set3 P3b (issue 142; Product/UX sketch, as-built P2/P3a): a
 * Vietnamese company's e-invoice template (mẫu số) and series (ký hiệu)
 * as a change row of Settings' Selling group, with the same calls and
 * checks as EInvoiceSettingsCard (ui r158, issue 114): the stored pair,
 * the symbol invoices print and whether e-invoicing is on are the row's
 * value; Change opens the two fields, the core previews the pair as a save
 * would store and print it (ui r160; nothing is saved), and Save sends it
 * with the row's reason (POST /api/approvals/settings `einvoice`, the owner
 * act). A refusal says which field, in the core's codes; anyone but the
 * owner reads.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { focusAfter } from '../lib/focusHeading';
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
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import SettingsRow from './ui/SettingsRow.vue';

const props = defineProps<{
  /** The settings' `einvoice`. */
  settings: EInvoiceSettings;
  /** The owner's sign-in: Change; anyone else reads. */
  owner: boolean;
  /** The page's reread after a save. */
  reload: () => unknown;
}>();

const lines = computed(() => readLines(props.settings, t));

const row = ref<{ start(): void } | null>(null);
/** The row is open (the preview reads only then). */
const open = ref(false);
const template = ref('');
const series = ref('');
const sending = ref(false);
const error = ref('');
const saved = ref('');

/** Change: the fields as stored (the row focuses the template). */
function opened() {
  template.value = props.settings.template ?? '';
  // ui r158b (Product/UX words-r158b Q2): the series as the core reads it
  // (without its year) when it says so; else as stored (Save stores it
  // without the year, and the notice says so).
  series.value = props.settings.seriesRead ?? props.settings.series ?? '';
  error.value = '';
  refused.value = null;
  refusedWords.value = '';
  saved.value = '';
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
}
/** Cancel: closed, its refusal and preview gone (the row focuses Change). */
function cancelled() {
  open.value = false;
  resetPreview();
  error.value = '';
  refused.value = null;
  refusedWords.value = '';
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
 * task set3 P3b v2 (Product/UX P3b S3-1): a refusal about a field is said
 * under that field, once (the preview line hides meanwhile), and goes when
 * the owner changes that field; one about no field is the row's error.
 */
const refusedWords = ref('');
function fieldChanged(f: 'template' | 'series') {
  if (refused.value !== f) return;
  refused.value = null;
  refusedWords.value = '';
  // The preview was for the refused pair: it goes too (no stale mark), and
  // the next answer speaks for the pair as typed.
  preview.value = null;
  previewFor.value = '';
}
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
/** The pair on screen differs from the one the row opened with. */
const dirty = computed(() => open.value && pairKey() !== openedAs);

/** Save (the row has asked for its reason): the core checks the pair. */
async function save(reason: string) {
  settled.value = true;
  error.value = '';
  refused.value = null;
  refusedWords.value = '';
  const pair = formPair(template.value, series.value);
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      einvoice: pair,
      ...ownerAct(session.name, reason),
    });
    const r = out.einvoiceRequest;
    saved.value = r
      ? savedWords(r, r.auditRecord ?? out.actionId ?? '', t)
      : t('settings.unchanged');
    open.value = false;
    resetPreview();
    await props.reload();
  } catch (err) {
    const words = einvoiceRefusal(err, pair, t) ?? handleError(err);
    const f = refusedField(err);
    if (f) {
      refused.value = f;
      refusedWords.value = words;
      void focusAfter(`#einv-settings-${f}`);
    } else error.value = words;
  } finally {
    sending.value = false;
  }
}

defineExpose({ start: () => row.value?.start() });
</script>

<template>
  <SettingsRow
    ref="row"
    kind="change"
    id-base="einv-settings"
    :label="t('einvSettings.title')"
    :read-only="!owner"
    :dirty="dirty"
    :saving="sending"
    :error="error"
    :field-error="!!refused"
    :saved="saved"
    data-row="einvoice"
    data-test="einv-settings-card"
    @open="opened"
    @cancel="cancelled"
    @save="save"
  >
    <template #value>
      <span
        v-for="(line, i) in lines"
        :key="i"
        class="block"
        data-test="einv-settings-line"
        >{{ line }}</span
      >
    </template>
    <div class="space-y-1 max-w-xs" data-test="einv-settings-form">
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
            ? 'einv-settings-template-help einv-settings-template-error'
            : 'einv-settings-template-help einv-settings-preview'
        "
        :aria-invalid="invalid('template')"
        data-test="einv-settings-template"
        @blur="leaveField"
        @update:model-value="fieldChanged('template')"
      />
      <FieldError
        v-if="refused === 'template'"
        id="einv-settings-template-error"
        field="einv-settings-template"
        data-test="einv-settings-template-error"
        >{{ refusedWords }}</FieldError
      >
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
            ? 'einv-settings-series-help einv-settings-series-error'
            : 'einv-settings-series-help einv-settings-preview'
        "
        :aria-invalid="invalid('series')"
        data-test="einv-settings-series"
        @blur="leaveField"
        @update:model-value="fieldChanged('series')"
      />
      <FieldError
        v-if="refused === 'series'"
        id="einv-settings-series-error"
        field="einv-settings-series"
        data-test="einv-settings-series-error"
        >{{ refusedWords }}</FieldError
      >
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
      {{ refused ? '' : shown }}
    </p>
    <Alert v-if="before" tone="warn" data-test="einv-settings-before">{{
      before
    }}</Alert>
  </SettingsRow>
</template>
