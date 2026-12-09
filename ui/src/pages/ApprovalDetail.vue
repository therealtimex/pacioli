<script setup lang="ts">
import { focusAfter } from '../lib/focusHeading';
/**
 * One single-document approval: the stored snapshot, hash, state and
 * decision, and (r36) what it signed it posts, checked against the draft.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { draftedForText } from '../lib/credentials';
import { RouterLink } from 'vue-router';
import {
  approvalApproveBlockers,
  approvalImbalance,
  contentOf,
  decisionLabel,
  isLapsed,
  postingNotice,
  unusedWords,
  type Approval,
} from '../lib/view';
import { session, t } from '../lib/session';
import { documentTypeName } from '../lib/docTypes';
import { usePageTitle } from '../lib/usePageTitle';
import { when } from '../lib/format';
import { ApiError, isTokenRefusal } from '../lib/api';
import {
  approvalAgainVia,
  askedAgainWords,
  canRequestOwnAgain,
  refusalText,
  requestAgainBody,
} from '../lib/ownDraft';
import { api, handleError, token } from '../lib/useApi';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Card from '../components/ui/Card.vue';
import Button from '../components/ui/Button.vue';
import DecidePanel from '../components/DecidePanel.vue';
import DecisionRecord from '../components/DecisionRecord.vue';
import DocumentContent from '../components/DocumentContent.vue';
import SourceFiles from '../components/SourceFiles.vue';
import ClaimReceiptsNote from '../components/ClaimReceiptsNote.vue';
import { SOURCE_DOCUMENTS, signedSources } from '../lib/sources';
import type { EnteredUnit } from '../lib/catalog';
import { fetchEntered } from '../lib/useEntered';
import StatusBadge from '../components/StatusBadge.vue';
import LapsedNote from '../components/LapsedNote.vue';
import SignedPosting from '../components/SignedPosting.vue';
import PostsToDisabled from '../components/PostsToDisabled.vue';
import OrderConfirmCard from '../components/OrderConfirmCard.vue';

const props = defineProps<{ id: string }>();

const approval = ref<Approval | null>(null);
/** #95 P2: an agent's request, whom it was drafted for (as the owner said). */
const draftedFor = computed(() =>
  approval.value ? draftedForText(approval.value) : null
);
const error = ref('');
const loading = ref(false);
const notice = ref('');

// #17: the lines as entered, from the live document, only while the stored
// snapshot still describes it (useEntered); labelled "as entered, not signed".
const entered = ref<(EnteredUnit | null)[] | null>(null);
/**
 * #53: for a confirm approval, the sign-off threshold now (the approver's
 * setting; null: none), to set the order's company total against it;
 * undefined when not known (the settings didn't answer).
 */
const threshold = ref<string | null | undefined>(undefined);
const companyCurrency = computed(
  () => session.companyView?.currency ?? session.company?.currency ?? null
);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    approval.value = (await api.getApproval(token(), props.id)).approval;
    if (approval.value.action === 'confirm')
      threshold.value = await api
        .approvalSettings(token())
        .then((s) => s.settings.purchaseOrderApprovalAbove ?? null)
        .catch(() => undefined);
    entered.value = await fetchEntered(approval.value);
  } catch (err) {
    error.value = handleError(err);
  } finally {
    loading.value = false;
  }
}

const unused = computed(() =>
  approval.value ? unusedWords(approval.value) : null
);
/** The document as named in the note: its type in words and its name. */
const unusedDoc = computed(() =>
  approval.value
    ? `${typeName(
        approval.value.schemaName,
        contentOf(approval.value.snapshot)
      )} ${approval.value.name}`
    : ''
);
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
  await nextTick();
  document.querySelector<HTMLElement>('[data-test=notice]')?.focus();
}

/**
 * #11: approved, not posted, drafted in the UI: posted from here (the core's
 * post route and posting gate), by the signed-in person.
 */
/**
 * #95: a viewer's sign-in reads the request and changes nothing: no
 * decide panel, Post or Ask again (absent, not disabled).
 */
