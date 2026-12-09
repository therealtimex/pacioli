<script setup lang="ts">
/**
 * #95 (lead ui r138, core-dev's contract at issue/95-viewers a1f0112d):
 * Settings → Sign-ins, the owner's only (the company's approver key).
 * - The owner's name: what the owner key decides under as a Human
 *   (`ownerApproverName`, a setting).
 * - The list (GET /api/approvals/credentials), oldest first: name, kind,
 *   when made and by whom, and a revoked one's when, by whom and why.
 *   Never a token.
 * - Make (POST): a named approver (decides, posts and drafts as their own
 *   name) or a viewer (reads the books). The token is shown once, in a
 *   dialog, with Copy and "This is shown once…"; closing it drops it.
 * - Revoke (POST …/revoke) with a reason; a named approver's approved,
 *   unposted requests lapse, and the page lists them, each linked.
 * - Reads (GET …/reads): what a sign-in read, newest first, 100 a page.
 *   r139 (Product/UX S3 1): each in words, per view; alike reads in a row
 *   one line; the app's own reads (sign-in, the company, the menu's count)
 *   hidden until asked for. The record stays complete.
 * - Revoke: r139 (S4 4) names what would lapse before you confirm.
 * - Whom the agent drafts for (`agentDraftsFor`, P2; core-dev 0cd70773):
 *   the owner or a live named approver, or not said; warned when a second
 *   approver is required and it isn't said.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  draftsForChoices,
  draftsForUnsaid,
  foldReads,
  LAPSE_STATUSES,
  lapsedLink,
  lapsesOf,
  nameIssue,
  NAME_MAX,
  READS_PAGE,
  readKindOf,
  readsPages,
  readText,
  type Credential,
  type CredentialRead,
  type LapsedRequest,
} from '../lib/credentials';
import { documentTypeName } from '../lib/docTypes';
import { focusAfter } from '../lib/focusHeading';
import { ownerAct } from '../lib/companies';
import { when, whenBare, zoned } from '../lib/format';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Textarea from '../components/ui/Textarea.vue';

usePageTitle(() => t('credentials.title'));
const list = useLoad(async () => (await api.credentials(token())).credentials);
onMounted(list.load);
/** Oldest first, whatever order the server gives. */
const credentials = computed<Credential[]>(() =>
  [...(list.data.value ?? [])].sort(
    (a, b) =>
      (a.madeAt ?? '').localeCompare(b.madeAt ?? '') ||
      a.id.localeCompare(b.id)
  )
);
const notice = ref('');

// ------------------------------------------------------- the owner's name
const settings = useLoad(async () => (await api.approvalSettings(token())).settings);
onMounted(() => void settings.load());
/** Null until the owner sets it (and on a server that doesn't say it yet). */
const ownerName = computed(() => settings.data.value?.ownerApproverName ?? null);
const nameDraft = ref('');
const nameReason = ref('');
const nameEditing = ref(false);
const nameTried = ref(false);
const nameSending = ref(false);
const nameError = ref('');
const nameIssues = computed(() => {
  if (!nameTried.value) return {} as Record<string, string>;
  const out: Record<string, string> = {};
  const n = nameIssue(nameDraft.value);
  if (n) out.name = n;
  if (!nameReason.value.trim()) out.reason = 'credentials.reasonRequired';
  return out;
});
function editName() {
  nameDraft.value = ownerName.value ?? session.name;
  nameReason.value = '';
  nameTried.value = false;
  nameError.value = '';
  nameEditing.value = true;
  void focusAfter('#credentials-owner-name');
}
async function saveName() {
  nameTried.value = true;
  nameError.value = '';
  if (Object.keys(nameIssues.value).length) {
    void focusAfter(
      nameIssues.value.name ? '#credentials-owner-name' : '#credentials-owner-reason'
    );
    return;
  }
  nameSending.value = true;
  try {
    const name = nameDraft.value.normalize('NFC').trim();
    await api.setApprovalSettings(token(), {
      ownerApproverName: name,
      ...ownerAct(session.name, nameReason.value),
    });
    nameEditing.value = false;
    notice.value = t('credentials.owner.saved', { name });
    await settings.load();
    void focusAfter('[data-test="credentials-notice"]');
  } catch (err) {
    nameError.value = handleError(err);
  } finally {
    nameSending.value = false;
  }
}

