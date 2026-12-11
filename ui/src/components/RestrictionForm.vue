<script setup lang="ts">
/**
 * ui r172 (core2 r169, #90; Product/UX words-core2-r169 W2, words-r172):
 * the owner adds a donor restriction or changes one (POST
 * /api/approvals/donor-restrictions; owner only, recorded, posts nothing).
 * New: name, purpose, kind (a purpose, or a time with the day it can be
 * released from), donor, long-lived assets. A change keeps the name and
 * the kind (the server's update has neither), and can retire it or bring
 * it back.
 *
 * The page's own checks first (lib/restrictions restrictionFormIssue), then
 * the server's refusals at their field in the page's words (the name
 * taken, a time restriction without its day, a donor that doesn't exist;
 * the server's text is the error's title), anything else above the form.
 * The page sends it (`send`) and words other failures (`describe`): the
 * component calls no API, so the gallery shows it without a server.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import {
  releaseId,
  restrictionFormBody,
  restrictionFormIssues,
  restrictionFormRefusal,
  restrictionFormValues,
  restrictionSavedKey,
  type DonorRestriction,
  type RestrictionFormField,
} from '../lib/restrictions';
import { focusAfter } from '../lib/focusHeading';
import { t } from '../lib/session';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = withDefaults(
  defineProps<{
    /** The restriction to change; none: a new one. */
    restriction?: DonorRestriction | null;
    /** Sends the body (the page: api.donorRestriction, with who and why). */
    send: (body: Record<string, unknown>) => Promise<{ changed?: boolean }>;
    /** Words for a failure that isn't a field's (the page: handleError). */
    describe?: (err: unknown) => string;
    /** For the gallery: an issue to show as if checked. */
    initialIssue?: {
      field: RestrictionFormField;
      key: string;
      params?: Record<string, string>;
    } | null;
  }>(),
  {
    restriction: null,
    initialIssue: null,
    describe: (err: unknown) =>
      err instanceof Error ? err.message : String(err),
  }
);
const emit = defineEmits<{
  (e: 'saved', out: { key: string; name: string; changed: boolean }): void;
  (e: 'cancel'): void;
}>();

const creating = computed(() => !props.restriction);
const form = ref(restrictionFormValues(props.restriction));
type FormIssue = {
  field: RestrictionFormField;
  key: string;
  params?: Record<string, string>;
  title?: string;
};
// ui r171 (Product/UX r172 S4): every missing field at once.
const issues = ref<FormIssue[]>(
  props.initialIssue ? [props.initialIssue] : []
);
const refused = ref('');
const saving = ref(false);
const scope = computed(() => props.restriction?.name ?? 'new');
const id = (f: string) => releaseId(scope.value, `form-${f}`);
const issueAt = (f: RestrictionFormField) =>
  issues.value.find((i) => i.field === f) ?? null;
const isTime = computed(() => form.value.kind === 'Time');
/** A checkbox's new state (shown from `form`, as SCorpCard does). */
const checkedOf = (e: Event) => !!(e.target as HTMLInputElement).checked;

onMounted(
  () => void focusAfter(`#${id(creating.value ? 'name' : 'purpose')}`)
);

async function focusIssue() {
  await nextTick();
  const first = issues.value[0];
  if (first) document.getElementById(id(first.field))?.focus();
}