const reader = computed(() => session.role === 'viewer');
const ownPost = computed(() => {
  const a = approval.value;
  return Boolean(
    !reader.value &&
      a?.draftedBy &&
      // r36: it would be refused at posting (SignedPosting says why).
      !a.postsDifferently &&
      // r39: an unused approval authorises nothing.
      a.effectiveStatus !== 'unused' &&
      // #87: nor one decided under a key today's can't check.
      a.effectiveStatus !== 'unverifiable' &&
      a.action === 'submit' &&
      a.decision?.decision === 'approve' &&
      !a.posted &&
      !isLapsed(a)
  );
});
const postingOwn = ref(false);
const postError = ref('');

async function postOwn() {
  const a = approval.value;
  if (!a) return;
  postingOwn.value = true;
  postError.value = '';
  try {
    await api.postApproval(token(), a.id, session.name);
    await load();
    notice.value = t('own.postedHere', { name: a.name });
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=notice]')?.focus();
  } catch (err) {
    postError.value =
      err instanceof ApiError && !isTokenRefusal(err)
        ? refusalText(err, 'own.failed', t)
        : handleError(err);
  } finally {
    postingOwn.value = false;
  }
}

/**
 * #87 (verifier-2 r117 note 2): drafted here and approved under an approver
 * key replaced since: asked for again from here (canRequestOwnAgain).
 */
const ownAgain = computed(() =>
  approval.value && !reader.value ? canRequestOwnAgain(approval.value) : false
);
const askingAgain = ref(false);
const askAgainError = ref('');
const askedAgain = ref<Approval | null>(null);
/**
 * #87 S3-4 (Product/UX r168): the newer request for this document, asked
 * for here just now or before (the server's askedAgainAs): linked in the
 * place of the button.
 */
const newerRequest = computed(
  () => askedAgain.value?.id ?? approval.value?.askedAgainAs ?? null
);
/** #87 (Product/UX r168): who asked again, for whose draft, after which. */
const askedAgainText = computed(() => {
  const g = approval.value?.askedAgain;
  return g ? askedAgainWords(g, t, when) : '';
});

async function requestOwnAgain() {
  const a = approval.value;
  if (!a?.draftedBy) return;
  askingAgain.value = true;
  askAgainError.value = '';
  try {
    // #87 (verifier-2 r118): the draft's maker, not whoever asks.
    askedAgain.value = (
      await api.requestApproval(
        token(),
        requestAgainBody({ ...a, draftedBy: a.draftedBy }, session.name)
      )
    ).approval;
    // S3-4: focus goes to the line that says so, not the page body.
    void focusAfter('[data-test="own-requested-again"]');
  } catch (err) {
    askAgainError.value =
      err instanceof ApiError && !isTokenRefusal(err)
        ? refusalText(err, 'own.requestFailed', t)
        : handleError(err);
  } finally {
    askingAgain.value = false;
  }
}

/** Approved, not done yet: the agent's step (submit_document or cancel_document). */
const posting = computed(() => {
  const a = approval.value;
  if (a?.draftedBy) return null;
  // r36: posting would be refused: no "the agent posts it next".
  if (a?.postsDifferently) return null;
  const n = a && postingNotice({
      decision: a.decision,
      posted: a.posted ? 1 : 0,
      documents: 1,
      effectiveStatus: a.effectiveStatus,
      lapsed: a.lapsed,
    });
  if (!a || !n) return null;
  return a.action === 'cancel'
    ? { key: 'posting.nextCancel', tool: 'cancel_document' }
    : a.action === 'confirm'
    ? { key: 'posting.nextConfirm', tool: 'confirm_order' }
    : { key: 'posting.next', tool: 'submit_document' };
});

