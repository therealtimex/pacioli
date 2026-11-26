<script setup lang="ts">
/**
 * Approve or reject, as the signed-in human, with a required reason and a
 * confirmation that repeats the id and totals. approverKind is always
 * "human" (set in lib/api.ts). The server checks everything again.
 */
import { computed, nextTick, ref } from 'vue';
import { session, t } from '../lib/session';
import { amt } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { ApiError } from '../lib/api';
import Alert from './Alert.vue';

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
const choice = ref<'approve' | 'reject' | null>(null);
const sending = ref(false);
const error = ref('');
const reasonError = ref(false);
const confirmBox = ref<HTMLElement | null>(null);

const canApprove = computed(() => props.blockers.length === 0);

async function ask(decision: 'approve' | 'reject') {
  error.value = '';
  if (!reason.value.trim()) {
    reasonError.value = true;
    return;
  }
  reasonError.value = false;
  choice.value = decision;
  await nextTick();
  confirmBox.value?.focus();
}

async function send() {
  if (!choice.value) return;
  sending.value = true;
  error.value = '';
  try {
    const out = await api.decide(token(), props.id, {
      decision: choice.value,
      approverId: session.name,
      reason: reason.value.trim(),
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
      <p class="text-gray-700">{{ t('decide.as', { name: session.name }) }}</p>
      <Alert v-if="!canApprove" tone="error" data-test="blockers">
        <p class="font-semibold">{{ t('decide.blocked') }}</p>
        <ul class="list-disc pl-5">
          <li v-for="b in blockers" :key="b">{{ t(b) }}</li>
        </ul>
      </Alert>

      <label class="block">
        <span class="block font-medium mb-1">{{ t('decide.reason') }}</span>
        <textarea
          v-model="reason"
          class="field-input"
          rows="3"
          maxlength="2000"
          data-test="reason"
          :disabled="Boolean(choice) || sending"
        />
      </label>
      <p v-if="reasonError" class="text-red-700" role="alert">
        {{ t('decide.needReason') }}
      </p>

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
        <p v-if="confirm.kind === 'batch'" class="num text-left">
          {{
            t('decide.confirmBatch', {
              documents: confirm.documents,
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
        <p class="whitespace-pre-wrap break-words">
          {{ t('decide.confirmReason', { reason: reason.trim() }) }}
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