async function save() {
  refused.value = '';
  issues.value = restrictionFormIssues(form.value, creating.value);
  if (issues.value.length) return focusIssue();
  const body = restrictionFormBody(form.value, props.restriction);
  saving.value = true;
  try {
    const out = await props.send(body);
    emit('saved', {
      key: restrictionSavedKey(body),
      name: String(body.name),
      changed: out.changed !== false,
    });
  } catch (err) {
    const e = err as { code?: string; message?: string; details?: unknown };
    const at = restrictionFormRefusal(e, form.value);
    if (at) {
      issues.value = [{ ...at, title: e.message }];
      return focusIssue();
    }
    refused.value = props.describe(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form
    class="restriction-form space-y-3"
    novalidate
    :data-restriction-form="creating ? 'new' : restriction!.name"
    data-test="restriction-form"
    @submit.prevent="save"
  >
    <h3 class="font-semibold break-words">
      {{
        creating
          ? t('restrictions.form.titleNew')
          : t('restrictions.form.titleEdit', { name: restriction!.name })
      }}
    </h3>
    <Alert v-if="refused" tone="error" data-test="restriction-form-refused">{{
      refused
    }}</Alert>
    <fieldset :disabled="saving" class="grid gap-3 sm:grid-cols-2">
      <div v-if="creating" class="space-y-1 sm:col-span-2" data-field="name">
        <Label :for="id('name')">{{ t('restrictions.form.name') }}</Label>
        <Input
          :id="id('name')"
          v-model="form.name"
          maxlength="140"
          :aria-invalid="Boolean(issueAt('name'))"
          :aria-describedby="id('name-hint')"
          data-test="restriction-form-name"
        />
        <p :id="id('name-hint')" class="text-xs text-text-muted">
          {{ t('restrictions.form.nameHint') }}
        </p>
        <FieldError
          v-if="issueAt('name')"
          field="name"
          :title="issueAt('name')?.title"
          >{{
          t(issueAt('name')!.key, issueAt('name')!.params ?? {})
          }}</FieldError
        >
      </div>
      <div class="space-y-1 sm:col-span-2" data-field="purpose">
        <Label :for="id('purpose')">{{ t('restrictions.form.purpose') }}</Label>
        <Textarea
          :id="id('purpose')"
          v-model="form.purpose"
          rows="2"
          maxlength="1000"
          :aria-invalid="Boolean(issueAt('purpose'))"
          :aria-describedby="id('purpose-hint')"
          data-test="restriction-form-purpose"
        />
        <p :id="id('purpose-hint')" class="text-xs text-text-muted">
          {{ t('restrictions.form.purposeHint') }}
        </p>
        <FieldError
          v-if="issueAt('purpose')"
          field="purpose"
          :title="issueAt('purpose')?.title"
          >{{ t(issueAt('purpose')!.key, issueAt('purpose')!.params ?? {}) }}</FieldError
        >
      </div>
      <fieldset
        v-if="creating"
        class="space-y-1 sm:col-span-2"
        data-field="kind"
        data-test="restriction-form-kind"
      >
        <legend class="text-sm font-medium">
          {{ t('restrictions.form.kind') }}
        </legend>
        <label
          v-for="k in ['Purpose', 'Time'] as const"
          :key="k"
          class="flex items-start gap-2 text-sm"
        >
          <input
            type="radio"
            :checked="form.kind === k"
            @change="form.kind = k"
            :name="id('kind')"
            :value="k"
            class="mt-1"
            :data-kind="k"
          />
          <span>{{
            t(
              k === 'Purpose'
                ? 'restrictions.form.kindPurpose'
                : 'restrictions.form.kindTime'
            )
          }}</span>
        </label>
      </fieldset>
      <div v-if="isTime" class="space-y-1" data-field="availableFrom">
        <Label :for="id('availableFrom')">{{
          t('restrictions.form.availableFrom')
        }}</Label>
        <Input
          :id="id('availableFrom')"
          v-model="form.availableFrom"
          type="date"
          class="tnum"
          :aria-invalid="Boolean(issueAt('availableFrom'))"
          :aria-describedby="id('availableFrom-hint')"
          data-test="restriction-form-available-from"
        />
        <p :id="id('availableFrom-hint')" class="text-xs text-text-muted">
          {{ t('restrictions.form.availableFromHint') }}
        </p>
        <FieldError
          v-if="issueAt('availableFrom')"
          field="availableFrom"
          :title="issueAt('availableFrom')?.title"
          >{{ t(issueAt('availableFrom')!.key, issueAt('availableFrom')!.params ?? {}) }}</FieldError
        >
      </div>
      <div class="space-y-1" data-field="donor">
        <Label :for="id('donor')">{{ t('restrictions.form.donor') }}</Label>
        <Input
          :id="id('donor')"
          v-model="form.donor"
          maxlength="200"
          :aria-invalid="Boolean(issueAt('donor'))"
          data-test="restriction-form-donor"
        />
        <FieldError
          v-if="issueAt('donor')"
          field="donor"
          :title="issueAt('donor')?.title"
          >{{ t(issueAt('donor')!.key, issueAt('donor')!.params ?? {}) }}</FieldError
        >
      </div>
      <div class="space-y-1 sm:col-span-2" data-field="longLivedAssets">
        <label class="flex items-start gap-2 text-sm font-medium">
          <input
            type="checkbox"
            :checked="form.longLivedAssets"
            @change="form.longLivedAssets = checkedOf($event)"
            class="mt-1"
            :aria-describedby="id('longLived-hint')"
            data-test="restriction-form-long-lived"
          />
          <span>{{ t('restrictions.form.longLived') }}</span>
        </label>
        <p :id="id('longLived-hint')" class="text-xs text-text-muted">
          {{ t('restrictions.form.longLivedHint') }}
        </p>
      </div>
      <div
        v-if="!creating"
        class="space-y-1 sm:col-span-2"
        data-field="disabled"
      >
        <label class="flex items-start gap-2 text-sm font-medium">
          <input
            type="checkbox"
            :checked="form.disabled"
            @change="form.disabled = checkedOf($event)"
            class="mt-1"
            :aria-describedby="id('retired-hint')"
            data-test="restriction-form-retired"
          />
          <span>{{ t('restrictions.form.retired') }}</span>
        </label>
        <p :id="id('retired-hint')" class="text-xs text-text-muted">
          {{ t('restrictions.form.retiredHint') }}
        </p>
      </div>
    </fieldset>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" :loading="saving" data-test="restriction-form-save">
        {{
          saving
            ? t('restrictions.release.saving')
            : creating
            ? t('restrictions.form.add')
            : t('restrictions.form.save')
        }}
      </Button>
      <Button
        variant="ghost"
        :disabled="saving"
        data-test="restriction-form-cancel"
        @click="emit('cancel')"
        >{{ t('restrictions.release.cancel') }}</Button
      >
    </div>
  </form>
</template>

<style>
/* Like the release form: set off by a rule inside its card. */
.restriction-form {
  border-top: 1px solid var(--color-border);
  padding-top: 0.75rem;
}
</style>
