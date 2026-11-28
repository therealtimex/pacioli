<script setup lang="ts">
/**
 * #11: a person drafts a journal entry in the UI, then may approve and post
 * it themselves, and the decision records that it was self-approved.
 *
 * - Save draft: POST /api/ui/drafts/journal-entry (approver token only; the
 *   same tool and checks as the agent's). The page checks what it can first
 *   (lib/draftForm.ts) and shows the core's own field errors at the fields.
 *   Once saved, the form is locked: what is approved is what was saved.
 * - Approve and post: a confirmation (explicit dismissal) that says this
 *   approves your own draft and repeats what posts and the totals, with a
 *   required reason. Then the approval core's routes (agent-dev, #11):
 *   request with createdBy, decide as the Human, post.
 */
import { computed, nextTick, ref } from 'vue';
import {
  emptyLine,
  journalBody,
  journalIssues,
  journalTotals,
  newJournalForm,
  saveKey,
  serverIssues,
  type FormIssue,
} from '../lib/draftForm';
import { ApiError } from '../lib/api';
import { session, t } from '../lib/session';
import { amt } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { currencyDecimals } from '../lib/money';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Textarea from '../components/ui/Textarea.vue';

const today = new Date().toISOString().slice(0, 10);
const form = ref(newJournalForm(today));
const issues = ref<FormIssue[]>([]);
const saving = ref(false);
const refused = ref('');
const saved = ref<{ name: string } | null>(null);

const currency = computed(
  () => session.companyView?.currency ?? session.company?.currency ?? null
);
const decimals = computed(
  () => session.companyView?.currencyDecimals ?? currencyDecimals(currency.value)
);
/** Postable accounts (not a parent of another), to suggest as you type. */
const accounts = computed(() => {
  const all = session.companyView?.accounts ?? [];
  const parents = new Set(all.map((a) => a.parentAccount).filter(Boolean));
  return all.filter((a) => !parents.has(a.name)).map((a) => a.name);
});
const totals = computed(() => journalTotals(form.value.lines));

const issueAt = (field: string) => issues.value.find((i) => i.field === field);
const issueText = (i: FormIssue | undefined) =>
  i ? (i.key ? t(i.key, i.params) : i.message ?? '') : '';
const formIssues = computed(() =>
  issues.value.filter((i) => !/^(date|lines\[)/.test(i.field))
);

function addLine() {
  form.value.lines.push(emptyLine());
}
function removeLine(i: number) {
  if (form.value.lines.length > 2) form.value.lines.splice(i, 1);
}

async function focusFirstIssue() {
  await nextTick();
  const first = issues.value[0];
  if (!first) return;
  const el = document.querySelector<HTMLElement>(
    `[data-field="${CSS.escape(first.field)}"] input, [data-field="${CSS.escape(first.field)}"]`
  );
  el?.focus();
}

async function save() {
  refused.value = '';
  issues.value = journalIssues(form.value, decimals.value);
  if (issues.value.length) return focusFirstIssue();
  saving.value = true;
  try {
    const out = await api.createDraft(
      token(),
      'journal-entry',
      journalBody(form.value, session.name, saveKey(Date.now()))
    );
    const d = out.draft as { name?: string; journalEntry?: { name?: string } };
    saved.value = { name: String(d.journalEntry?.name ?? d.name ?? '') };
  } catch (err) {
    if (err instanceof ApiError && err.status === 400) {
      issues.value = serverIssues(err.details, form.value);
      if (!issues.value.length) refused.value = t('draft.refused', { message: err.message });
      return focusFirstIssue();
    }
    refused.value = handleError(err);
  } finally {
    saving.value = false;
  }
}

/* Approve and post (the approval core's routes, #11). */
const confirming = ref(false);
const reason = ref('');
const sending = ref(false);
const failed = ref('');
const posted = ref(false);

async function approveAndPost() {
  if (!saved.value || !reason.value.trim()) return;
  sending.value = true;
  failed.value = '';
  try {
    const tk = token();
    const req = await api.requestOwnDraft(tk, 'JournalEntry', saved.value.name, {
      createdBy: session.name,
      reason: reason.value.trim(),
    });
    await api.decide(tk, req.approval.id, {
      decision: 'approve',
      approverKind: 'human',
      approverId: session.name,
      reason: reason.value.trim(),
    });
    await api.postApproved(tk, req.approval.id);
    posted.value = true;
    confirming.value = false;
  } catch (err) {
    failed.value = t('draft.failed', {
      message: err instanceof ApiError ? `${err.code}: ${err.message}` : handleError(err),
    });
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=draft-confirm-error]')?.focus();
  } finally {
    sending.value = false;
  }
}

