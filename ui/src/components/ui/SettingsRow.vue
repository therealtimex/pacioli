<script setup lang="ts">
/**
 * G3 S7 (D4): one setting as a row: its name, what it is now, what it does,
 * then what the owner can do with it. One kind per row:
 *
 * - `change`: Change opens the row in place and gives way to it: the
 *   page's own field (the default slot), then one reason (required; it is
 *   stored with the change), Save and Cancel, named by the row's heading. Save emits `save` with the reason and the page
 *   does the work: while `saving`, the row waits; when saving ends without
 *   an `error` the row closes, focus goes back to Change and `saved` is
 *   said politely; with an `error` it stays open and says why. With
 *   `fieldError` (the page says why at a field: task set3, set1 FU 6) it
 *   stays open too, with no Alert and no "Saved", the reason kept; the
 *   page focuses the field. `noReason`: the row asks for none. Cancel
 *   closes it and drops the edits. `readOnly` (a viewer): no Change.
 * - `agent`: read only, "Set by your agent"; `to` and `linkLabel` link
 *   where it is managed.
 * - `fixed`: read only, "Fixed"; `why` says why it can't change.
 * - `open`: a summary of a register or of what another page keeps (Sign-
 *   ins, Members, Books closed up to); Open (or `linkLabel`) goes to `to`.
 *   Without `to`, no button: the `body` slot (task set3, Product/UX Q1)
 *   holds a register's own forms under the row's words, inside the row,
 *   until the register has its own page.
 *
 * In a SettingsGroup one row is open at a time (lib/settingsRows.ts). Below
 * 30 rem the control wraps under the words. The words are the page's,
 * translated; the row's own are in the locales (settingsRow.*).
 */
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import { focusAfter } from '../../lib/focusHeading';
import { session, t } from '../../lib/session';
import Alert from './Alert.vue';
import Button from './Button.vue';
import FieldError from './FieldError.vue';
import HelpText from './HelpText.vue';
import Icon from './Icon.vue';
import Label from './Label.vue';
import Notice from './Notice.vue';
import Textarea from './Textarea.vue';
import { SETTINGS_ROWS } from '../../lib/settingsRows';
import type { SettingsRowHandle } from '../../lib/settingsRows';

const props = withDefaults(
  defineProps<{
    kind: 'change' | 'agent' | 'fixed' | 'open';
    /** Prefix for the row's ids: unique on the page. */
    idBase: string;
    label: string;
    /** What it is now (or the `value` slot). */
    value?: string;
    /** One line: what it does (or the `help` slot). */
    help?: string;
    /** change: the page's field differs from what is saved. */
    dirty?: boolean;
    /** change: the page is saving it. */
    saving?: boolean;
    /** change: why it wasn't saved, in words; the row stays open. */
    error?: string;
    /**
     * change: the page says why at a field (aria-invalid, focused): when
     * saving ends, the row stays open, with no Alert and no "Saved".
     */
    fieldError?: boolean;
    /** change: said after a save (true: "Saved."). */
    saved?: string | boolean;
    /**
     * change: the page's own field check, run on Save before the reason's
     * (task w1215b, a5l S4-1): false keeps the row open and emits nothing;
     * the page has said why at its field and moved focus there. The
     * reason's own refusal still shows when it's empty too.
     */
    check?: () => boolean;
    /** change: no reason is asked (issue 287: a first choice). */
    noReason?: boolean;
    /** change: this sign-in can't change it. */
    readOnly?: boolean;
    /** change: open when it first shows (a page that opens one row). */
    startOpen?: boolean;
    /**
     * change: the `name` of the radio group that is the row's first field
     * (task set3 P3, Product/UX S3-1): opened, focus goes to its checked
     * choice, as Tab does in a radio group; none checked, the first field.
     */
    focusChecked?: string;
    /** agent: where it is managed; open: where Open goes. */
    to?: RouteLocationRaw;
    /** The link's words (agent: needed with `to`; open: else Open). */
    linkLabel?: string;
    /** fixed: why it can't change. */
    why?: string;
  }>(),
  {
    value: '',
    help: '',
    dirty: false,
    saving: false,
    error: '',
    fieldError: false,
    saved: '',
    check: undefined,
    noReason: false,
    readOnly: false,
    startOpen: false,
    focusChecked: '',
    to: undefined,
    linkLabel: '',
    why: '',
  }
);
const emit = defineEmits<{
  (e: 'save', reason: string): void;
  (e: 'cancel'): void;
  (e: 'open'): void;
}>();