// ------------------------------------------------- whom the agent drafts for
/** Undefined: an older server that doesn't have the setting (not shown). */
const draftsFor = computed(() => settings.data.value?.agentDraftsFor);
const draftsForWarn = computed(
  () => !!settings.data.value && draftsForUnsaid(settings.data.value)
);
const choices = computed(() => {
  const out = draftsForChoices(credentials.value);
  // The one said, though revoked since: kept, so the form shows it.
  if (draftsFor.value && !out.includes(draftsFor.value))
    out.push(draftsFor.value);
  return out;
});
const credentialById = (id: string) =>
  credentials.value.find((c) => c.id === id) ?? null;
/** "You (the owner)", or a named approver's name and id. */
function choiceText(id: string): string {
  if (id === 'owner') return t('credentials.draftsFor.owner');
  const c = credentialById(id);
  return c ? `${c.fullName} (${id})` : id;
}
/** The same inside a sentence ("for you, the owner"). */
const choiceInline = (id: string) =>
  id === 'owner' ? t('credentials.draftsFor.ownerInline') : choiceText(id);
const draftsForText = computed(() => {
  const v = draftsFor.value;
  if (!v) return t('credentials.draftsFor.unset');
  const c = v === 'owner' ? null : credentialById(v);
  const said = t('credentials.draftsFor.is', { who: choiceInline(v) });
  return c?.revokedAt
    ? `${said} ${t('credentials.draftsFor.revoked', { at: when(c.revokedAt) })}`
    : said;
});
const draftsEditing = ref(false);
/** '' is "not said" (null to the server). */
const draftsDraft = ref('');
const draftsReason = ref('');
const draftsTried = ref(false);
const draftsSending = ref(false);
const draftsError = ref('');
function editDraftsFor() {
  draftsDraft.value = draftsFor.value ?? '';
  draftsReason.value = '';
  draftsTried.value = false;
  draftsError.value = '';
  draftsEditing.value = true;
  void focusAfter('[data-test="credentials-drafts-for-form"] input');
}
async function saveDraftsFor() {
  draftsTried.value = true;
  draftsError.value = '';
  if (!draftsReason.value.trim()) {
    void focusAfter('#credentials-drafts-for-reason');
    return;
  }
  draftsSending.value = true;
  try {
    const value = draftsDraft.value || null;
    await api.setApprovalSettings(token(), {
      agentDraftsFor: value,
      ...ownerAct(session.name, draftsReason.value),
    });
    draftsEditing.value = false;
    notice.value = value
      ? t('credentials.draftsFor.saved', { who: choiceInline(value) })
      : t('credentials.draftsFor.cleared');
    await settings.load();
    void focusAfter('[data-test="credentials-notice"]');
  } catch (err) {
    draftsError.value = handleError(err);
  } finally {
    draftsSending.value = false;
  }
}

// ------------------------------------------------------------------- make
const fullName = ref('');
const kind = ref<'approver' | 'viewer'>('approver');
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const sendError = ref('');
const issues = computed(() => {
  if (!tried.value) return {} as Record<string, string>;
  const out: Record<string, string> = {};
  const n = nameIssue(fullName.value);
  if (n) out.fullName = n;
  if (!reason.value.trim()) out.reason = 'credentials.reasonRequired';
  return out;
});
/** The new sign-in: in this dialog only, dropped when it closes. */
const made = ref<{
  name: string;
  kind: 'approver' | 'viewer';
  token: string;
  /** As a first cashier (#65): the agent now needs its own key. */
  agentKeyNow: boolean;
} | null>(null);
const copied = ref('');
const agentStep = ref(false);

