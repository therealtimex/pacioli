<script setup lang="ts">
/**
 * Approve or reject with a required reason and a confirmation that repeats
 * the id, the totals and who decides. "Deciding as": the signed-in Human
 * (default), or a Delegate with its own id, whose reason starts by saying on
 * whose authority. Same token either way; the server checks everything again.
 */
import { computed, nextTick, ref } from 'vue';
import { session, t, tn } from '../lib/session';
import { amt } from '../lib/format';
import {
  decisionInput,
  looksLikeAgentId,
  missingFields,
  type DecideField as Field,
} from '../lib/view';
import { api, handleError, token } from '../lib/useApi';
import { ApiError } from '../lib/api';
import Alert from './Alert.vue';
import FieldError from './FieldError.vue';

const props = defineProps<{
  id: string;
  status: string;
  blockers: string[];
  confirm:
    | { kind: 'batch'; documents: number; debit: string; credit: string }
    | { kind: 'single'; schemaName: string; name: string };
}>();

const emit = defineEmits<{ (e: 'decided', replayed: boolean): void }>();

const reason = ref('');
// Kept for this tab's session with the Delegate's id and authority, so
// deciding a run of batches (or reloading) keeps the choice whole.
const decider = session.decider;
const choice = ref<'approve' | 'reject' | null>(null);
const sending = ref(false);
const error = ref('');
/** Required fields left empty at the last Approve or Reject. */
const missing = ref<Set<Field>>(new Set());
const confirmBox = ref<HTMLElement | null>(null);
const fieldRefs: Partial<Record<Field, HTMLElement | null>> = {};

const canApprove = computed(() => props.blockers.length === 0);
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
  choice.value = decision;
  await nextTick();
  confirmBox.value?.focus();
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
      err instanceof ApiError && err.status !== 401 && err.status !== 403
        ? t('decide.refused', { message: `${err.code}: ${err.message}` })
        : handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <section class="card p-4 space-y-3" data-test="decide">
    <h2 class="font-semibold text-lg">{{ t('decide.title') }}</h2>

    <Alert v-if="status !== 'pending'" tone="info">
      {{ t('decide.notPending', { status: t(`status.${status}`) }) }}
    </Alert>

    <template v-else>
      <fieldset
        class="space-y-2"
        data-test="decider"
        :disabled="Boolean(choice) || sending"
      >
        <legend class="font-medium mb-1">{{ t('decide.asLabel') }}</legend>
        <div class="flex flex-wrap gap-x-6 gap-y-1">
          <label class="flex items-center gap-2">
            <input
              v-model="decider.kind"
              type="radio"
              value="human"
              autocomplete="off"
              data-test="as-human"
            />
            {{ t('decide.asHuman') }}
            <span class="text-sm text-gray-600" data-test="signed-in-name">{{
              t('decide.signedInName', { name: session.name })
            }}</span>
          </label>
          <label class="flex items-center gap-2">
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
          class="text-sm font-semibold text-yellow-800 break-words"
          data-test="name-looks-like-id"
        >
          ⚠ {{ t('decide.nameLooksLikeId', { name: session.name }) }}
        </p>
        <div
          v-if="decider.kind === 'delegate'"
          class="grid gap-2 sm:grid-cols-2"
        >
          <label class="block">
            <span class="block text-sm font-medium">{{
              t('decide.delegateId')
            }}</span>
            <input
              :ref="(el) => (fieldRefs.delegateId = el as HTMLElement | null)"
              v-model="decider.delegateId"
              class="field-input"
              type="text"
              maxlength="200"
              autocomplete="off"
              placeholder="pacioli-lead"
              :aria-invalid="missing.has('delegateId')"
              data-test="delegate-id"
              @input="edited('delegateId')"
            />
            <FieldError v-if="missing.has('delegateId')" field="delegateId">{{
              t(FIELD_ERROR.delegateId)
            }}</FieldError>
            <span class="block text-xs text-gray-600 mt-1">{{
              t('decide.delegateIdHelp')
            }}</span>
          </label>
          <label class="block">
            <span class="block text-sm font-medium">{{
              t('decide.authority')
            }}</span>
            <input
              :ref="(el) => (fieldRefs.authority = el as HTMLElement | null)"
              v-model="decider.authority"
              class="field-input"
              type="text"
              maxlength="300"
              autocomplete="off"
              :aria-invalid="missing.has('authority')"
              data-test="authority"
              @input="edited('authority')"
            />
            <FieldError v-if="missing.has('authority')" field="authority">{{
              t(FIELD_ERROR.authority)
            }}</FieldError>
            <span class="block text-xs text-gray-600 mt-1">{{
              t('decide.authorityHelp')
            }}</span>
          </label>
        </div>
      </fieldset>
      <FieldError v-if="missing.has('name')" field="name">{{
        t(FIELD_ERROR.name)
      }}</FieldError>
      <Alert v-if="!canApprove" tone="error" data-test="blockers">
        <p class="font-semibold">{{ t('decide.blocked') }}</p>
        <ul class="list-disc pl-5">
          <li v-for="b in blockers" :key="b">{{ t(b) }}</li>
        </ul>
      </Alert>

      <label class="block">
        <span class="block font-medium mb-1">{{ t('decide.reason') }}</span>
        <textarea
          :ref="(el) => (fieldRefs.reason = el as HTMLElement | null)"
          v-model="reason"
          class="field-input"
          rows="3"
          maxlength="2000"
          autocomplete="off"
          :aria-invalid="missing.has('reason')"
          data-test="reason"
          :disabled="Boolean(choice) || sending"
          @input="edited('reason')"
        />
      </label>
      <FieldError v-if="missing.has('reason')" field="reason">{{
        t(FIELD_ERROR.reason)
      }}</FieldError>

      <div v-if="!choice" class="flex flex-wrap gap-2">
        <button
          class="btn btn-approve"
          data-test="approve"
          :disabled="!canApprove || sending"
          @click="ask('approve')"
        >
          {{ t('decide.approve') }}
        </button>
        <button
          class="btn btn-reject"
          data-test="reject"
          :disabled="sending"
          @click="ask('reject')"
        >
          {{ t('decide.reject') }}
        </button>
      </div>

      <div
        v-else
        ref="confirmBox"
        tabindex="-1"
        class="rounded-md border-2 p-3 space-y-2 outline-none"
        :class="
          choice === 'approve'
            ? 'border-green-700 bg-green-50'
            : 'border-red-700 bg-red-50'
        "
        role="alertdialog"
        aria-modal="false"
        data-test="confirm"
      >
        <p class="font-semibold text-lg">
          {{
            t('decide.confirmTitle', { decision: t(`decide.${choice}`), id })
          }}
        </p>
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
              schemaName: confirm.schemaName,
              name: confirm.name,
            })
          }}
        </p>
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
        <p class="whitespace-pre-wrap break-words">
          {{ t('decide.confirmReason', { reason: input?.reason ?? '' }) }}
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            class="btn"
            :class="choice === 'approve' ? 'btn-approve' : 'btn-reject'"
            data-test="confirm-send"
            :disabled="sending"
            @click="send"
          >
            {{
              sending
                ? t('decide.sending')
                : t(
                    choice === 'approve'
                      ? 'decide.confirmApprove'
                      : 'decide.confirmReject'
                  )
            }}
          </button>
          <button
            class="btn btn-plain"
            :disabled="sending"
            @click="choice = null"
          >
            {{ t('decide.cancel') }}
          </button>
        </div>
      </div>

      <Alert v-if="error" tone="error">{{ error }}</Alert>
    </template>
  </section>
</template>