const rows = inject(SETTINGS_ROWS, null);
const open = ref(false);
const reason = ref('');
const tried = ref(false);
const busy = ref(false);
const id = (part: string) => `${props.idBase}-${part}`;
const missingReason = computed(() => tried.value && !reason.value.trim());
const savedWords = computed(() =>
  props.saved === true ? t('settingsRow.saved') : props.saved || ''
);

function shut(focusBack: boolean) {
  open.value = false;
  busy.value = false;
  tried.value = false;
  reason.value = '';
  rows?.release(handle);
  if (focusBack) void focusAfter(`#${id('change')}`);
}

const handle: SettingsRowHandle = {
  id: props.idBase,
  dirty: () => open.value && (props.dirty || reason.value.trim() !== ''),
  close: () => shut(false),
  nudge: () => {
    busy.value = true;
    void focusAfter(`#${id('busy')}`);
  },
  focus: () => void focusFirst(),
};

/** Focus the open row's first field (its checked radio: focusChecked). */
async function focusFirst() {
  const first = `#${id('edit')} :is(input, select, textarea, button)`;
  if (
    props.focusChecked &&
    (await focusAfter(
      `#${id('edit')} input[type=radio][name="${props.focusChecked}"]:checked`
    ))
  )
    return;
  await focusAfter(first);
}

/** Open the row (Change), if the open one lets it; focus its first field. */
function start() {
  if (open.value) {
    void focusFirst();
    return;
  }
  if (rows && !rows.request(handle)) return;
  open.value = true;
  busy.value = false;
  tried.value = false;
  reason.value = '';
  emit('open');
  void focusFirst();
}

function cancel() {
  shut(true);
  emit('cancel');
}

function save() {
  tried.value = true;
  busy.value = false;
  if (props.check && !props.check()) return;
  if (!props.noReason && !reason.value.trim()) {
    void focusAfter(`#${id('reason')}`);
    return;
  }
  emit('save', reason.value.trim());
}

// Saving ended: closed and said, or still open with why not.
watch(
  () => props.saving,
  (now, before) => {
    if (before && !now && open.value && !props.error && !props.fieldError)
      shut(true);
  }
);
watch(
  () => props.error,
  (now) => {
    if (now && open.value) void focusAfter(`#${id('error')}`);
  }
);

onMounted(() => {
  if (
    props.kind === 'change' &&
    !props.readOnly &&
    props.startOpen &&
    (!rows || rows.request(handle))
  )
    open.value = true;
});
onBeforeUnmount(() => rows?.release(handle));

defineExpose({ start, close: () => shut(false) });
</script>

