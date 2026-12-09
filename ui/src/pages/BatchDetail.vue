<script setup lang="ts">
/**
 * One batch: the stored summary, hash and integrity, warnings, the documents
 * in posting order with their stored snapshots, and the decision.
 * Loaded with ?snapshots=1: everything shown comes from what was hashed.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { draftedForText } from '../lib/credentials';
import {
  batchApproveBlockers,
  contentOf,
  decisionLabel,
  documentSummary,
  postingNotice,
  itemWarning,
  journalParty,
  settlesOf,
  summaryBalanceIssue,
  unbalancedDocuments,
  type Batch,
} from '../lib/view';
import { session, t, tn } from '../lib/session';
import { documentTypeName } from '../lib/docTypes';
import { amt, dateRange, when } from '../lib/format';
import { driftWords, itemStateText } from '../lib/drift';
import { api, handleError, token } from '../lib/useApi';
import {
  cashierName,
  draftedByText,
  requesterText,
} from '../lib/cashierNames';
import { ApiError, isTokenRefusal } from '../lib/api';
import {
  askedAgainWords,
  batchAgainVia,
  batchStopText,
  refusalText,
} from '../lib/ownDraft';
import { checkBuild } from '../lib/build';
import { fetchCreatingReason, type AgentActionsView } from '../lib/views';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Card from '../components/ui/Card.vue';
import Button from '../components/ui/Button.vue';
import DecidePanel from '../components/DecidePanel.vue';
import DecisionRecord from '../components/DecisionRecord.vue';
import DocumentContent from '../components/DocumentContent.vue';
import type { EnteredUnit } from '../lib/catalog';
import { fetchEntered } from '../lib/useEntered';
import SourceFiles from '../components/SourceFiles.vue';
import { signedSources } from '../lib/sources';
import DocumentLine from '../components/DocumentLine.vue';
import SettlesList from '../components/SettlesList.vue';
import ImportSourceNote from '../components/ImportSourceNote.vue';
import ClaimReceiptsNote from '../components/ClaimReceiptsNote.vue';
import StatusBadge from '../components/StatusBadge.vue';
import LapsedNote from '../components/LapsedNote.vue';
import PostsToDisabled from '../components/PostsToDisabled.vue';
import TillSectionCard from '../components/till/TillSectionCard.vue';
import { tillSectionOf } from '../lib/till';

const props = defineProps<{ id: string }>();

const batch = ref<Batch | null>(null);
/** #95 P2: an agent's request, whom it was drafted for (as the owner said). */
const draftedFor = computed(() =>
  batch.value ? draftedForText(batch.value) : null
);
const error = ref('');
const loading = ref(false);
const notice = ref('');
const open = ref<Set<number>>(new Set());
const checking = ref(false);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    // A new answer (after a decision): ask again for what is open.
    enteredAsked.clear();
    entered.value = new Map();
    batch.value = (await api.getBatch(token(), props.id)).batch;
  } catch (err) {
    error.value = handleError(err);
  } finally {
    loading.value = false;
  }
}

const issue = computed(() => (batch.value ? summaryBalanceIssue(batch.value.summary) : null));
const warnings = computed(() => (batch.value ? unbalancedDocuments(batch.value) : new Map()));
const blockers = computed(() => (batch.value ? batchApproveBlockers(batch.value) : []));
/**
 * #96 (Product/UX r175 S3 2): how many of the batch's claims have lines
 * without a receipt, said in the summary above the decision (the lines
 * themselves are in the documents below it).
 */
const claimsWithout = computed(
  () =>
    (batch.value?.items ?? []).filter(
      (i) => (i.claimReceipts?.withoutReceipt ?? 0) > 0
    ).length
);
const kinds = computed(() =>
  Object.entries(batch.value?.summary.bySchema ?? {})
    .map(([k, n]) => `${typeName(k)} × ${n}`)
    .join(', ')
);