function startAnother() {
  form.value = newJournalForm(today);
  issues.value = [];
  saved.value = null;
  posted.value = false;
  reason.value = '';
}
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="new-je">
    <router-link to="/approvals" class="link"
      >← {{ t('app.back') }}</router-link
    >
    <header class="space-y-1">
      <h1 class="text-2xl font-semibold">
        {{ t('draft.title.journalEntry') }}
      </h1>
      <p class="text-text-muted">{{ t('draft.intro') }}</p>
    </header>

    <Alert v-if="posted" tone="ok" tabindex="-1" data-test="draft-posted">
      {{ t('draft.posted', { name: saved?.name ?? '' }) }}
    </Alert>
    <Alert v-else-if="saved" tone="info" data-test="draft-saved">
      {{ t('draft.saved', { name: saved.name }) }}
      <router-link
        :to="{
          name: 'document',
          params: { schemaName: 'JournalEntry', name: saved.name },
        }"
        class="link ml-1"
        >{{ t('draft.openDraft') }}</router-link
      >
    </Alert>
    <Alert v-if="refused" tone="error" data-test="draft-refused">{{
      refused
    }}</Alert>
    <Alert v-if="formIssues.length" tone="error" data-test="draft-issues">
      <p class="font-semibold">{{ t('draft.fix') }}</p>
      <ul class="list-disc pl-5">
        <li v-for="(i, n) in formIssues" :key="n">{{ issueText(i) }}</li>
      </ul>
    </Alert>

    <Card
      as="form"
      class="p-4 sm:p-6 space-y-4"
      novalidate
      @submit.prevent="save"
    >
      <fieldset :disabled="Boolean(saved) || saving" class="space-y-4">
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-2" data-field="date">
            <Label for="je-date">{{ t('draft.date') }}</Label>
            <Input
              id="je-date"
              v-model="form.date"
              type="date"
              class="tnum"
              :aria-invalid="Boolean(issueAt('date'))"
              data-test="je-date"
            />
            <FieldError v-if="issueAt('date')" field="date">{{
              issueText(issueAt('date'))
            }}</FieldError>
          </div>
          <div class="space-y-2">
            <Label for="je-ref">{{ t('draft.reference') }}</Label>
            <Input
              id="je-ref"
              v-model="form.referenceNumber"
              maxlength="140"
              data-test="je-ref"
            />
          </div>
        </div>
        <div class="space-y-2">
          <Label for="je-remark">{{ t('draft.remark') }}</Label>
          <Textarea
            id="je-remark"
            v-model="form.userRemark"
            rows="2"
            maxlength="2000"
            data-test="je-remark"
          />
        </div>

        <section class="space-y-3" :aria-label="t('draft.lines')">
          <h2 class="font-semibold text-lg">{{ t('draft.lines') }}</h2>
          <datalist id="je-accounts">
            <option v-for="a in accounts" :key="a" :value="a" />
          </datalist>
          <fieldset
            v-for="(l, i) in form.lines"
            :key="i"
            class="draft-line"
            :data-line="i"
            data-test="je-line"
          >
            <legend class="draft-line-legend">
              {{ t('draft.line', { n: i + 1 }) }}
            </legend>
            <div class="space-y-1" :data-field="`lines[${i}].account`">
              <Label :for="`je-account-${i}`">{{
                t('draft.col.account')
              }}</Label>
              <Input
                :id="`je-account-${i}`"
                v-model="l.account"
                list="je-accounts"
                autocomplete="off"
                :aria-invalid="Boolean(issueAt(`lines[${i}].account`))"
                data-test="je-account"
              />
              <FieldError
                v-if="issueAt(`lines[${i}].account`)"
                :field="`lines[${i}].account`"
                >{{ issueText(issueAt(`lines[${i}].account`)) }}</FieldError
              >
            </div>
            <div class="space-y-1" :data-field="`lines[${i}].party`">
              <Label :for="`je-party-${i}`">{{ t('draft.col.party') }}</Label>
              <Input
                :id="`je-party-${i}`"
                v-model="l.party"
                autocomplete="off"
                :aria-invalid="Boolean(issueAt(`lines[${i}].party`))"
                data-test="je-party"
              />
              <FieldError
                v-if="issueAt(`lines[${i}].party`)"
                :field="`lines[${i}].party`"
                >{{ issueText(issueAt(`lines[${i}].party`)) }}</FieldError
              >
            </div>
            <div
              v-for="side in ['debit', 'credit'] as const"
              :key="side"
              class="space-y-1"
              :data-field="`lines[${i}].${side}`"
            >
              <Label :for="`je-${side}-${i}`">{{
                t(`draft.col.${side}`)
              }}</Label>
              <Input
                :id="`je-${side}-${i}`"
                v-model="l[side]"
                inputmode="decimal"
                class="tnum text-right"
                :aria-invalid="Boolean(issueAt(`lines[${i}].${side}`))"
                :data-test="`je-${side}`"
              />
              <FieldError
                v-if="issueAt(`lines[${i}].${side}`)"
                :field="`lines[${i}].${side}`"
                >{{ issueText(issueAt(`lines[${i}].${side}`)) }}</FieldError
              >
            </div>
            <div class="draft-line-remove">
              <Button
                v-if="form.lines.length > 2"
                variant="ghost"
                size="sm"
                :aria-label="t('draft.removeLine', { n: i + 1 })"
                data-test="je-remove"
                @click="removeLine(i)"
                >×</Button
              >
            </div>
          </fieldset>
          <Button
            variant="outline"
            size="sm"
            data-test="je-add"
            @click="addLine"
          >
            {{ t('draft.addLine') }}
          </Button>
          <p
            class="tnum font-medium"
            :class="
              totals.balanced ? 'text-status-success-fg' : 'text-text-muted'
            "
            role="status"
            data-test="je-totals"
          >
            {{
              t('draft.totals', {
                debit: amt(totals.debit, currency),
                credit: amt(totals.credit, currency),
              })
            }}
            ·
            {{
              totals.balanced
                ? t('draft.balanced')
                : t('draft.difference', {
                    difference: amt(totals.difference, currency),
                  })
            }}
          </p>
        </section>
      </fieldset>

      <div class="flex flex-wrap gap-2">
        <Button
          v-if="!saved"
          type="submit"
          :loading="saving"
          data-test="je-save"
        >
          {{ saving ? t('draft.saving') : t('draft.save') }}
        </Button>
        <Button
          v-if="saved && !posted"
          data-test="je-approve-post"
          @click="confirming = true"
        >
          {{ t('draft.approvePost') }}
        </Button>
        <Button
          v-if="saved"
          variant="outline"
          data-test="je-another"
          @click="startAnother"
        >
          {{ t('new.journalEntry') }}
        </Button>
      </div>
    </Card>

    <!-- Approving your own draft: explicit dismissal, as the decide
         confirmation. It says so, and repeats what posts and the totals. -->
    <Dialog
      id="je-confirm"
      :open="confirming"
      dismissal="explicit"
      role="alertdialog"
      data-test="draft-confirm"
    >
      <template #title>
        {{ t('draft.confirm.title', { name: saved?.name ?? '' }) }}
      </template>
      <template #description>
        <p class="font-semibold" data-test="draft-confirm-own">
          {{ t('draft.confirm.own') }}
        </p>
      </template>
      <div class="space-y-3">
        <p class="font-semibold">{{ t('draft.confirm.posts') }}</p>
        <ul class="space-y-1 text-sm" data-test="draft-confirm-lines">
          <li
            v-for="(l, i) in form.lines.filter((x) => x.account.trim())"
            :key="i"
            class="break-words"
          >
            {{ l.account
            }}<template v-if="l.party.trim()"> · {{ l.party }}</template>
            ·
            <span class="tnum">{{
              l.debit.trim()
                ? `${t('draft.col.debit')} ${amt(l.debit, currency)}`
                : `${t('draft.col.credit')} ${amt(l.credit, currency)}`
            }}</span>
          </li>
        </ul>
        <p class="tnum font-semibold" data-test="draft-confirm-totals">
          {{
            t('draft.totals', {
              debit: amt(totals.debit, currency),
              credit: amt(totals.credit, currency),
            })
          }}
        </p>
        <div class="space-y-2">
          <Label for="je-confirm-reason">{{ t('draft.confirm.reason') }}</Label>
          <Textarea
            id="je-confirm-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            autofocus
            :disabled="sending"
            data-test="draft-confirm-reason"
          />
        </div>
        <Alert
          v-if="failed"
          tone="error"
          tabindex="-1"
          data-test="draft-confirm-error"
          >{{ failed }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="draft-confirm-cancel"
          @click="confirming = false"
        >
          {{ t('draft.confirm.cancel') }}
        </Button>
        <Button
          :loading="sending"
          :disabled="!reason.trim()"
          data-test="draft-confirm-send"
          @click="approveAndPost"
        >
          {{ sending ? t('draft.confirm.sending') : t('draft.confirm.send') }}
        </Button>
      </template>
    </Dialog>
  </main>
</template>

<style>
/* One journal line: stacked labelled fields, as cards, up to 639 px (the
   560 px panel and a phone); a row of columns from 640 px up. */
.draft-line {
  display: grid;
  gap: 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: 0.75rem;
}
.draft-line-legend {
  padding: 0 0.25rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-text-muted);
}
@media (min-width: 640px) {
  .draft-line {
    grid-template-columns:
      minmax(0, 2fr) minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr)
      auto;
    align-items: start;
  }
  .draft-line-remove {
    padding-top: 1.75rem;
  }
}
</style>
