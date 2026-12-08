<script setup lang="ts">
/**
 * Approve or reject with a required reason and a confirmation that repeats
 * the id, the totals and who decides. "Deciding as": the signed-in Human
 * (default), or a Delegate with its own id, whose reason starts by saying on
 * whose authority. Same token either way; the server checks everything again.
 */
import { computed, nextTick, onMounted, ref, watchEffect } from 'vue';
import { isNamedApprover, session, t, tn } from '../lib/session';
import { documentTypeName } from '../lib/docTypes';
import { amt } from '../lib/format';
import {
  decisionInput,
  looksLikeAgentId,
  missingFields,
  type DecideField as Field,
} from '../lib/view';
import { api, handleError, token } from '../lib/useApi';
import { ApiError, isTokenRefusal } from '../lib/api';
import { ownDraftNote, refusalText } from '../lib/ownDraft';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Dialog from './ui/Dialog.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  id: string;
  status: string;
  blockers: string[];
  confirm:
    | { kind: 'batch'; documents: number; debit: string; credit: string }
    | {
        kind: 'single';
        schemaName: string;
        name: string;
        /** The stored snapshot's content: names the type (r23). */
        content?: Record<string, unknown> | null;
      };
  /** #11: who drafted it in the approval UI; null for an agent's request. */
  draftedBy?: string | null;
}>();

const emit = defineEmits<{ (e: 'decided', replayed: boolean): void }>();

const reason = ref('');
// Kept for this tab's session with the Delegate's id and authority, so
// deciding a run of batches (or reloading) keeps the choice whole.
/** #95: a named approver's sign-in (lib/session isNamedApprover). */
const named = computed(() => isNamedApprover());
const decider = session.decider;
// ... and only as a Human (the server refuses a Delegate from it): a choice
// kept from before can't carry over.
watchEffect(() => {
  if (named.value && decider.kind !== 'human') decider.kind = 'human';
});
const choice = ref<'approve' | 'reject' | null>(null);
const sending = ref(false);
const error = ref('');
/** Required fields left empty at the last Approve or Reject. */
const missing = ref<Set<Field>>(new Set());
type Focusable = { focus(): void } | null;
const fieldRefs: Partial<Record<Field, Focusable>> = {};

const canApprove = computed(() => props.blockers.length === 0);
/**
 * The draft changed after the request (stale; a batch's item not current):
 * approving would be refused, so Approve is not offered at all. Reject
 * stays, under the line that says why.
 */
const staleHidesApprove = computed(() =>
  props.blockers.some((b) => b === 'block.stale' || b === 'block.notCurrent')
);

/**
 * #11: deciding on a draft you made in the UI. Said before you decide (the
 * core decides: a Human's approval is recorded as self-approved; a Delegate,
 * or anyone while a second approver is required, is refused).
 */
const secondRequired = ref(false);
onMounted(async () => {
  if (!props.draftedBy) return;
  try {
    secondRequired.value = (
      await api.approvalSettings(token())
    ).settings.requireSecondApprover;
  } catch {
    /* the note then leaves the setting out; the core still decides */
  }
});
const ownNote = computed(() =>
  ownDraftNote({
    draftedBy: props.draftedBy,
    approverKind: decider.kind,
    approverId:
      decider.kind === 'delegate' ? decider.delegateId : session.name,
    requireSecondApprover: secondRequired.value,
  })
);
/** The sign-in name reads like an agent's id: say what a Human decision records. */
const nameWarning = computed(
  () => decider.kind === 'human' && looksLikeAgentId(session.name)
);

const input = computed(() =>
  decisionInput({
    kind: decider.kind,
    humanName: session.name,
    delegateId: decider.delegateId,
    authority: decider.authority,
    reason: reason.value,
  })
);

const FIELD_ERROR: Record<Field, string> = {
  delegateId: 'decide.needDelegateId',
  authority: 'decide.needAuthority',
  reason: 'decide.needReason',
  name: 'decide.needName',
};

async function ask(decision: 'approve' | 'reject') {
  error.value = '';
  missing.value = new Set(
    missingFields({
      kind: decider.kind,
      humanName: session.name,
      delegateId: decider.delegateId,
      authority: decider.authority,
      reason: reason.value,
    })
  );
  if (missing.value.size || !input.value) {
    // Never silent: say what is missing, and go to the first such field.
    if (!missing.value.size) error.value = t('decide.incomplete');
    await nextTick();
    const first = [...missing.value][0];
    fieldRefs[first]?.focus();
    return;
  }
  // The confirmation is a modal dialog (ui/Dialog.vue): focus moves into
  // it, and only its own buttons close it.
  choice.value = decision;
}