// #17: an opened invoice's lines as entered, from its live document, only
// while the batch is current and the live hash is the item's (useEntered).
const entered = ref(new Map<number, (EnteredUnit | null)[]>());
const enteredAsked = new Set<number>();
watch([open, batch], async () => {
  const b = batch.value;
  if (!b) return;
  for (const item of b.items ?? []) {
    if (!open.value.has(item.position) || enteredAsked.has(item.position))
      continue;
    enteredAsked.add(item.position);
    const e = await fetchEntered({
      schemaName: item.schemaName,
      name: item.name,
      contentHash: item.contentHash,
      status: b.status,
      effectiveStatus: b.effectiveStatus,
      // The core's verdict for this item (listed in notCurrent if not).
      current: !(b.notCurrent ?? []).some(
        (x) => x.schemaName === item.schemaName && x.name === item.name
      ),
      snapshot: item.snapshot,
    });
    if (e) entered.value = new Map(entered.value).set(item.position, e);
  }
});

function toggle(position: number) {
  const next = new Set(open.value);
  if (next.has(position)) next.delete(position);
  else next.add(position);
  open.value = next;
}
function setAll(show: boolean) {
  open.value = new Set(show ? (batch.value?.items ?? []).map((i) => i.position) : []);
}

// The agent's step (submit_batch); a batch asked for in the UI (#11) is
// posted from here instead (ownPost).
/**
 * #87 S3 (lead r173): a till session's newer batch says who asked, for
 * whose draft, and why the batch it replaced didn't stand.
 */
const askedAgainText = computed(() => {
  const g = batch.value?.askedAgain;
  return g
    ? askedAgainWords(g, t, when, (w) => cashierName(w) ?? w)
    : '';
});
const posting = computed(() =>
  batch.value && !batch.value.draftedBy ? postingNotice(batch.value) : null
);
/**
 * #95: a viewer's sign-in reads the request and changes nothing: no
 * decide panel, Post or Ask again (absent, not disabled).
 */
const reader = computed(() => session.role === 'viewer');
const ownPost = computed(() => {
  const b = batch.value;
  return Boolean(!reader.value && b?.draftedBy && postingNotice(b));
});
const postingOwn = ref(false);
const postError = ref('');

