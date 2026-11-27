<script setup lang="ts">
/** One single-document approval: the stored snapshot, hash, state and decision. */
import { computed, onMounted, ref } from 'vue';
import {
  approvalApproveBlockers,
  approvalImbalance,
  decisionLabel,
  postingNotice,
  type Approval,
} from '../lib/view';
import { t } from '../lib/session';
import { when } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import Alert from '../components/Alert.vue';
import DecidePanel from '../components/DecidePanel.vue';
import DecisionRecord from '../components/DecisionRecord.vue';
import DocumentContent from '../components/DocumentContent.vue';
import StatusBadge from '../components/StatusBadge.vue';

const props = defineProps<{ id: string }>();

const approval = ref<Approval | null>(null);
const error = ref('');
const loading = ref(false);
const notice = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    approval.value = (await api.getApproval(token(), props.id)).approval;
  } catch (err) {
    error.value = handleError(err);
  } finally {
    loading.value = false;
  }
}

const imbalance = computed(() => (approval.value ? approvalImbalance(approval.value) : null));
const blockers = computed(() => (approval.value ? approvalApproveBlockers(approval.value) : []));

async function decided(replayed: boolean) {
  await load();
  const d = approval.value?.decision;
  notice.value = replayed
    ? t('decide.replayed')
    : d
    ? t('decide.recorded', {
        decision: t(`decision.${d.decision}`),
        who: d.approverId,
        kind: t(decisionLabel(d).key),
      })
    : '';
}

/** Approved, not done yet: the agent's step (submit_document or cancel_document). */
const posting = computed(() => {
  const a = approval.value;
  const n = a && postingNotice({ decision: a.decision, posted: a.posted ? 1 : 0, documents: 1 });
  if (!a || !n) return null;
  return a.action === 'cancel'
    ? { key: 'posting.nextCancel', tool: 'cancel_document' }
    : { key: 'posting.next', tool: 'submit_document' };
});

onMounted(load);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4">
    <router-link to="/approvals" class="underline text-gray-700"
      >← {{ t('app.back') }}</router-link
    >
    <Alert v-if="error" tone="error">{{ error }}</Alert>
    <p v-if="loading && !approval" class="text-gray-600">
      {{ t('app.loading') }}
    </p>

    <template v-if="approval">
      <header class="space-y-2">
        <div class="flex flex-wrap items-center gap-3">
          <h1 class="text-2xl font-semibold">
            {{ t('single.title', { id: approval.id }) }}
          </h1>
          <StatusBadge
            :status="approval.status"
            :effective-status="approval.effectiveStatus"
          />
          <span
            v-if="approval.action === 'cancel'"
            class="rounded bg-red-700 px-2 py-0.5 text-sm font-bold text-white"
          >
            {{ t('action.cancel') }}
          </span>
        </div>
        <p class="text-lg font-medium">
          {{ approval.schemaName }} {{ approval.name }}
        </p>
        <p class="font-medium">
          {{ approval.action === 'cancel' ? t('doc.cancel') : t('doc.post') }}
        </p>
        <p class="text-gray-700">
          {{
            t('batch.requested', {
              who: approval.requestedBy,
              at: when(approval.requestedAt),
            })
          }}
        </p>
        <p class="break-words">
          <span class="text-gray-600">{{ t('batch.reason') }}:</span>
          {{ approval.requestReason }}
        </p>
      </header>

      <Alert v-if="notice" tone="ok" data-test="notice">{{ notice }}</Alert>
      <Alert v-if="posting" tone="info" data-test="posting">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span>{{ t(posting.key, { tool: posting.tool }) }}</span>
          <button
            class="btn btn-plain py-1"
            :disabled="loading"
            data-test="posting-check"
            @click="load"
          >
            {{ t('posting.check') }}
          </button>
        </div>
      </Alert>
      <Alert
        v-if="approval.snapshotValid === false"
        tone="error"
        data-test="integrity-bad"
      >
        <strong>{{ t('single.integrityBad') }}</strong>
      </Alert>

      <section class="card p-4 space-y-2">
        <dl class="space-y-1">
          <div class="flex gap-2 min-w-0">
            <dt class="text-gray-600 shrink-0">{{ t('single.hash') }}:</dt>
            <dd class="mono text-sm min-w-0" data-test="content-hash">
              {{ approval.contentHash }}
            </dd>
          </div>
          <div v-if="approval.snapshotValid !== false" class="text-green-800">
            ✓ {{ t('single.integrityOk') }}
          </div>
          <div
            v-if="
              approval.status === 'pending' || approval.status === 'approved'
            "
            class="flex gap-2"
          >
            <dt class="text-gray-600 shrink-0">{{ t('single.current') }}:</dt>
            <dd
              v-if="approval.documentStatus === null"
              class="text-red-800 font-semibold"
            >
              {{ t('single.currentMissing') }}
            </dd>
            <dd v-else-if="approval.current">
              {{ t('single.currentSame', { status: approval.documentStatus }) }}
            </dd>
            <dd v-else class="text-red-800 font-semibold">
              {{
                t('single.currentChanged', { status: approval.documentStatus })
              }}
            </dd>
          </div>
        </dl>
        <DocumentContent :snapshot="approval.snapshot" :warning="imbalance" />
      </section>

      <DecisionRecord
        v-if="approval.decision"
        :decision="approval.decision"
        :posted="approval.posted"
      />

      <DecidePanel
        v-if="approval.status === 'pending' || !approval.decision"
        :id="approval.id"
        :status="approval.status"
        :blockers="blockers"
        :confirm="{
          kind: 'single',
          schemaName: approval.schemaName,
          name: approval.name,
        }"
        @decided="decided"
      />
      <Alert v-else tone="info" data-test="already">{{
        t('decide.already')
      }}</Alert>
    </template>
  </main>
</template>
