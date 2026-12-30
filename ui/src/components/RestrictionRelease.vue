<script setup lang="ts">
/**
 * #90: release a donor restriction, as a draft (the "#90 contract" §3:
 * POST /api/ui/drafts/restriction-release, the approver token, the
 * signed-in name as `draftedBy`). The amount left blank releases all that
 * is left; the date, and what it was spent on. It says that it makes a
 * draft that waits for approval: nothing here posts or approves.
 *
 * The page's own checks first (lib/restrictions releaseIssues), then the
 * core's refusals, each in words at its field (`amount`, `date`, the
 * restriction) when its code is known, else the server's text there.
 *
 * The page sends it (`send`, POST with the approver token) and words any
 * other failure (`describe`): the component itself calls no API, so the
 * gallery shows it without a server.
 */
import { nextTick, onMounted, ref } from 'vue';
import { saveKey } from '../lib/draftForm';
import { amt, today } from '../lib/format';
import {
  releaseBody,
  releaseField,
  releaseId,
  releaseIssues,
  restrictionRefusal,
  type DonorRestriction,
  type ReleaseForm,
  type ReleaseIssue,
} from '../lib/restrictions';
import { focusAfter } from '../lib/focusHeading';
import { session, t } from '../lib/session';
import { typedValue } from '../lib/typedNumber';
import TypedNumber from './TypedNumber.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = withDefaults(
  defineProps<{
    restriction: DonorRestriction;
    currency: string | null;
    decimals?: number;
    /** The date the form starts with (the page's as-of date). */
    date?: string;
    /** Sends the body (the page: api.createDraft 'restriction-release'). */
    send: (
      body: Record<string, unknown>
    ) => Promise<{ draft: Record<string, unknown> }>;
    /** Words for a failure that isn't a field's (the page: handleError). */
    describe?: (err: unknown) => string;
    /** For the gallery: issues to show as if checked. */
    initialIssues?: ReleaseIssue[];
  }>(),
  {
    decimals: 2,
    date: '',
    initialIssues: () => [],
    describe: (err: unknown) =>
      err instanceof Error ? err.message : String(err),
  }
);
const emit = defineEmits<{
  (
    e: 'saved',
    out: { name: string; amount: string; restriction: string; remark: string }
  ): void;
  (e: 'cancel'): void;
}>();

const form = ref<ReleaseForm>({
  restriction: props.restriction.name,
  amount: '',
  date: props.date || today(),
  remark: '',
});
const issues = ref<ReleaseIssue[]>([...props.initialIssues]);
const saving = ref(false);
const refused = ref('');
const issueAt = (field: ReleaseIssue['field']) =>
  issues.value.find((i) => i.field === field);
const issueText = (i: ReleaseIssue | undefined) =>
  i ? (i.key ? t(i.key, i.params ?? {}) : i.message ?? '') : '';
const id = (f: string) => releaseId(props.restriction.name, f);
/** ui r140 (Product/UX, #90 at 390): opened, the form starts at Amount. */
onMounted(() => void focusAfter(`#${id('amount')}`));

async function focusFirst() {
  await nextTick();
  const f = issues.value[0]?.field;
  if (f && f !== 'form' && f !== 'restriction')
    document.getElementById(id(f))?.focus();
}

async function save() {
  const r = props.restriction;
  refused.value = '';
  issues.value = releaseIssues(form.value, r.left, props.decimals);
  if (issues.value.length) return focusFirst();
  saving.value = true;
  try {
    const out = await props.send(
      releaseBody(
        form.value,
        session.name,
        saveKey(Date.now(), Math.random, 'rr'),
        props.decimals
      )
    );
    const d = out.draft as {
      name?: string;
      amount?: string;
      journalEntry?: { name?: string };
    };
    emit('saved', {
      name: String(d.journalEntry?.name ?? d.name ?? ''),
      amount: String(d.amount ?? typedValue(form.value.amount, props.decimals)),
      restriction: r.name,
      remark: form.value.remark.trim(),
    });
  } catch (err) {
    // A refusal at a field: the core's `details` (reason, field).
    const details = (err as { details?: unknown } | null)?.details;
    const d = (details ?? {}) as { reason?: unknown; field?: unknown };
    if (d.reason || d.field) {
      const words = restrictionRefusal(details, {
        restriction: form.value.restriction,
        amount: typedValue(form.value.amount, props.decimals),
        date: form.value.date,
        availableFrom: r.availableFrom ?? undefined,
      });
      issues.value = [
        {
          field: releaseField(details),
          ...(words ?? {}),
          message: (err as Error).message,
        },
      ];
      return focusFirst();
    }
    refused.value = props.describe(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form
    class="release-form space-y-3"
    novalidate
    data-test="release-form"
    @submit.prevent="save"
  >
    <h3 class="font-semibold break-words">
      {{ t('restrictions.release.title', { restriction: restriction.name }) }}
    </h3>
    <p class="text-sm text-text-muted">
      {{ t('restrictions.release.waitsNote') }}
    </p>
    <Alert v-if="refused" tone="error" data-test="release-refused">{{
      refused
    }}</Alert>
    <div v-if="issueAt('restriction')" data-field="restriction">
      <FieldError field="restriction">{{
        issueText(issueAt('restriction'))
      }}</FieldError>
    </div>
    <fieldset :disabled="saving" class="grid gap-3 sm:grid-cols-2">
      <div class="space-y-1" data-field="amount">
        <Label :for="id('amount')">{{
          t('restrictions.release.amount')
        }}</Label>
        <Input
          :id="id('amount')"
          v-model="form.amount"
          inputmode="decimal"
          class="tnum text-right"
          :aria-invalid="Boolean(issueAt('amount'))"
          data-test="release-amount"
        />
        <TypedNumber :text="form.amount" :how="decimals" :currency="currency" />
        <p class="text-xs text-text-muted">
          {{
            t('restrictions.release.amountHint', {
              left: amt(restriction.left, currency),
            })
          }}
        </p>
        <FieldError v-if="issueAt('amount')" field="amount">{{
          issueText(issueAt('amount'))
        }}</FieldError>
      </div>
      <div class="space-y-1" data-field="date">
        <Label :for="id('date')">{{ t('restrictions.release.date') }}</Label>
        <Input
          :id="id('date')"
          v-model="form.date"
          type="date"
          class="tnum"
          :aria-invalid="Boolean(issueAt('date'))"
          data-test="release-date"
        />
        <FieldError v-if="issueAt('date')" field="date">{{
          issueText(issueAt('date'))
        }}</FieldError>
      </div>
      <div class="space-y-1 sm:col-span-2" data-field="remark">
        <Label :for="id('remark')">{{
          t('restrictions.release.remark')
        }}</Label>
        <Textarea
          :id="id('remark')"
          v-model="form.remark"
          rows="2"
          maxlength="2000"
          :aria-invalid="Boolean(issueAt('remark'))"
          data-test="release-remark"
        />
        <FieldError v-if="issueAt('remark')" field="remark">{{
          issueText(issueAt('remark'))
        }}</FieldError>
      </div>
    </fieldset>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" :loading="saving" data-test="release-save">
        {{
          saving
            ? t('restrictions.release.saving')
            : t('restrictions.release.save')
        }}
      </Button>
      <Button
        variant="ghost"
        :disabled="saving"
        data-test="release-cancel"
        @click="emit('cancel')"
        >{{ t('restrictions.release.cancel') }}</Button
      >
    </div>
  </form>
</template>

<style>
/* The release form sits in the restriction's card, set off by a rule. */
.release-form {
  border-top: 1px solid var(--color-border);
  padding-top: 0.75rem;
}
</style>