async function postOwn() {
  const b = batch.value;
  if (!b) return;
  postingOwn.value = true;
  postError.value = '';
  try {
    const { result } = await api.postBatch(token(), b.id, session.name);
    await load();
    if (result.stoppedAt) {
      // #35: e.g. PERIOD_LOCKED. Not "posted": say how far it got and why.
      postError.value = batchStopText(result.posted, result.stoppedAt, t);
      await nextTick();
      document
        .querySelector<HTMLElement>('[data-test=own-post-error]')
        ?.focus();
      return;
    }
    notice.value = t('own.postedHere', { name: b.id });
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
const companyCurrency = computed(
  () => session.companyView?.currency ?? session.company?.currency ?? null
);
const lines = computed(
  () =>
    new Map(
      (batch.value?.items ?? []).map((i) => [
        i.position,
        documentSummary(i.snapshot, companyCurrency.value),
      ])
    )
);

/**
 * A journal entry with no remark shows, beside its party or first account
 * (never in their place: see lineParts), the agent's reason from the call
 * that created it, marked as the agent's words (it is not hashed).
 * Fetched once per document for this page, a few at a time, after the batch
 * is shown; never by the posting poll. A failure or no reason leaves the
 * snapshot's own line (party, else first account).
 */
const reasons = ref<Map<string, string>>(new Map());
const asked = new Set<string>();
const REASON_REQUESTS = 4;
async function loadReasons() {
  const b = batch.value;
  // #95: the agent's actions are no view of a viewer's (VIEWER_VIEWS): the
  // snapshot's own line.
  if (!b || reader.value) return;
  const wanted = (b.items ?? []).filter(
    (i) =>
      i.schemaName === 'JournalEntry' &&
      lines.value.get(i.position)?.needsReason &&
      !asked.has(i.name)
  );
  for (const i of wanted) asked.add(i.name);
  const queue = [...wanted];
  const worker = async () => {
    for (let i = queue.shift(); i; i = queue.shift()) {
      const name = i.name;
      try {
        const reason = await fetchCreatingReason(
          (params) =>
            api.view<AgentActionsView>(token(), 'agent-actions', params),
          'JournalEntry',
          name
        );
        if (reason) reasons.value = new Map(reasons.value).set(name, reason);
      } catch {
        // Keep the snapshot's own line.
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(REASON_REQUESTS, queue.length) }, worker)
  );
}

/** After deciding, keyboard focus goes to what was recorded. */
async function focusNotice() {
  await nextTick();
  document.querySelector<HTMLElement>('[data-test=notice]')?.focus();
}

async function decided(replayed: boolean) {
  await load();
  const d = batch.value?.decision;
  notice.value = replayed
    ? t('decide.replayed')
    : d
    ? t('decide.recorded', {
        decision: t(`decision.${d.decision}`),
        who: d.approverId,
        kind: t(decisionLabel(d).key),
      })
    : '';
  void focusNotice();
  watchPosting();
}

/**
 * Approved but not all posted: the agent posts it (submit_batch). Re-read
 * the batch's state (not its snapshots) every few seconds, so "Posted n of
 * N" advances on its own, for up to ten minutes; "Check again" any time.
 */
const POLL_MS = 5000;
const POLL_FOR_MS = 10 * 60 * 1000;
let timer: ReturnType<typeof setInterval> | null = null;
let pollUntil = 0;
async function checkPosting() {
  if (!batch.value || checking.value) return;
  checking.value = true;
  try {
    const fresh = (await api.getBatchItems(token(), props.id)).batch;
    const posted = new Map((fresh.items ?? []).map((i) => [i.position, i.posted]));
    batch.value = {
      ...batch.value,
      status: fresh.status,
      effectiveStatus: fresh.effectiveStatus,
      posted: fresh.posted,
      decision: fresh.decision,
      lapsed: fresh.lapsed,
      submitRefusals: fresh.submitRefusals,
      // r45: an account enabled again (or disabled) since the page opened.
      postsToDisabled: fresh.postsToDisabled,
      items: batch.value.items?.map((i) => ({
        ...i,
        posted: posted.get(i.position) ?? i.posted,
      })),
    };
  } catch (err) {
    error.value = handleError(err);
    stopPolling();
  } finally {
    checking.value = false;
  }
  if (!posting.value) stopPolling();
}
function stopPolling() {
  if (timer) clearInterval(timer);
  timer = null;
}
function watchPosting() {
  stopPolling();
  if (!posting.value) return;
  pollUntil = Date.now() + POLL_FOR_MS;
  timer = setInterval(() => {
    if (Date.now() > pollUntil) return stopPolling();
    if (!document.hidden) {
      void checkPosting();
      // Posting can follow a rebuild: an old bundle must not go on reporting.
      void checkBuild();
    }
  }, POLL_MS);
}

onMounted(async () => {
  await load();
  void loadReasons();
  watchPosting();
});
onUnmounted(stopPolling);
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4">
    <router-link to="/approvals" class="link"
      >← {{ t('app.back') }}</router-link
    >
    <Alert v-if="error" tone="error">{{ error }}</Alert>
    <Skeleton v-if="loading && !batch" :label="t('app.loading')" :lines="4" />

    <template v-if="batch">
      <header class="space-y-2">
        <div class="flex flex-wrap items-center gap-3">
          <h1 class="text-2xl font-semibold">
            {{ t('batch.title', { id: batch.id }) }}
          </h1>
          <StatusBadge
            :status="batch.status"
            :effective-status="batch.effectiveStatus"
          />
        </div>
        <p class="font-medium">{{ t('batch.action') }}</p>
        <p class="text-text-muted">
          {{
            t('batch.requested', {
              who: requesterText(batch.requestedBy),
              at: when(batch.requestedAt),
            })
          }}
        </p>
        <p v-if="batch.draftedBy" class="font-medium" data-test="drafted-by">
          {{
            draftedByText(
              batch.draftedBy,
              Boolean(tillSectionOf(batch.summary)) ||
                batch.requestedBy.startsWith('till:')
            )
          }}
        </p>
        <p
          v-if="draftedFor"
          class="text-text-muted"
          :data-for="batch.draftedFor ?? ''"
          data-test="drafted-for"
        >
          {{ t(draftedFor.key, draftedFor.params) }}
        </p>
        <p class="break-words">
          <span class="text-text-muted"
            >{{
              t(batch.draftedBy ? 'own.reasonLabel' : 'batch.reason')
            }}:</span
          >
          {{ batch.requestReason }}
        </p>
      </header>

      <Alert v-if="askedAgainText" tone="info" data-test="asked-again-by">{{
        askedAgainText
      }}</Alert>
      <LapsedNote
        :lapsed="batch.lapsed"
        :refusals="batch.submitRefusals ?? []"
        batch
      />
      <!-- r45: before Post (or the decision), what posts to a disabled
           account; Post stays: enabling it lets it post. -->
      <PostsToDisabled :record="batch" :items="batch.postsToDisabled" batch />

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
      <Alert
        v-if="postError"
        tone="error"
        tabindex="-1"
        data-test="own-post-error"
        >{{ postError }}</Alert
      >
      <Alert v-if="posting" tone="info" data-test="posting">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span>{{
            t(posting.key, {
              posted: posting.posted,
              documents: posting.documents,
              tool: 'submit_batch',
            })
          }}</span>
          <Button
            variant="outline"
            size="sm"
            :disabled="checking"
            data-test="posting-check"
            @click="checkPosting"
          >
            {{ t('posting.check') }}
          </Button>
        </div>
      </Alert>

      <!-- Warnings first: they must be impossible to miss. -->
      <Alert v-if="issue" tone="error" data-test="unbalanced">
        <p class="font-bold text-lg">
          ⚠
          {{
            t('batch.unbalanced', {
              debit: amt(issue.debit),
              credit: amt(issue.credit),
              difference: amt(issue.difference),
            })
          }}
        </p>
        <p v-if="batch.summary.partial.length">
          {{
            t('batch.unbalancedPartial', {
              count: batch.summary.partial.length,
            })
          }}
        </p>
      </Alert>
      <Alert v-if="warnings.size" tone="error" data-test="unbalanced-docs">
        <p class="font-bold text-lg">
          ⚠ {{ t('batch.unbalancedDocs', { count: warnings.size }) }}
        </p>
        <ul class="list-disc pl-5">
          <li v-for="w in warnings.values()" :key="`${w.schemaName} ${w.name}`">
            {{ typeName(w.schemaName) }} {{ w.name
            }}<template v-if="w.debit || w.credit"
              >:
              {{
                t('doc.unbalanced', {
                  debit: amt(w.debit),
                  credit: amt(w.credit),
                })
              }}</template
            >
            <span v-if="w.cause" class="block text-sm">{{ w.cause }}</span>
          </li>
        </ul>
      </Alert>
      <Alert v-if="!batch.integrity.ok" tone="error" data-test="integrity-bad">
        <strong>{{
          t('batch.integrityBad', { problem: batch.integrity.problem ?? '' })
        }}</strong>
      </Alert>
      <!-- r29: not on a superseded batch: it was asked again already. -->
      <Alert
        v-if="
          batch.notCurrent?.length &&
          !batch.supersededBy &&
          batch.effectiveStatus !== 'superseded'
        "
        tone="warn"
        data-test="not-current"
      >
        <p class="font-semibold">
          {{ t('batch.notCurrent', { count: batch.notCurrent.length }) }}
        </p>
        <ul class="list-disc pl-5">
          <li
            v-for="n in batch.notCurrent.slice(0, 20)"
            :key="`${n.schemaName} ${n.name}`"
          >
            {{ typeName(n.schemaName) }} {{ n.name }}:
            {{ itemStateText(n.status, t)
            }}<template v-if="n.pricingDrift?.length">
              ({{
                driftWords(n.pricingDriftFacts, n.pricingDrift, t)
              }})</template
            >
          </li>
        </ul>
      </Alert>

      <!-- #21: a till session's batch: its till section, as stored. -->
      <TillSectionCard
        v-if="tillSectionOf(batch.summary)"
        :section="tillSectionOf(batch.summary)!"
        source="stored"
        opening
      />

      <Card class="p-4 sm:p-6 space-y-3">
        <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
          <div class="flex gap-2">
            <dt class="text-text-muted">{{ t('batch.documents') }}:</dt>
            <dd>
              {{ tn('count.document', batch.documents) }} ({{ kinds }}) ·
              {{
                t('batch.posted', {
                  posted: batch.posted,
                  documents: batch.documents,
                })
              }}
              <span
                v-if="claimsWithout"
                class="block text-status-warn-fg"
                data-test="batch-claims-without-receipt"
                >{{ tn('claimReceipts.batch', claimsWithout) }}</span
              >
            </dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted">{{ t('batch.dates') }}:</dt>
            <dd>
              {{
                dateRange(
                  batch.summary.dateRange.from,
                  batch.summary.dateRange.to
                )
              }}
            </dd>
          </div>
          <div class="flex gap-2 sm:col-span-2 min-w-0">
            <dt class="text-text-muted shrink-0">{{ t('batch.hash') }}:</dt>
            <dd class="mono text-sm min-w-0" data-test="batch-hash">
              {{ batch.batchHash }}
            </dd>
          </div>
          <div class="flex gap-2 sm:col-span-2">
            <dt class="text-text-muted shrink-0">
              {{ t('batch.integrity') }}:
            </dt>
            <dd
              :class="
                batch.integrity.ok
                  ? 'text-status-success-fg'
                  : 'text-status-danger-fg font-bold'
              "
            >
              {{
                batch.integrity.ok
                  ? '✓ ' + t('batch.integrityOk')
                  : t('batch.integrityBad', {
                      problem: batch.integrity.problem ?? '',
                    })
              }}
            </dd>
          </div>
        </dl>

        <h2 class="font-semibold text-lg">{{ t('batch.summary') }}</h2>
        <div class="overflow-x-auto">
          <table class="tbl" data-test="summary">
            <thead>
              <tr>
                <th>{{ t('batch.col.account') }}</th>
                <th class="num">{{ t('batch.col.debit') }}</th>
                <th class="num">{{ t('batch.col.credit') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in batch.summary.accounts" :key="a.account">
                <td>{{ a.account }}</td>
                <td class="num">{{ amt(a.debit, null, true) }}</td>
                <td class="num">{{ amt(a.credit, null, true) }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr
                :class="
                  issue
                    ? 'bg-status-danger-surface text-status-danger-fg font-bold'
                    : 'font-semibold'
                "
                data-test="summary-total"
              >
                <td>
                  {{ t('batch.total') }}
                  <span v-if="issue" class="ml-1"
                    >⚠ {{ t('flag.unbalanced') }}</span
                  >
                </td>
                <td class="num">{{ amt(batch.summary.totals.debit) }}</td>
                <td class="num">{{ amt(batch.summary.totals.credit) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div
          v-if="batch.summary.partial.length"
          class="text-sm text-text-muted"
        >
          <p class="font-semibold">{{ t('batch.partial') }}:</p>
          <ul class="list-disc pl-5">
            <li
              v-for="p in batch.summary.partial"
              :key="`${p.schemaName} ${p.name}`"
            >
              {{ typeName(p.schemaName) }} {{ p.name }}: {{ p.note }}
            </li>
          </ul>
        </div>
      </Card>

      <DecisionRecord
        v-if="batch.decision"
        :decision="batch.decision"
        :drafted-by="batch.draftedBy"
        :effective-status="batch.effectiveStatus"
        :again-via="batchAgainVia(batch)"
        :till-session="tillSectionOf(batch.summary)?.session ?? null"
        :newer="batch.supersededBy ?? null"
      />

      <!-- r29: a superseded batch offers nothing: its replacement is decided. -->
      <Alert
        v-if="batch.supersededBy || batch.effectiveStatus === 'superseded'"
        tone="info"
        data-test="superseded"
      >
        {{ t('batch.superseded') }}
        <template v-if="batch.supersededBy"
          >{{ ' '
          }}<router-link
            class="link id"
            :to="{ name: 'detail', params: { id: batch.supersededBy } }"
            >{{ batch.supersededBy }}</router-link
          ></template
        >
      </Alert>
      <DecidePanel
        v-else-if="!reader && (batch.status === 'pending' || !batch.decision)"
        :id="batch.id"
        :status="batch.status"
        :blockers="blockers"
        :drafted-by="batch.draftedBy"
        :confirm="{
          kind: 'batch',
          documents: batch.documents,
          debit: batch.summary.totals.debit,
          credit: batch.summary.totals.credit,
        }"
        @decided="decided"
      />
      <Alert v-else-if="!reader" tone="info" data-test="already">{{
        t('decide.already')
      }}</Alert>

      <Card class="p-4 sm:p-6 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold text-lg">{{ t('batch.docList') }}</h2>
          <div class="flex gap-2">
            <Button variant="outline" size="sm" @click="setAll(true)">
              {{ t('batch.expandAll') }}
            </Button>
            <Button variant="outline" size="sm" @click="setAll(false)">
              {{ t('batch.collapseAll') }}
            </Button>
          </div>
        </div>
        <ol class="divide-y divide-border-subtle" data-test="items">
          <li
            v-for="item in batch.items ?? []"
            :key="item.position"
            class="py-2"
            :data-name="item.name"
          >
            <button
              class="
                w-full
                text-left
                flex flex-wrap
                items-center
                gap-x-3 gap-y-1
              "
              :aria-expanded="open.has(item.position)"
              @click="toggle(item.position)"
            >
              <span class="num w-8 text-text-muted">{{ item.position }}</span>
              <span class="font-medium"
                >{{ typeName(item.schemaName, contentOf(item.snapshot)) }}
                <span class="id">{{ item.name }}</span></span
              >
              <DocumentLine
                v-if="lines.get(item.position)"
                :line="lines.get(item.position)!"
                :reason="reasons.get(item.name) ?? null"
                :full="open.has(item.position)"
              />
              <Badge
                v-if="itemWarning(warnings, item)"
                variant="danger"
                data-test="item-unbalanced"
                >⚠ {{ t('doc.unbalancedShort') }}</Badge
              >
              <span class="ml-3 text-sm link">{{
                open.has(item.position) ? t('batch.close') : t('batch.open')
              }}</span>
              <span
                class="
                  w-full
                  flex flex-wrap
                  gap-x-3
                  pl-11
                  text-xs text-text-muted
                "
              >
                <span class="mono" data-test="item-hash"
                  >{{ item.contentHash.slice(0, 16) }}…</span
                >
                <span v-if="item.posted" class="text-status-success-fg"
                  >{{ t('batch.col.posted') }} {{ when(item.posted.at) }}</span
                >
              </span>
            </button>
            <!-- Outside the toggle: each invoice is a link of its own. -->
            <SettlesList
              v-if="settlesOf(batch.summary, item).length"
              :settles="settlesOf(batch.summary, item)"
              :entry-party="journalParty(item.snapshot)"
              :party-shown="
                lines.get(item.position)?.what === journalParty(item.snapshot)
              "
              class="mt-1 pl-0 sm:pl-11"
            />
            <!-- #22: outside the toggle and the content: not what is signed. -->
            <ImportSourceNote
              v-if="item.importSource"
              :source="item.importSource"
              class="mt-1 ml-0 sm:ml-11"
            />
            <!-- #96: a claim's lines without a receipt (not signed). -->
            <ClaimReceiptsNote
              :claim="item.claimReceipts"
              class="mt-1 ml-0 sm:ml-11"
            />
            <div v-if="open.has(item.position)" class="mt-2 pl-0 sm:pl-11">
              <DocumentContent
                v-if="item.snapshot"
                :snapshot="item.snapshot"
                :warning="itemWarning(warnings, item)"
                :entered="entered.get(item.position) ?? null"
                entered-on-approval
              />
              <SourceFiles
                v-if="item.snapshot"
                class="mt-3"
                :schema-name="item.schemaName"
                :name="item.name"
                :signed="signedSources(item.snapshot)"
                on-approval
              />
              <p v-else class="text-text-muted">{{ t('batch.noSnapshot') }}</p>
            </div>
          </li>
        </ol>
      </Card>
    </template>
  </main>
</template>