function edited(f: Field) {
  if (!missing.value.has(f)) return;
  const next = new Set(missing.value);
  next.delete(f);
  missing.value = next;
}

async function send() {
  const decided = input.value;
  if (!choice.value || !decided) return;
  sending.value = true;
  error.value = '';
  try {
    const out = await api.decide(token(), props.id, {
      decision: choice.value,
      ...decided,
    });
    choice.value = null;
    emit('decided', out.replayed);
  } catch (err) {
    error.value =
      err instanceof ApiError && !isTokenRefusal(err)
        ? refusalText(err, 'decide.refused', t)
        : handleError(err);
  } finally {
    sending.value = false;
  }
  // Refused: the Confirm button was busy (disabled), so focus was lost.
  // Anchor it on the error, inside the dialog, which also reads it out.
  if (error.value && choice.value) {
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=confirm-error]')?.focus();
  }
}
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-4" data-test="decide">
    <h2 class="font-semibold text-lg">{{ t('decide.title') }}</h2>

    <Alert v-if="status !== 'pending'" tone="info">
      {{ t('decide.notPending', { status: t(`status.${status}`) }) }}
    </Alert>

    <template v-else>
      <fieldset
        class="space-y-3"
        data-test="decider"
        :disabled="Boolean(choice) || sending"
      >
        <legend class="text-sm font-medium mb-2">
          {{ t('decide.asLabel') }}
        </legend>
        <div class="flex flex-wrap gap-x-6 gap-y-2">
          <label class="radio">
            <input
              v-model="decider.kind"
              type="radio"
              value="human"
              autocomplete="off"
              data-test="as-human"
            />
            {{ t('decide.asHuman') }}
            <span class="text-sm text-text-muted" data-test="signed-in-name">{{
              t('decide.signedInName', { name: session.name })
            }}</span>
          </label>
          <!-- #95: a named approver's sign-in decides as its own name, a
               Human; a Delegate decides with the owner's key. -->
          <label v-if="!named" class="radio">
            <input
              v-model="decider.kind"
              type="radio"
              value="delegate"
              autocomplete="off"
              data-test="as-delegate"
            />
            {{ t('decide.asDelegate') }}
          </label>
        </div>
        <p
          v-if="nameWarning"
          class="text-sm font-semibold text-status-warn-fg break-words"
          data-test="name-looks-like-id"
        >
          ⚠ {{ t('decide.nameLooksLikeId', { name: session.name }) }}
        </p>
        <div
          v-if="decider.kind === 'delegate'"
          class="grid gap-3 sm:grid-cols-2"
        >
          <div class="space-y-2">
            <Label for="decide-delegate-id">{{ t('decide.delegateId') }}</Label>
            <Input
              id="decide-delegate-id"
              :ref="(el) => (fieldRefs.delegateId = el as Focusable)"
              v-model="decider.delegateId"
              class="id"
              type="text"
              maxlength="200"
              autocomplete="off"
              placeholder="pacioli-lead"
              aria-describedby="decide-delegate-id-help"
              :aria-invalid="missing.has('delegateId')"
              data-test="delegate-id"
              @input="edited('delegateId')"
            />
            <FieldError v-if="missing.has('delegateId')" field="delegateId">{{
              t(FIELD_ERROR.delegateId)
            }}</FieldError>
            <HelpText id="decide-delegate-id-help">{{
              t('decide.delegateIdHelp')
            }}</HelpText>
          </div>
          <div class="space-y-2">
            <Label for="decide-authority">{{ t('decide.authority') }}</Label>
            <Input
              id="decide-authority"
              :ref="(el) => (fieldRefs.authority = el as Focusable)"
              v-model="decider.authority"
              type="text"
              maxlength="300"
              autocomplete="off"
              aria-describedby="decide-authority-help"
              :aria-invalid="missing.has('authority')"
              data-test="authority"
              @input="edited('authority')"
            />
            <FieldError v-if="missing.has('authority')" field="authority">{{
              t(FIELD_ERROR.authority)
            }}</FieldError>
            <HelpText id="decide-authority-help">{{
              t('decide.authorityHelp')
            }}</HelpText>
          </div>
        </div>
      </fieldset>
      <FieldError v-if="missing.has('name')" field="name">{{
        t(FIELD_ERROR.name)
      }}</FieldError>
      <Alert
        v-if="ownNote"
        :tone="ownNote === 'own.note.self' ? 'warn' : 'error'"
        data-test="own-note"
        >{{ t(ownNote, { name: draftedBy ?? '' }) }}</Alert
      >
      <Alert v-if="!canApprove" tone="error" data-test="blockers">
        <p class="font-semibold">{{ t('decide.blocked') }}</p>
        <ul class="list-disc pl-5">
          <li v-for="b in blockers" :key="b">{{ t(b) }}</li>
        </ul>
      </Alert>

      <div class="space-y-2">
        <Label for="decide-reason">{{ t('decide.reason') }}</Label>
        <Textarea
          id="decide-reason"
          :ref="(el) => (fieldRefs.reason = el as Focusable)"
          v-model="reason"
          rows="3"
          maxlength="2000"
          autocomplete="off"
          :aria-invalid="missing.has('reason')"
          data-test="reason"
          :disabled="Boolean(choice) || sending"
          @input="edited('reason')"
        />
        <FieldError v-if="missing.has('reason')" field="reason">{{
          t(FIELD_ERROR.reason)
        }}</FieldError>
      </div>

      <!-- Left enabled while the confirmation is open: the page behind is
           inert then, and focus returns here when it closes. -->
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="!staleHidesApprove"
          data-test="approve"
          :disabled="!canApprove || sending"
          @click="ask('approve')"
        >
          {{ t('decide.approve') }}
        </Button>
        <Button
          variant="destructive"
          data-test="reject"
          :disabled="sending"
          @click="ask('reject')"
        >
          {{ t('decide.reject') }}
        </Button>
      </div>

      <Alert v-if="error && !choice" tone="error">{{ error }}</Alert>

      <!-- The confirmation: explicit dismissal, so only Cancel or Confirm
           close it. It repeats the kind, the id, the totals, who decides
           and the reason. -->
      <Dialog
        id="decide-confirm"
        :open="Boolean(choice)"
        dismissal="explicit"
        role="alertdialog"
        :data-decision="choice ?? undefined"
        data-test="confirm"
      >
        <template #title>
          {{
            t('decide.confirmTitle', {
              decision: t(`decide.${choice ?? 'approve'}`),
              id,
            })
          }}
        </template>
        <template #description>
          <p v-if="confirm.kind === 'batch'" class="tnum">
            {{
              t('decide.confirmBatch', {
                documents: tn('count.document', confirm.documents),
                debit: amt(confirm.debit),
                credit: amt(confirm.credit),
              })
            }}
          </p>
          <p v-else>
            {{
              t('decide.confirmSingle', {
                schemaName: documentTypeName(
                  t,
                  confirm.schemaName,
                  confirm.content
                ),
                name: confirm.name,
              })
            }}
          </p>
        </template>
        <div class="space-y-2">
          <p class="font-semibold" data-test="confirm-as">
            {{
              t('decide.confirmAs', {
                label: t('decision.label', {
                  kind: t(`approverKind.${input?.approverKind ?? 'human'}`),
                  id: input?.approverId ?? '',
                }),
              })
            }}
          </p>
          <p
            v-if="ownNote && choice === 'approve'"
            class="font-semibold"
            data-test="confirm-own"
          >
            {{ t(ownNote, { name: draftedBy ?? '' }) }}
          </p>
          <p class="whitespace-pre-wrap break-words">
            {{ t('decide.confirmReason', { reason: input?.reason ?? '' }) }}
          </p>
          <Alert
            v-if="error"
            tone="error"
            tabindex="-1"
            data-test="confirm-error"
            >{{ error }}</Alert
          >
        </div>
        <template #footer>
          <Button
            variant="outline"
            :disabled="sending"
            data-test="confirm-cancel"
            @click="choice = null"
          >
            {{ t('decide.cancel') }}
          </Button>
          <Button
            :variant="choice === 'reject' ? 'destructive' : 'primary'"
            data-test="confirm-send"
            :loading="sending"
            @click="send"
          >
            {{
              sending
                ? t('decide.sending')
                : t(
                    choice === 'reject'
                      ? 'decide.confirmReject'
                      : 'decide.confirmApprove'
                  )
            }}
          </Button>
        </template>
      </Dialog>
    </template>
  </Card>
</template>

<style>
.radio {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.radio input {
  width: 1rem;
  height: 1rem;
  accent-color: var(--color-accent);
}
</style>