onMounted(load);
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
usePageTitle(() =>
  approval.value
    ? `${typeName(approval.value.schemaName, contentOf(approval.value.snapshot))} ${approval.value.name}`
    : null
);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4">
    <router-link to="/approvals" class="link"
      >← {{ t('app.back') }}</router-link
    >
    <Alert v-if="error" tone="error">{{ error }}</Alert>
    <Skeleton
      v-if="loading && !approval"
      :label="t('app.loading')"
      :lines="4"
    />

    <template v-if="approval">
      <header class="space-y-2">
        <div class="flex flex-wrap items-center gap-3">
          <h1 class="text-2xl font-semibold">
            {{ t('single.title', { id: approval.id }) }}
          </h1>
          <StatusBadge
            :status="approval.status"
            :effective-status="approval.effectiveStatus"
            :asked-again-as="newerRequest"
          />
          <Badge v-if="approval.action === 'cancel'" variant="danger">
            {{ t('action.cancel') }}
          </Badge>
          <Badge
            v-else-if="approval.action === 'confirm'"
            variant="info"
            data-test="action-confirm"
          >
            {{ t('action.confirm') }}
          </Badge>
        </div>
        <p class="text-lg font-medium">
          {{ typeName(approval.schemaName, contentOf(approval.snapshot)) }}
          <span class="id whitespace-nowrap">{{ approval.name }}</span>
        </p>
        <p class="font-medium">
          {{
            approval.action === 'cancel'
              ? t('doc.cancel')
              : approval.action === 'confirm'
              ? t('doc.confirm')
              : t('doc.post')
          }}
        </p>
        <p class="text-text-muted" data-test="requested">
          {{
            t('batch.requested', {
              who: approval.requestedBy,
              at: when(approval.requestedAt),
            })
          }}
        </p>
        <p v-if="approval.draftedBy" class="font-medium" data-test="drafted-by">
          {{ t('own.draftedBy', { name: approval.draftedBy }) }}
        </p>
        <p
          v-if="draftedFor"
          class="text-text-muted"
          :data-for="approval.draftedFor ?? ''"
          data-test="drafted-for"
        >
          {{ t(draftedFor.key, draftedFor.params) }}
        </p>
        <p class="break-words">
          <span class="text-text-muted"
            >{{
              t(approval.draftedBy ? 'own.reasonLabel' : 'batch.reason')
            }}:</span
          >
          {{ approval.requestReason }}
        </p>
      </header>

      <LapsedNote
        :lapsed="approval.lapsed"
        :refusals="approval.submitRefusals ?? []"
      />
      <!-- r52 (agent-dev r59, master 4ca54636): the single approval's
           postsToDisabled, as on a batch (r45): before Post or the
           decision, by its effective state; Post stays. -->
      <PostsToDisabled :record="approval" :items="approval.postsToDisabled" />
      <!-- r39: approved, never used: it authorises nothing now. -->
      <Alert v-if="unused" tone="info" data-test="unused">
        {{ t(unused.key, { document: unusedDoc, by: unused.by ?? '' }) }}
        {{ ' ' }}{{ t('unused.nothing') }}
        <template v-if="unused.by">
          {{ ' ' }}
          <router-link
            class="link"
            :to="{ name: 'detail', params: { id: unused.by } }"
            data-test="unused-by"
            >{{ t('unused.open', { id: unused.by }) }}</router-link
          >
        </template>
      </Alert>

      <Alert v-if="notice" tone="ok" tabindex="-1" data-test="notice">{{
        notice
      }}</Alert>
      <Alert v-if="ownPost" tone="info" data-test="own-post">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span>{{ t('own.readyToPost') }}</span>
          <Button
            size="sm"
            :loading="postingOwn"
            data-test="own-post-send"
            @click="postOwn"
          >
            {{ t('own.postNow') }}
          </Button>
        </div>
      </Alert>
      <Alert v-if="askedAgainText" tone="info" data-test="asked-again-by">{{
        askedAgainText
      }}</Alert>
      <Alert
        v-if="ownAgain && !newerRequest"
        tone="warn"
        data-test="own-request-again"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span>{{ t('own.requestAgainText') }}</span>
          <Button
            size="sm"
            :loading="askingAgain"
            data-test="own-request-again-send"
            @click="requestOwnAgain"
          >
            {{ t('own.requestAgain') }}
          </Button>
        </div>
      </Alert>
      <Alert
        v-if="newerRequest"
        :tone="askedAgain ? 'ok' : 'info'"
        tabindex="-1"
        data-test="own-requested-again"
      >
        {{ t('own.requestedAgain') }}
        <RouterLink
          :to="{ name: 'detail', params: { id: newerRequest } }"
          class="underline"
          data-test="own-requested-again-link"
          >{{ newerRequest }}</RouterLink
        >
      </Alert>
      <Alert
        v-if="askAgainError"
        tone="error"
        data-test="own-request-again-error"
        >{{ askAgainError }}</Alert
      >
      <Alert v-if="postError" tone="error" data-test="own-post-error">{{
        postError
      }}</Alert>
      <Alert v-if="posting" tone="info" data-test="posting">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span>{{ t(posting.key, { tool: posting.tool }) }}</span>
          <Button
            variant="outline"
            size="sm"
            :disabled="loading"
            data-test="posting-check"
            @click="load"
          >
            {{ t('posting.check') }}
          </Button>
        </div>
      </Alert>
      <Alert
        v-if="approval.snapshotValid === false"
        tone="error"
        data-test="integrity-bad"
      >
        <strong>{{ t('single.integrityBad') }}</strong>
      </Alert>

      <Card class="p-4 sm:p-6 space-y-2">
        <dl class="space-y-1">
          <div class="flex gap-2 min-w-0">
            <dt class="text-text-muted shrink-0">{{ t('single.hash') }}:</dt>
            <dd class="mono text-sm min-w-0" data-test="content-hash">
              {{ approval.contentHash }}
            </dd>
          </div>
          <div
            v-if="approval.snapshotValid !== false"
            class="text-status-success-fg"
          >
            ✓ {{ t('single.integrityOk') }}
          </div>
          <!-- r39: not for an unused approval (it is not live). -->
          <div
            v-if="
              (approval.status === 'pending' ||
                approval.status === 'approved') &&
              approval.effectiveStatus !== 'unused'
            "
            class="flex gap-2"
            data-test="current-check"
          >
            <dt class="text-text-muted shrink-0">{{ t('single.current') }}:</dt>
            <dd
              v-if="approval.documentStatus === null"
              class="text-status-danger-fg font-semibold"
            >
              {{ t('single.currentMissing') }}
            </dd>
            <dd v-else-if="approval.current">
              {{ t('single.currentSame', { status: approval.documentStatus }) }}
            </dd>
            <dd v-else class="text-status-danger-fg font-semibold">
              {{
                t('single.currentChanged', { status: approval.documentStatus })
              }}
            </dd>
          </div>
        </dl>
        <!-- #53: an order's confirmation: the order as signed, its total
             against the threshold; it posts nothing. -->
        <OrderConfirmCard
          v-if="approval.action === 'confirm'"
          :approval="approval"
          :threshold="threshold"
          :company-currency="companyCurrency"
        />
        <DocumentContent
          v-else
          :snapshot="approval.snapshot"
          :warning="imbalance"
          :entered="entered"
          entered-on-approval
        >
          <!-- #96 (Product/UX r175 S3 1): just under the Remark it points
               to; outside what is signed. -->
          <template #after-fields>
            <ClaimReceiptsNote :claim="approval.claimReceipts" />
          </template>
        </DocumentContent>
      </Card>

      <!-- r36: what it posts, as signed; checked against the draft now. -->
      <SignedPosting :approval="approval" />

      <!-- #36: the files the draft was made from; part of what is approved
           when the snapshot signed them. -->
      <SourceFiles
        v-if="SOURCE_DOCUMENTS.includes(approval.schemaName)"
        :schema-name="approval.schemaName"
        :name="approval.name"
        :signed="signedSources(approval.snapshot)"
        on-approval
        boxed
      />

      <DecisionRecord
        v-if="approval.decision"
        :decision="approval.decision"
        :posted="approval.posted"
        :drafted-by="approval.draftedBy"
        :effective-status="approval.effectiveStatus"
        :again-via="approvalAgainVia(approval)"
        :newer="newerRequest"
      />

      <DecidePanel
        v-if="!reader && (approval.status === 'pending' || !approval.decision)"
        :id="approval.id"
        :status="approval.status"
        :blockers="blockers"
        :drafted-by="approval.draftedBy"
        :confirm="{
          kind: 'single',
          schemaName: approval.schemaName,
          name: approval.name,
          content: contentOf(approval.snapshot),
        }"
        @decided="decided"
      />
      <Alert v-else-if="!reader" tone="info" data-test="already">{{
        t('decide.already')
      }}</Alert>
    </template>
  </main>
</template>