async function create() {
  tried.value = true;
  sendError.value = '';
  if (Object.keys(issues.value).length) {
    void focusAfter(
      issues.value.fullName ? '#credentials-name' : '#credentials-reason'
    );
    return;
  }
  sending.value = true;
  try {
    const r = await api.newCredential(token(), {
      ...ownerAct(session.name, reason.value),
      kind: kind.value,
      fullName: fullName.value.normalize('NFC').trim(),
    });
    made.value = {
      name: r.credential.fullName,
      kind: r.credential.kind,
      token: r.token,
      agentKeyNow: r.agentTokenNowRequired === true,
    };
    copied.value = '';
    fullName.value = '';
    reason.value = '';
    tried.value = false;
    await list.load();
  } catch (err) {
    sendError.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
async function copyToken() {
  if (!made.value) return;
  try {
    await navigator.clipboard.writeText(made.value.token);
    copied.value = t('setup.claim.copied');
  } catch {
    copied.value = t('setup.claim.copyFailed');
  }
}
/** Closed (or the page left): the token is gone. */
function dropMade() {
  made.value = null;
  copied.value = '';
}
function closeMade() {
  const m = made.value;
  dropMade();
  if (!m) return;
  if (m.agentKeyNow) {
    agentStep.value = true;
    void focusAfter('[data-test="credentials-agent-connect"]');
    return;
  }
  notice.value = t(`credentials.made.added.${m.kind}`, { name: m.name });
  void focusAfter('[data-test="credentials-notice"]');
}
onBeforeUnmount(dropMade);

// ----------------------------------------------------------------- revoke
const revoking = ref<Credential | null>(null);
const revokeReason = ref('');
const revokeTried = ref(false);
const revokeSending = ref(false);
const revokeError = ref('');
/** What the last revoke lapsed: each needs a new decision. */
const lapsed = ref<{ name: string; requests: LapsedRequest[] } | null>(null);
/**
 * r139 (Product/UX S4 4): what this revoke would lapse, said before you
 * confirm: r94's list on the row, or (an older server) looked up in the
 * inbox, and said to be a look-up. Null: nothing to say (a viewer), or the
 * look-up failed.
 */
const revokeLapses = ref<{ ids: string[]; lookup: boolean } | null>(null);
let lapsesAsk = 0;
async function loadLapses(c: Credential) {
  const ask = ++lapsesAsk;
  revokeLapses.value = null;
  if (c.kind !== 'approver') return;
  if (c.openApprovals) {
    revokeLapses.value = { ids: [...c.openApprovals].sort(), lookup: false };
    return;
  }
  try {
    const pages = await Promise.all(
      LAPSE_STATUSES.map((status) =>
        api.listInbox(token(), {
          waiting: false,
          order: 'desc',
          status,
          limit: 500,
          offset: 0,
        })
      )
    );
    if (ask !== lapsesAsk) return;
    revokeLapses.value = {
      ids: lapsesOf(
        c.id,
        pages.flatMap((p) => p.requests)
      ),
      lookup: true,
    };
  } catch {
    // Not known: the dialog's general words stand.
  }
}
const lapsesText = computed(() => {
  const c = revoking.value;
  const l = revokeLapses.value;
  if (!c || !l) return '';
  return l.ids.length
    ? tn('credentials.revokeLapses', l.ids.length, {
        name: c.fullName,
        ids: l.ids.join(', '),
      })
    : t('credentials.revokeLapsesNone', { name: c.fullName });
});
function askRevoke(c: Credential) {
  revoking.value = c;
  revokeReason.value = '';
  revokeTried.value = false;
  revokeError.value = '';
  void loadLapses(c);
}
async function sendRevoke() {
  const c = revoking.value;
  if (!c) return;
  revokeTried.value = true;
  revokeError.value = '';
  if (!revokeReason.value.trim()) {
    void focusAfter('#credentials-revoke-reason');
    return;
  }
  revokeSending.value = true;
  try {
    const r = await api.revokeCredential(
      token(),
      c.id,
      ownerAct(session.name, revokeReason.value)
    );
    revoking.value = null;
    notice.value = t('credentials.revoked', { name: c.fullName });
    lapsed.value = r.lapsed.length
      ? { name: c.fullName, requests: r.lapsed }
      : null;
    await list.load();
    void focusAfter(
      r.lapsed.length
        ? '[data-test="credentials-lapsed"]'
        : '[data-test="credentials-notice"]'
    );
  } catch (err) {
    revokeError.value = handleError(err);
  } finally {
    revokeSending.value = false;
  }
}
const requestText = (r: LapsedRequest) =>
  `${r.id}: ${documentTypeName(t, r.schemaName)} ${r.name}`;

// ------------------------------------------------------------------ reads
const reading = ref<Credential | null>(null);
const readsOffset = ref(0);
const reads = ref<{
  total: number;
  /** r94: the app's own reads the server left out; undefined: older. */
  hidden?: number;
  reads: CredentialRead[];
} | null>(null);
/** r139 (S3 1): the app's own reads hidden (the default) or shown. */
const readsBackground = ref<'hide' | 'show'>('hide');
const readsLoading = ref(false);
const readsError = ref('');
async function loadReads() {
  const c = reading.value;
  if (!c) return;
  readsLoading.value = true;
  readsError.value = '';
  try {
    const r = await api.credentialReads(
      token(),
      c.id,
      readsOffset.value,
      READS_PAGE,
      readsBackground.value
    );
    if (reading.value?.id === c.id)
      reads.value = { total: r.total, hidden: r.hidden, reads: r.reads };
  } catch (err) {
    readsError.value = handleError(err);
  } finally {
    readsLoading.value = false;
  }
}
function openReads(c: Credential) {
  reading.value = c;
  readsOffset.value = 0;
  readsBackground.value = 'hide';
  reads.value = null;
  void loadReads();
}
function showBackground(show: boolean) {
  readsBackground.value = show ? 'show' : 'hide';
  readsOffset.value = 0;
  void loadReads();
}
/**
 * What the table lists: the server's page, the app's own reads left out
 * here too when an older server sent them anyway, alike reads in a row
 * folded. `hidden`: how many of the app's own are left out.
 */
const readRows = computed(() => {
  const r = reads.value;
  if (!r) return { rows: [], hidden: 0 };
  const hiding = readsBackground.value === 'hide';
  const own = hiding && r.hidden === undefined
    ? r.reads.filter((x) => readKindOf(x).background)
    : [];
  const shown = own.length ? r.reads.filter((x) => !own.includes(x)) : r.reads;
  return {
    rows: foldReads(shown),
    hidden: hiding ? (r.hidden ?? 0) + own.length : 0,
  };
});
function closeReads() {
  reading.value = null;
  reads.value = null;
}
const pager = computed(() =>
  readsPages(reads.value?.total ?? 0, readsOffset.value)
);
function readsPage(step: number) {
  readsOffset.value = Math.max(0, readsOffset.value + step * READS_PAGE);
  void loadReads();
}
const queryText = (q: Record<string, unknown> | null) =>
  q
    ? Object.entries(q)
        .map(([k, v]) => `${k}=${String(v)}`)
        .join(' · ')
    : '';
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="credentials">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('credentials.title') }}</h1>
      <p class="text-text-muted">{{ t('credentials.intro') }}</p>
    </div>
    <Alert v-if="list.error.value" tone="error">{{ list.error.value }}</Alert>
    <Alert
      v-if="notice"
      tone="ok"
      tabindex="-1"
      data-test="credentials-notice"
      >{{ notice }}</Alert
    >
    <Alert
      v-if="lapsed"
      tone="warn"
      tabindex="-1"
      data-test="credentials-lapsed"
    >
      <p class="font-semibold">
        {{ t('credentials.lapsed', { name: lapsed.name }) }}
      </p>
      <ul class="list-disc pl-5">
        <li
          v-for="r in lapsed.requests"
          :key="r.id"
          class="break-words"
          :data-id="r.id"
          data-test="credentials-lapsed-item"
        >
          <router-link :to="lapsedLink(r)" class="link">{{
            requestText(r)
          }}</router-link>
        </li>
      </ul>
    </Alert>
    <Alert v-if="agentStep" tone="warn" data-test="credentials-agent-note">
      <h2 class="font-semibold">{{ t('cashiers.agent.stepTitle') }}</h2>
      <p>{{ t('credentials.agentNow') }}</p>
      <Button
        class="mt-2"
        size="sm"
        :to="{ name: 'agent-key' }"
        data-test="credentials-agent-connect"
        >{{ t('agentAccess.do.connect') }}</Button
      >
    </Alert>

    <!-- The owner's name: what the owner key decides under as a Human. -->
    <Card class="p-4 sm:p-6 space-y-3" data-test="credentials-owner">
      <h2 class="font-semibold text-lg">{{ t('credentials.owner.title') }}</h2>
      <p class="text-sm text-text-muted">{{ t('credentials.owner.intro') }}</p>
      <Skeleton
        v-if="settings.loading.value && !settings.data.value"
        :label="t('app.loading')"
        :lines="1"
      />
      <template v-else-if="!nameEditing">
        <p class="break-words" data-test="credentials-owner-name">
          {{
            ownerName
              ? t('credentials.owner.is', { name: ownerName })
              : t('credentials.owner.unset')
          }}
        </p>
        <Button
          variant="outline"
          size="sm"
          data-test="credentials-owner-edit"
          @click="editName"
          >{{
            ownerName
              ? t('credentials.owner.change')
              : t('credentials.owner.set')
          }}</Button
        >
      </template>
      <form
        v-else
        class="space-y-3"
        novalidate
        data-test="credentials-owner-form"
        @submit.prevent="saveName"
      >
        <div class="space-y-1">
          <Label for="credentials-owner-name">{{
            t('credentials.owner.name')
          }}</Label>
          <Input
            id="credentials-owner-name"
            v-model="nameDraft"
            autocomplete="off"
            :maxlength="NAME_MAX"
            :aria-invalid="!!nameIssues.name"
            data-test="credentials-owner-input"
          />
          <FieldError v-if="nameIssues.name" field="ownerName">{{
            t(nameIssues.name)
          }}</FieldError>
        </div>
        <div class="space-y-1">
          <Label for="credentials-owner-reason">{{
            t('companies.act.reason')
          }}</Label>
          <Textarea
            id="credentials-owner-reason"
            v-model="nameReason"
            rows="2"
            :aria-invalid="!!nameIssues.reason"
            data-test="credentials-owner-reason"
          />
          <FieldError v-if="nameIssues.reason" field="ownerReason">{{
            t(nameIssues.reason)
          }}</FieldError>
        </div>
        <Alert
          v-if="nameError"
          tone="error"
          data-test="credentials-owner-error"
          >{{ nameError }}</Alert
        >
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="nameSending"
            data-test="credentials-owner-save"
            >{{ t('credentials.owner.save') }}</Button
          >
          <Button
            variant="outline"
            :disabled="nameSending"
            data-test="credentials-owner-cancel"
            @click="nameEditing = false"
            >{{ t('decide.cancel') }}</Button
          >
        </div>
      </form>
    </Card>

    <Skeleton
      v-if="list.loading.value && !list.data.value"
      :label="t('app.loading')"
      :lines="3"
    />
    <Card v-if="list.data.value" class="p-4 sm:p-6 space-y-3">
      <h2 class="font-semibold text-lg">{{ t('credentials.list') }}</h2>
      <EmptyState v-if="!credentials.length" icon="folder-open">{{
        t('credentials.none')
      }}</EmptyState>
      <table
        v-else
        class="tbl tbl-cards"
        role="table"
        data-test="credentials-table"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('credentials.col.name') }}</th>
            <th role="columnheader">{{ t('credentials.col.kind') }}</th>
            <th role="columnheader">{{ t('credentials.col.made') }}</th>
            <th role="columnheader">{{ t('credentials.col.state') }}</th>
            <th role="columnheader">
              <span class="sr-only">{{ t('companies.col.actions') }}</span>
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="c in credentials"
            :key="c.id"
            role="row"
            :data-id="c.id"
            :data-kind="c.kind"
            data-test="credentials-row"
          >
            <td role="cell" class="break-words">
              {{ c.fullName }}
              <span class="block text-xs text-text-muted id">{{ c.id }}</span>
            </td>
            <td role="cell" :data-label="t('credentials.col.kind')">
              <Badge
                :variant="c.kind === 'approver' ? 'info' : 'outline'"
                data-test="credentials-kind"
                >{{ t(`credentials.kind.${c.kind}`) }}</Badge
              >
            </td>
            <td role="cell" :data-label="t('credentials.col.made')">
              {{
                t('credentials.madeBy', {
                  at: when(c.madeAt),
                  by: c.madeBy ?? '—',
                })
              }}
            </td>
            <td
              role="cell"
              class="break-words"
              :data-label="t('credentials.col.state')"
              data-test="credentials-state"
            >
              <template v-if="c.revokedAt">{{
                t('credentials.revokedAt', {
                  at: when(c.revokedAt),
                  by: c.revokedBy ?? '—',
                  reason: c.revokeReason ?? '',
                })
              }}</template>
              <template v-else>{{ t('credentials.active') }}</template>
            </td>
            <td role="cell" :data-label="t('companies.col.actions')">
              <div class="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  data-test="credentials-reads"
                  @click="openReads(c)"
                  >{{ t('credentials.reads.open') }}</Button
                >
                <Button
                  v-if="!c.revokedAt"
                  variant="outline"
                  size="sm"
                  data-test="credentials-revoke"
                  @click="askRevoke(c)"
                  >{{ t('credentials.revoke') }}</Button
                >
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </Card>

    <!-- #95 P2: whom the agent drafts for (the owner's statement). -->
    <Card
      v-if="draftsFor !== undefined"
      class="p-4 sm:p-6 space-y-3"
      data-test="credentials-drafts-for"
    >
      <h2 class="font-semibold text-lg">
        {{ t('credentials.draftsFor.title') }}
      </h2>
      <p class="text-sm text-text-muted">
        {{ t('credentials.draftsFor.intro') }}
      </p>
      <Alert
        v-if="draftsForWarn"
        tone="warn"
        data-test="credentials-drafts-for-warn"
        >{{ t('credentials.draftsFor.warn') }}</Alert
      >
      <template v-if="!draftsEditing">
        <p
          class="break-words"
          :data-value="draftsFor ?? ''"
          data-test="credentials-drafts-for-is"
        >
          {{ draftsForText }}
        </p>
        <Button
          variant="outline"
          size="sm"
          data-test="credentials-drafts-for-edit"
          @click="editDraftsFor"
          >{{ t('credentials.draftsFor.change') }}</Button
        >
      </template>
      <form
        v-else
        class="space-y-3"
        novalidate
        data-test="credentials-drafts-for-form"
        @submit.prevent="saveDraftsFor"
      >
        <fieldset class="space-y-2">
          <legend class="text-sm font-medium mb-1">
            {{ t('credentials.draftsFor.title') }}
          </legend>
          <label v-for="id in choices" :key="id" class="radio break-words">
            <input
              v-model="draftsDraft"
              type="radio"
              :value="id"
              autocomplete="off"
              data-test="credentials-drafts-for-choice"
            />
            {{ choiceText(id) }}
          </label>
          <label class="radio">
            <input
              v-model="draftsDraft"
              type="radio"
              value=""
              autocomplete="off"
              data-test="credentials-drafts-for-choice"
            />
            {{ t('credentials.draftsFor.none') }}
          </label>
        </fieldset>
        <div class="space-y-1">
          <Label for="credentials-drafts-for-reason">{{
            t('companies.act.reason')
          }}</Label>
          <Textarea
            id="credentials-drafts-for-reason"
            v-model="draftsReason"
            rows="2"
            :aria-invalid="draftsTried && !draftsReason.trim()"
            data-test="credentials-drafts-for-reason"
          />
          <FieldError
            v-if="draftsTried && !draftsReason.trim()"
            field="draftsForReason"
            >{{ t('credentials.reasonRequired') }}</FieldError
          >
        </div>
        <Alert
          v-if="draftsError"
          tone="error"
          data-test="credentials-drafts-for-error"
          >{{ draftsError }}</Alert
        >
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="draftsSending"
            data-test="credentials-drafts-for-save"
            >{{ t('credentials.draftsFor.save') }}</Button
          >
          <Button
            variant="outline"
            :disabled="draftsSending"
            data-test="credentials-drafts-for-cancel"
            @click="draftsEditing = false"
            >{{ t('decide.cancel') }}</Button
          >
        </div>
      </form>
    </Card>

    <Card
      as="form"
      class="p-4 sm:p-6 space-y-3"
      novalidate
      data-test="credentials-new"
      @submit.prevent="create"
    >
      <h2 class="font-semibold text-lg">{{ t('credentials.make.title') }}</h2>
      <fieldset class="space-y-2" data-test="credentials-new-kind">
        <legend class="text-sm font-medium mb-1">
          {{ t('credentials.make.kind') }}
        </legend>
        <label class="radio">
          <input
            v-model="kind"
            type="radio"
            value="approver"
            autocomplete="off"
            data-test="credentials-kind-approver"
          />
          {{ t('credentials.kind.approver') }}
        </label>
        <HelpText class="pl-6">{{
          t('credentials.kindHelp.approver')
        }}</HelpText>
        <label class="radio">
          <input
            v-model="kind"
            type="radio"
            value="viewer"
            autocomplete="off"
            data-test="credentials-kind-viewer"
          />
          {{ t('credentials.kind.viewer') }}
        </label>
        <HelpText class="pl-6">{{ t('credentials.kindHelp.viewer') }}</HelpText>
      </fieldset>
      <div class="space-y-1">
        <Label for="credentials-name">{{ t('credentials.make.name') }}</Label>
        <Input
          id="credentials-name"
          v-model="fullName"
          autocomplete="off"
          :maxlength="NAME_MAX"
          :aria-invalid="!!issues.fullName"
          data-test="credentials-new-name"
        />
        <HelpText>{{ t('credentials.make.nameHelp') }}</HelpText>
        <FieldError v-if="issues.fullName" field="fullName">{{
          t(issues.fullName)
        }}</FieldError>
      </div>
      <div class="space-y-1">
        <Label for="credentials-reason">{{ t('companies.act.reason') }}</Label>
        <Textarea
          id="credentials-reason"
          v-model="reason"
          rows="2"
          :aria-invalid="!!issues.reason"
          data-test="credentials-new-reason"
        />
        <HelpText>{{
          t('companies.act.reasonHelp', { name: session.name })
        }}</HelpText>
        <FieldError v-if="issues.reason" field="reason">{{
          t(issues.reason)
        }}</FieldError>
      </div>
      <Alert v-if="sendError" tone="error" data-test="credentials-new-error">{{
        sendError
      }}</Alert>
      <Button
        type="submit"
        :loading="sending"
        data-test="credentials-new-send"
        >{{ t(`credentials.make.send.${kind}`) }}</Button
      >
    </Card>

    <!-- The new sign-in, once: in this dialog only. -->
    <Dialog
      id="credentials-made"
      :open="!!made"
      dismissal="explicit"
      role="alertdialog"
      data-test="credentials-made"
      @close="closeMade"
    >
      <template #title>{{
        made
          ? t(`credentials.made.title.${made.kind}`, { name: made.name })
          : ''
      }}</template>
      <template #description>
        <p class="font-semibold" data-test="credentials-made-once">
          {{ t('credentials.made.once') }}
        </p>
      </template>
      <div v-if="made" class="space-y-3">
        <div class="space-y-1">
          <Label for="credentials-token">{{
            t('credentials.made.token')
          }}</Label>
          <div class="flex flex-wrap items-center gap-2">
            <Input
              id="credentials-token"
              :model-value="made.token"
              readonly
              spellcheck="false"
              autocomplete="off"
              class="font-mono min-w-0 flex-1"
              data-test="credentials-token"
            />
            <Button
              variant="outline"
              data-test="credentials-copy"
              @click="copyToken"
              >{{ t('setup.claim.copy') }}</Button
            >
          </div>
          <HelpText>{{
            t(`credentials.made.tokenHelp.${made.kind}`)
          }}</HelpText>
        </div>
        <p class="text-sm" role="status">{{ copied }}</p>
      </div>
      <template #footer>
        <Button data-test="credentials-made-close" @click="closeMade">{{
          t('cashiers.made.done')
        }}</Button>
      </template>
    </Dialog>

    <Dialog
      id="credentials-revoke"
      :open="!!revoking"
      dismissal="explicit"
      role="alertdialog"
      data-test="credentials-revoke-confirm"
      @close="revoking = null"
    >
      <template #title>{{
        revoking
          ? t('credentials.revokeTitle', { name: revoking.fullName })
          : ''
      }}</template>
      <template #description>
        <p>
          {{ revoking ? t(`credentials.revokeWhat.${revoking.kind}`) : '' }}
        </p>
        <p
          v-if="lapsesText"
          class="font-medium break-words"
          data-test="credentials-revoke-lapses"
        >
          {{ lapsesText }}
        </p>
        <p
          v-if="lapsesText && revokeLapses?.lookup"
          class="text-sm text-text-muted"
          data-test="credentials-revoke-lapses-lookup"
        >
          {{ t('credentials.revokeLapsesLookup') }}
        </p>
      </template>
      <div class="space-y-1">
        <Label for="credentials-revoke-reason">{{
          t('companies.act.reason')
        }}</Label>
        <Textarea
          id="credentials-revoke-reason"
          v-model="revokeReason"
          rows="2"
          :aria-invalid="revokeTried && !revokeReason.trim()"
          data-test="credentials-revoke-reason"
        />
        <FieldError
          v-if="revokeTried && !revokeReason.trim()"
          field="revokeReason"
          >{{ t('credentials.reasonRequired') }}</FieldError
        >
        <Alert
          v-if="revokeError"
          tone="error"
          data-test="credentials-revoke-error"
          >{{ revokeError }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="revokeSending"
          data-test="credentials-revoke-cancel"
          @click="revoking = null"
          >{{ t('decide.cancel') }}</Button
        >
        <Button
          variant="destructive"
          :loading="revokeSending"
          data-test="credentials-revoke-send"
          @click="sendRevoke"
          >{{ t('credentials.revoke') }}</Button
        >
      </template>
    </Dialog>

    <!-- What a sign-in read, newest first, 100 a page. -->
    <Dialog
      id="credentials-reads"
      :open="!!reading"
      data-test="credentials-reads-dialog"
      @close="closeReads"
    >
      <template #title>{{
        reading ? t('credentials.reads.title', { name: reading.fullName }) : ''
      }}</template>
      <template #description>
        <p>{{ t('credentials.reads.intro') }}</p>
      </template>
      <div class="space-y-3">
        <Alert
          v-if="readsError"
          tone="error"
          data-test="credentials-reads-error"
          >{{ readsError }}</Alert
        >
        <Skeleton
          v-if="readsLoading && !reads"
          :label="t('app.loading')"
          :lines="3"
        />
        <template v-if="reads">
          <!-- r139: every read recorded, the hidden ones too (r94's total
               with background=hide leaves them out). -->
          <p class="text-sm" data-test="credentials-reads-total">
            {{
              tn('credentials.reads.total', reads.total + (reads.hidden ?? 0))
            }}
          </p>
          <p
            v-if="readRows.hidden"
            class="text-sm text-text-muted"
            data-test="credentials-reads-hidden"
          >
            {{ tn('credentials.reads.hidden', readRows.hidden) }}
            <Button
              variant="link"
              size="sm"
              data-test="credentials-reads-show-all"
              @click="showBackground(true)"
              >{{ t('credentials.reads.showAll') }}</Button
            >
          </p>
          <p
            v-else-if="readsBackground === 'show'"
            class="text-sm"
            data-test="credentials-reads-shown-all"
          >
            <Button
              variant="link"
              size="sm"
              data-test="credentials-reads-hide-background"
              @click="showBackground(false)"
              >{{ t('credentials.reads.hideBackground') }}</Button
            >
          </p>
          <EmptyState v-if="!readRows.rows.length" icon="folder-open">{{
            t('credentials.reads.none')
          }}</EmptyState>
          <table
            v-else
            class="tbl tbl-cards"
            role="table"
            data-test="credentials-reads-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">
                  {{ zoned(t('credentials.reads.col.at')) }}
                </th>
                <th role="columnheader">
                  {{ t('credentials.reads.col.what') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="{ read: r, times } in readRows.rows"
                :key="r.id"
                role="row"
                :data-id="r.id"
                data-test="credentials-read"
              >
                <td
                  role="cell"
                  class="whitespace-nowrap"
                  :data-label="zoned(t('credentials.reads.col.at'))"
                >
                  {{ whenBare(r.at) }}
                </td>
                <td
                  role="cell"
                  class="break-words"
                  :data-label="t('credentials.reads.col.what')"
                >
                  <span data-test="credentials-read-what">{{
                    readText(t, r)
                  }}</span>
                  <span
                    v-if="times > 1"
                    class="text-text-muted"
                    data-test="credentials-read-times"
                    >{{ ' ' }}{{
                      t('credentials.read.times', { count: times })
                    }}</span
                  >
                  <span
                    class="block text-xs text-text-muted id"
                    data-test="credentials-read-raw"
                    >{{ r.path
                    }}<template v-if="r.query && Object.keys(r.query).length">
                      · {{ queryText(r.query) }}</template
                    ></span
                  >
                </td>
              </tr>
            </tbody>
          </table>
          <div
            v-if="pager.pages > 1"
            class="flex flex-wrap items-center gap-2"
            data-test="credentials-reads-pager"
          >
            <Button
              variant="outline"
              size="sm"
              :disabled="readsOffset === 0 || readsLoading"
              data-test="credentials-reads-newer"
              @click="readsPage(-1)"
              >{{ t('credentials.reads.newer') }}</Button
            >
            <span class="text-sm" data-test="credentials-reads-page">{{
              t('credentials.reads.page', {
                page: pager.page,
                pages: pager.pages,
              })
            }}</span>
            <Button
              variant="outline"
              size="sm"
              :disabled="pager.page >= pager.pages || readsLoading"
              data-test="credentials-reads-older"
              @click="readsPage(1)"
              >{{ t('credentials.reads.older') }}</Button
            >
          </div>
        </template>
      </div>
      <template #footer>
        <Button data-test="credentials-reads-close" @click="closeReads">{{
          t('credentials.reads.close')
        }}</Button>
      </template>
    </Dialog>
  </main>
</template>
