<script setup lang="ts">
/**
 * Issue 287, part 2b: the VAT method of a Vietnamese company whose type or
 * tax group doesn't decide it, in Settings' Tax group (`vatMethod` on POST
 * /api/approvals/settings, agent-tools/vatMethod.ts). The owner's alone.
 *
 * The first save takes one choice: the day is the start of the books, and no
 * reason is asked. A change asks for its day and a reason. A wrong one is put
 * right by another from the same day. Nothing already posted changes, so what
 * a day in the past would change is said before it is saved.
 */
import { computed, ref, watch } from 'vue';
import { ApiError } from '../lib/api';
import type { VatMethodPreview, VatMethodSettings } from '../lib/api';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { amt, day, isIsoDate } from '../lib/format';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import SettingsRow from './ui/SettingsRow.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  value: VatMethodSettings;
  owner: boolean;
  /** After a save, the page reads the settings again. */
  reload: () => Promise<boolean>;
}>();

const METHODS = ['deduction', 'direct'] as const;
const row = ref<{ start(): void } | null>(null);
const method = ref<string | null>(null);
const from = ref('');
const tried = ref(false);
const saving = ref(false);
const error = ref('');
const saved = ref('');
const fromError = ref<string | null>(null);

const first = computed(() => props.value.method === null);
const line = computed(() =>
  first.value
    ? t('vatMethodRow.notSaved')
    : t('vatMethodRow.saved', {
        method: t(`vatMethodRow.name.${props.value.method ?? ''}`),
        date: day(props.value.effectiveFrom),
      })
);
const startFrom = () => props.value.effectiveFrom ?? props.value.earliestFrom;
const dirty = computed(
  () => method.value !== props.value.method || from.value !== startFrom()
);

function open() {
  method.value = props.value.method;
  from.value = startFrom();
  tried.value = false;
  error.value = '';
  saved.value = '';
  fromError.value = null;
}

/** What it would change of what is there; only the newest answer counts. */
const preview = ref<VatMethodPreview | null>(null);
let asked = 0;
watch([method, from], async () => {
  const mine = ++asked;
  preview.value = null;
  if (!method.value || !isIsoDate(from.value) || !dirty.value) return;
  try {
    const out = await api.vatMethodPreview(token(), {
      method: method.value,
      effectiveFrom: from.value,
    });
    if (mine === asked) preview.value = out.settings.vatMethodPreview ?? null;
  } catch {
    // Saving says why; there is nothing to show beside it.
  }
});
const months = computed(() => {
  const m = preview.value?.months ?? [];
  return m.length > 1 ? `${m[0]} – ${m[m.length - 1]}` : m[0] ?? '';
});
const notJanuary = computed(
  () => !first.value && isIsoDate(from.value) && !from.value.endsWith('-01-01')
);

function check(): boolean {
  tried.value = true;
  if (method.value) return true;
  void focusAfter('[data-test=vat-method-choice]');
  return false;
}
async function save(reason: string) {
  saving.value = true;
  error.value = '';
  fromError.value = null;
  const chosen = method.value as string;
  try {
    const out = await api.setApprovalSettings(token(), {
      vatMethod: { method: chosen, effectiveFrom: from.value },
      ...ownerAct(session.name, reason || t('vatMethodRow.firstReason')),
    });
    const date = day(from.value);
    await props.reload();
    saved.value = out.changed
      ? t('vatMethodRow.savedNow', {
          method: t(`vatMethodRow.name.${chosen}`),
          date,
        })
      : t('settings.unchanged');
  } catch (err) {
    const d = (err instanceof ApiError ? err.details : null) as {
      field?: string;
      earliestFrom?: string;
    } | null;
    if (d?.field === 'vatMethod.effectiveFrom' && d.earliestFrom) {
      fromError.value = t('vatMethodRow.wrongDay', {
        date: day(d.earliestFrom),
      });
      void focusAfter('#vat-method-from');
    } else error.value = handleError(err);
  } finally {
    saving.value = false;
  }
}

defineExpose({ start: () => row.value?.start() });
</script>

<template>
  <SettingsRow
    ref="row"
    kind="change"
    id-base="vat-method"
    focus-checked="vat-method"
    :label="t('vatMethodRow.title')"
    :value="line"
    :read-only="!owner"
    :no-reason="first"
    :dirty="dirty"
    :saving="saving"
    :error="error"
    :field-error="!!fromError"
    :saved="saved"
    :check="check"
    data-row="vat-method"
    @open="open"
    @save="save"
  >
    <template v-if="$slots.after" #body><slot name="after" /></template>
    <fieldset class="space-y-2" aria-describedby="vat-method-help">
      <legend class="text-sm font-medium mb-1">
        {{ t('vatMethodRow.choose') }}
      </legend>
      <HelpText id="vat-method-help">{{ t('vatMethodRow.notSure') }}</HelpText>
      <label v-for="m in METHODS" :key="m" class="radio break-words">
        <input
          type="radio"
          name="vat-method"
          :value="m"
          :checked="method === m"
          autocomplete="off"
          data-test="vat-method-choice"
          @change="method = m"
        />
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          t(`vatMethodRow.option.${m}`)
        }}</span>
      </label>
      <FieldError v-if="tried && !method" field="vatMethod">{{
        t('vatMethodRow.required')
      }}</FieldError>
    </fieldset>
    <div class="ui-setting-field">
      <Label for="vat-method-from">{{ t('vatMethodRow.from') }}</Label>
      <DateField
        id="vat-method-from"
        v-model="from"
        :error="fromError"
        data-test="vat-method-from"
        @update:model-value="fromError = null"
      />
      <HelpText v-if="first" data-test="vat-method-first-day">{{
        t('vatMethodRow.firstDay')
      }}</HelpText>
      <HelpText v-if="notJanuary" data-test="vat-method-january">{{
        t('vatMethodRow.january')
      }}</HelpText>
    </div>
    <Notice
      v-if="preview && (preview.months.length || preview.purchases.count)"
      level="attention"
      data-test="vat-method-preview"
    >
      <template v-if="preview.months.length">
        <p>
          <WholeText
            :text="t(`vatMethodRow.months.${preview.method}`, { months })"
          />
        </p>
        <p class="mt-1">{{ t('vatMethodRow.filed') }}</p>
      </template>
      <p v-if="preview.purchases.count" class="mt-1">
        {{
          tn(
            `vatMethodRow.purchases.${preview.method}`,
            preview.purchases.count,
            { amount: amt(preview.purchases.vat) }
          )
        }}
      </p>
      <p
        v-if="!preview.months.length && preview.method === 'direct'"
        class="mt-1"
        data-test="vat-method-filed-purchases"
      >
        {{ t('vatMethodRow.filedPurchases') }}
      </p>
    </Notice>
  </SettingsRow>
</template>
