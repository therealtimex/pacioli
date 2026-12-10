<script setup lang="ts">
/**
 * tools r144b (issue 116, Product/UX S2 on r144): the owner sets a
 * micro-enterprise's tax group where Settings shows the type: one of the
 * four groups (the VAT method × the CIT method, Circular 58/2026 Art.
 * 4(1)), the day it applies from, and a reason. Save is the same audited
 * settings call as the API's (POST /api/approvals/settings
 * `microTaxGroup`, recorded as set_micro_tax_group), the owner's alone:
 * the page shows this form to the owner's sign-in only, as the household's
 * tax status form (issue 112 v2).
 */
import { nextTick, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ApiError } from '../lib/api';
import { ownerAct } from '../lib/companies';
import type { MicroTaxGroupOption } from '../lib/api';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  /** The four groups, as the settings give them. */
  groups: MicroTaxGroupOption[];
  /** The group in force, if any: the form starts on it. */
  current: number | null;
  /** The day it starts on. */
  defaultFrom: string;
}>();
const emit = defineEmits<{
  (
    e: 'saved',
    out: {
      group: number;
      effectiveFrom: string;
      changed: boolean;
      actionId: string | null;
    }
  ): void;
}>();

const group = ref<number | null>(props.current);
const from = ref(props.defaultFrom);
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');
/**
 * tools r147b (Product/UX S4 on r147): a From the group can't apply from,
 * said as the field's own error (aria-invalid, described by it); cleared
 * when the day changes.
 */
const fromError = ref<string | null>(null);
watch(from, () => (fromError.value = null));

/** A group's words in the page's language (English when it has none). */
function groupWords(g: MicroTaxGroupOption): string {
  const w = g.words as Record<string, string>;
  return w[session.lang] ?? w.en ?? '';
}

/**
 * tools r147: a From the tax group can't apply from, in the session's
 * words by its reason (details.reason); null for any other refusal.
 */
function groupRefusal(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as {
    reason?: string;
    effectiveFrom?: string;
    earliestFrom?: string;
  };
  const key = `settings.microGroup.refused.${d.reason ?? ''}`;
  if (!d.reason || !d.earliestFrom || t(key) === key) return null;
  return t(key, { date: d.earliestFrom, from: d.effectiveFrom ?? from.value });
}

async function save() {
  tried.value = true;
  error.value = '';
  fromError.value = null;
  const chosen = props.groups.find((g) => g.group === group.value);
  if (!chosen) return;
  if (!reason.value.trim()) {
    await nextTick();
    if (typeof document !== 'undefined')
      document.getElementById('micro-tax-group-reason')?.focus();
    return;
  }
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      microTaxGroup: {
        vat: chosen.vat,
        cit: chosen.cit,
        effectiveFrom: from.value,
      },
      ...ownerAct(session.name, reason.value),
    });
    reason.value = '';
    tried.value = false;
    emit('saved', {
      group: chosen.group,
      effectiveFrom: from.value,
      changed: out.changed,
      actionId: out.actionId,
    });
  } catch (err) {
    const words = groupRefusal(err);
    if (words) {
      fromError.value = words;
      await nextTick();
      if (typeof document !== 'undefined')
        document.getElementById('micro-tax-group-from')?.focus();
    } else error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <form
    class="space-y-3 border-t border-border pt-3"
    novalidate
    data-test="micro-tax-group-form"
    @submit.prevent="save"
  >
    <fieldset class="space-y-2">
      <legend class="text-sm font-medium mb-1">
        {{ t('settings.microGroup.choose') }}
      </legend>
      <label v-for="g in groups" :key="g.group" class="radio break-words">
        <input
          type="radio"
          name="micro-tax-group"
          :value="g.group"
          :checked="group === g.group"
          autocomplete="off"
          data-test="micro-tax-group-choice"
          @change="group = g.group"
        />
        <!-- ui r152: beside the radio, wrapping in its own box (as the
             household's). -->
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          t('settings.microGroup.option', {
            group: String(g.group),
            words: groupWords(g),
          })
        }}</span>
      </label>
      <FieldError v-if="tried && group === null" field="microTaxGroup">{{
        t('settings.microGroup.required')
      }}</FieldError>
    </fieldset>
    <div class="space-y-1">
      <Label for="micro-tax-group-from">{{
        t('settings.microGroup.from')
      }}</Label>
      <DateField
        id="micro-tax-group-from"
        v-model="from"
        :error="fromError"
        data-test="micro-tax-group-from"
      />
    </div>
    <div class="space-y-1">
      <Label for="micro-tax-group-reason">{{
        t('companies.act.reason')
      }}</Label>
      <Textarea
        id="micro-tax-group-reason"
        v-model="reason"
        rows="2"
        :aria-invalid="tried && !reason.trim()"
        data-test="micro-tax-group-reason"
      />
      <!-- tools r146 (Product/UX S4 on r144b): the type card's words. -->
      <FieldError v-if="tried && !reason.trim()" field="microTaxGroupReason">{{
        t('decide.needReason')
      }}</FieldError>
    </div>
    <Alert v-if="error" tone="error" data-test="micro-tax-group-error">{{
      error
    }}</Alert>
    <Button type="submit" :loading="sending" data-test="micro-tax-group-save">{{
      t('settings.microGroup.save')
    }}</Button>
  </form>
</template>