<template>
  <div
    class="ui-setting"
    :data-kind="kind"
    :data-open="open || undefined"
    data-test="setting"
  >
    <div class="ui-setting-row">
      <div class="ui-setting-main">
        <h3 :id="id('label')" class="ui-setting-label">{{ label }}</h3>
        <p class="ui-setting-value" data-test="setting-value">
          <slot name="value">{{ value }}</slot>
        </p>
        <p v-if="kind === 'fixed' && why" class="ui-setting-help">
          {{ why }}
        </p>
        <p v-if="help || $slots.help" class="ui-setting-help">
          <slot name="help">{{ help }}</slot>
        </p>
      </div>
      <div class="ui-setting-control">
        <!-- S7b: open, the row shows only its editor (Save and Cancel are
             its actions), so Change is back, collapsed, only once closed. -->
        <Button
          v-if="kind === 'change' && !readOnly && !open"
          :id="id('change')"
          variant="outline"
          size="sm"
          :aria-label="t('settingsRow.changeLabel', { label })"
          aria-expanded="false"
          data-test="setting-change"
          @click="start"
          >{{ t('settingsRow.change') }}</Button
        >
        <template v-else-if="kind === 'agent'">
          <span class="ui-setting-note" data-test="setting-agent"
            ><Icon name="robot" />{{ ' ' }}{{ t('settingsRow.agent') }}</span
          ><template v-if="to !== undefined && linkLabel"
            >{{ ' '
            }}<router-link :to="to" class="link" data-test="setting-link">{{
              linkLabel
            }}</router-link></template
          >
        </template>
        <span
          v-else-if="kind === 'fixed'"
          class="ui-setting-note"
          data-test="setting-fixed"
          ><Icon name="lock-simple" />{{ ' '
          }}{{ t('settingsRow.fixed') }}</span
        >
        <Button
          v-else-if="kind === 'open' && to !== undefined"
          :to="to"
          variant="outline"
          size="sm"
          :aria-label="
            linkLabel ? undefined : t('settingsRow.openLabel', { label })
          "
          data-test="setting-open"
          >{{ linkLabel || t('settingsRow.open') }}</Button
        >
      </div>
    </div>
    <!-- task set3 (Product/UX Q1): a register's own forms, inside the row. -->
    <div v-if="$slots.body" class="ui-setting-body" data-test="setting-body">
      <slot name="body" />
    </div>
    <p
      v-if="kind === 'change'"
      :id="id('saved')"
      class="ui-setting-saved"
      role="status"
      data-test="setting-saved"
    >
      <template v-if="savedWords && !open && !fieldError"
        ><Icon name="check-circle" />{{ ' ' }}{{ savedWords }}</template
      >
    </p>
    <form
      v-if="open"
      :id="id('edit')"
      class="ui-setting-edit"
      role="group"
      :aria-labelledby="id('label')"
      novalidate
      data-test="setting-edit"
      @submit.prevent="save"
    >
      <Notice
        v-if="busy"
        :id="id('busy')"
        level="attention"
        data-test="setting-busy"
        >{{ t('settingsRow.busy') }}</Notice
      >
      <slot />
      <div v-if="!noReason" class="ui-setting-field">
        <Label :for="id('reason')">{{ t('settings.reason') }}</Label>
        <Textarea
          :id="id('reason')"
          v-model="reason"
          rows="2"
          maxlength="2000"
          :aria-invalid="missingReason || undefined"
          :aria-describedby="id('reason-help')"
          data-test="setting-reason"
        />
        <FieldError v-if="missingReason" :field="id('reason')">{{
          t('decide.needReason')
        }}</FieldError>
        <HelpText :id="id('reason-help')">{{
          t('settings.reasonHelp', { name: session.name })
        }}</HelpText>
      </div>
      <Alert
        v-if="error"
        :id="id('error')"
        tone="error"
        data-test="setting-error"
        ><p class="font-semibold">{{ t('settingsRow.notSaved') }}</p>
        <p>{{ error }}</p></Alert
      >
      <div class="ui-setting-actions">
        <Button
          type="submit"
          size="sm"
          :loading="saving"
          :disabled="saving"
          data-test="setting-save"
          >{{ saving ? t('draft.saving') : t('settingsRow.save') }}</Button
        >
        <Button
          variant="ghost"
          size="sm"
          :disabled="saving"
          data-test="setting-cancel"
          @click="cancel"
          >{{ t('settingsRow.cancel') }}</Button
        >
      </div>
    </form>
  </div>
</template>

<style>
.ui-setting {
  padding: 0.875rem 1rem;
  min-width: 0;
}
.ui-setting + .ui-setting {
  border-top: 1px solid var(--color-border-subtle);
}
/* The words take the row; the control sits at its end while both fit and
   wraps under the words, from the left, when they don't. */
.ui-setting-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}
.ui-setting-main {
  display: flex;
  flex: 1 1 18rem;
  flex-direction: column;
  gap: 0.125rem;
  min-width: 0;
}
.ui-setting-label {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.ui-setting-value {
  overflow-wrap: anywhere;
}
.ui-setting-help {
  font-size: var(--type-control);
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}
.ui-setting-control {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.75rem;
  min-width: 0;
}
.ui-setting-note {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: var(--type-control);
  color: var(--color-text-muted);
}
/* Kept in the page while empty, so "Saved" is said when it fills in. */
.ui-setting-saved:empty {
  margin: 0;
}
.ui-setting-saved {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  margin-top: 0.375rem;
  font-weight: 600;
  color: var(--color-status-success-fg);
  overflow-wrap: anywhere;
}
.ui-setting-edit {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-top: 0.75rem;
  max-width: 32rem;
  min-width: 0;
}
.ui-setting-body {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-top: 0.75rem;
  min-width: 0;
}
.ui-setting-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.ui-setting-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
</style>
