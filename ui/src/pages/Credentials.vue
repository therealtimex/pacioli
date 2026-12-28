<script setup lang="ts">
/**
 * #95 (lead ui r138, core-dev's contract at issue/95-viewers a1f0112d):
 * Settings → Users, the owner's only. Issue 414: one page for everybody who
 * comes in: the owner, then viewers and cashiers with a password
 * (UsersPeople), then approvers, who still get a key, and whoever left.
 * /till/cashiers is this page too, at its cashiers.
 * - The owner's name: what the owner key decides under as a Human
 *   (`ownerApproverName`, a setting).
 * - The list (GET /api/approvals/credentials), oldest first: name, kind,
 *   when made and by whom, and a revoked one's when, by whom and why.
 *   Never a token.
 * - Make (POST): a named approver (decides, posts and drafts as their own
 *   name). The token is shown once, in a
 *   dialog, with Copy and "This is shown once…"; closing it drops it.
 * - Revoke (POST …/revoke) with a reason; a named approver's approved,
 *   unposted requests lapse, and the page lists them, each linked.
 * - Reads (GET …/reads): what a sign-in read, newest first, 100 a page.
 *   r139 (Product/UX S3 1): each in words, per view; alike reads in a row
 *   one line; the app's own reads (sign-in, the company, the menu's count)
 *   hidden until asked for. The record stays complete.
 * - Revoke: r139 (S4 4) names what would lapse before you confirm.
 * - Issue 365: a sign-in that the owner's key hasn't signed lets nobody in:
 *   said at the top and on its row, which has "Make a new one": the old one
 *   ends and the new one is made in one go.
 * - Whom the agent drafts for (`agentDraftsFor`, P2; core-dev 0cd70773):
 *   said here, with the warning; since task set3 (issue 142) it is set in
 *   Settings' Approvals group, which the line links to.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  draftsForUnsaid,
  foldReads,
  LAPSE_STATUSES,
  leaveReason,
  lapsedLink,
  lapsesOf,
  nameIssue,
  NAME_MAX,
  READS_PAGE,
  readKindOf,
  readsPages,
  readText,
  takeReason,
  unverifiedOf,
  type Credential,
  type CredentialRead,
  type LapsedRequest,
} from '../lib/credentials';
import { documentTypeName } from '../lib/docTypes';
import { focusAfter } from '../lib/focusHeading';
import { errorWords } from '../lib/pageState';
import { provideSettingsRows } from '../lib/settingsRows';
import { ownerAct } from '../lib/companies';
import { when, whenBare, zoned } from '../lib/format';
import { leave } from '../lib/leave';
import { isPasswordSignIn, session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import OwnerAccount from '../components/OwnerAccount.vue';
import SignInsNotice from '../components/SignInsNotice.vue';
import UsersPeople from '../components/UsersPeople.vue';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Dialog from '../components/ui/Dialog.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import SettingsGroup from '../components/ui/SettingsGroup.vue';
import SettingsRow from '../components/ui/SettingsRow.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Textarea from '../components/ui/Textarea.vue';

usePageTitle(() => t('credentials.title'));
provideSettingsRows();
const route = useRoute();
const router = useRouter();
const list = useLoad(async () => {
  const r = await api.credentials(token());
  cannotMake.value = r.cannotMake === true;
  return r.credentials;
});
/** Issue 365: the company has passkeys, and none of the owner's counts. */
const cannotMake = ref(false);
/** Oldest first, whatever order the server gives. */
const credentials = computed<Credential[]>(() =>
  [...(list.data.value ?? [])].sort(
    (a, b) =>
      (a.madeAt ?? '').localeCompare(b.madeAt ?? '') ||
      a.id.localeCompare(b.id)
  )
);
/** Issue 414: viewers who are here stand above, with the cashiers. */
const listed = computed(() =>
  credentials.value.filter((c) => c.kind === 'approver' || c.revokedAt)
);
/** Cashiers who left: their own list, read once. */
const left = useLoad(async () =>
  (await api.cashiers(token())).cashiers.filter((c) => c.revokedAt)
);
onMounted(() => void left.load());
/** Issue 365: who would need a new sign-in after another owner's key. */
const counting = computed(
  () => credentials.value.filter((c) => !c.revokedAt && !c.doesNotCount).length
);
const notice = ref('');
/** Task a5l: the list's StateBlock. */
const listState = computed(() =>
  list.error.value && !list.data.value
    ? 'error'
    : !list.data.value
    ? 'loading'
    : listed.value.length || left.data.value?.length
    ? 'ready'
    : 'empty'
);

/** Issue 414: from the key to the password just made. */
function outToPassword() {
  leave();
  void router.push({ name: 'signin' });
}

// ------------------------------------------------------- the owner's name
const settings = useLoad(async () => (await api.approvalSettings(token())).settings);
/** Issue 365: a link to who has a sign-in, or back to the question left. */
onMounted(async () => {
  await Promise.all([list.load(), settings.load()]);
  if (route.query.focus === 'who')
    await focusAfter(
      unverifiedOf(listed.value).length
        ? '#credentials-who-title'
        : '#users-viewer'
    );
  const asked = unverifiedOf(credentials.value).find(
    (c) => c.id === route.query.renew
  );
  if (!asked || cannotMake.value) return;
  askRevoke(asked, true);
  revokeReason.value = takeReason(token(), asked.id);
});
/** Null until the owner sets it (and on a server that doesn't say it yet). */
const ownerName = computed(() => settings.data.value?.ownerApproverName ?? null);
const nameDraft = ref('');
const nameTried = ref(false);
const nameSending = ref(false);
const nameError = ref('');
/** Task a5l: the row's "Saved" words, after a save. */
const nameSaved = ref('');
/** The name's check, at its field; the row checks its own reason. */
const nameIssues = computed(() => {
  if (!nameTried.value) return {} as Record<string, string>;
  const n = nameIssue(nameDraft.value);
  return n ? { name: n } : ({} as Record<string, string>);
});
/** Task a5l (Product/UX ask 1, Q2): the row opened (it focuses the name). */
function editName() {
  nameDraft.value = ownerName.value ?? session.name;
  nameTried.value = false;
  nameError.value = '';
  nameSaved.value = '';
}
/**
 * Task w1215b (a5l S4-1): the name is checked before the row's reason, as
 * it comes first: a name it can't take is said at its field, which takes
 * focus; the row stays open and nothing is sent.
 */
function checkName(): boolean {
  nameTried.value = true;
  nameError.value = '';
  nameSaved.value = '';
  if (!nameIssues.value.name) return true;
  void focusAfter('#credentials-owner-name');
  return false;
}
async function saveName(reason: string) {
  if (!checkName()) return;
  nameSending.value = true;
  try {
    const name = nameDraft.value.normalize('NFC').trim();
    await api.setApprovalSettings(token(), {
      ownerApproverName: name,
      ...ownerAct(session.name, reason),
    });
    nameSaved.value = t('credentials.owner.saved', { name });
    // Issue 414: the one signed in with the password is called so from now on.
    if (isPasswordSignIn()) session.name = name;
    await settings.load();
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
// ------------------------------------------------------------------- make
const fullName = ref('');
const kind = 'approver' as const;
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
      kind,
      fullName: fullName.value.normalize('NFC').trim(),
    });
    showMade(r);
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
function showMade(r: Awaited<ReturnType<typeof api.newCredential>>) {
  made.value = {
    name: r.credential.fullName,
    kind: r.credential.kind,
    token: r.token,
    agentKeyNow: r.agentTokenNowRequired === true,
  };
  copied.value = '';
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
/** Issue 365: a new one is made for the same person in the same step. */
const renews = ref(false);
onBeforeUnmount(() => {
  if (revoking.value && renews.value)
    leaveReason(token(), revoking.value.id, revokeReason.value);
});
/** Its question stays in the address: Back from a request opens it again. */
watch(revoking, (c) => {
  const { renew, ...query } = route.query;
  const now = c && renews.value ? c.id : undefined;
  if (renew !== now)
    void router.replace({ query: now ? { ...query, renew: now } : query });
});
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
  // Issue 365: with one that doesn't count they post nothing already.
  if (c.doesNotCount)
    return l.ids.length
      ? t('credentials.lapsedAlready', { name: c.fullName })
      : '';
  return l.ids.length
    ? tn(
        longKey.value ? 'credentials.longKeyLapses' : 'credentials.revokeLapses',
        l.ids.length,
        {
          name: c.fullName,
          ids: l.ids.join(', '),
        }
      )
    : t('credentials.revokeLapsesNone', { name: c.fullName });
});
/** Issue 359: the approval rules that name them, and those left with nobody. */
const revokeRules = computed(() => {
  const { rules = [], rulesLeftEmpty = [] } = revoking.value ?? {};
  return [
    ...(rules.length
      ? [tn('rules.revoke.named', rules.length, { rules: rules.join(', ') })]
      : []),
    ...(renews.value && rules.length ? [t('credentials.renewRules')] : []),
    ...(rulesLeftEmpty.length && !renews.value
      ? [t('rules.revoke.empty', { rules: rulesLeftEmpty.join(', ') })]
      : []),
  ];
});
/** Issue 414: from the list above, what a viewer read. */
function readsOf(signIn: string) {
  const c = credentials.value.find((x) => x.id === signIn);
  if (c) openReads(c);
}
const again = () => void Promise.all([list.load(), left.load()]);
/**
 * The Lead's V1: from a person's row on Users, a long key in place of their
 * password: the same step as "Make a new one", in its own words.
 */
const longKey = ref(false);
function giveLongKey(signIn: string) {
  const c = credentials.value.find((x) => x.id === signIn);
  if (c) askRevoke(c, true, true);
}
function askRevoke(c: Credential, renew = false, isLongKey = false) {
  longKey.value = isLongKey;
  renews.value = renew;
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
    const act = ownerAct(session.name, revokeReason.value);
    const renewed = renews.value
      ? await api.newCredential(token(), {
          ...act,
          kind: c.kind,
          fullName: c.fullName,
          replaces: c.id,
        })
      : null;
    const gone = renewed
      ? renewed.lapsed ?? []
      : (await api.revokeCredential(token(), c.id, act)).lapsed;
    revoking.value = null;
    notice.value = renewed
      ? ''
      : t('credentials.revoked', { name: c.fullName });
    lapsed.value = gone.length ? { name: c.fullName, requests: gone } : null;
    if (renewed) showMade(renewed);
    await list.load();
    // The new one is on screen: focus is in its dialog.
    if (renewed) return;
    void focusAfter(
      gone.length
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
  <main class="p-3 sm:p-6 space-y-4" data-test="credentials">
    <!-- Task a5l (G3 area 5, issue 165): the Settings template. -->
    <PageHeader
      :title="t('credentials.title')"
      :intro="t('credentials.intro')"
    />
    <!-- A read again that fails keeps the list (the first: StateBlock). -->
    <Alert v-if="list.error.value && list.data.value" tone="error">{{
      list.error.value
    }}</Alert>
    <Alert
      v-if="notice"
      tone="ok"
      tabindex="-1"
      data-test="credentials-notice"
      >{{ notice }}</Alert
    >
    <SignInsNotice :credentials="credentials" />
    <Notice
      v-if="cannotMake"
      level="attention"
      data-test="credentials-cannot-make"
      >{{ t('credentials.cannotMake') }}</Notice
    >
    <!-- Requests that lapsed with a revoke: their items are on other pages,
         so the attention stays here, where focus goes after Revoke. -->
    <Notice
      v-if="lapsed"
      level="attention"
      :title="t('credentials.lapsed', { name: lapsed.name })"
      tabindex="-1"
      data-test="credentials-lapsed"
    >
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
    </Notice>
    <!-- After the new sign-in's dialog, focus comes here (as Cashiers'). -->
    <Notice
      v-if="agentStep"
      level="attention"
      :title="t('cashiers.agent.stepTitle')"
      data-test="credentials-agent-note"
    >
      <p>{{ t('credentials.agentNow') }}</p>
      <template #action>
        <Button
          size="sm"
          :to="{ name: 'agent-key' }"
          data-test="credentials-agent-connect"
          >{{ t('agentAccess.do.connect') }}</Button
        >
      </template>
    </Notice>

    <!-- Issue 414: the owner's own name and password, first: what a key
         sign-in should do next is seen on a phone without scrolling. -->
    <OwnerAccount
      :start="route.query.focus === 'password'"
      @made="settings.load({ keep: true })"
      @sign-out="outToPassword"
    />

    <UsersPeople
      :cashiers="route.name === 'till-cashiers'"
      :person="
        typeof route.query.person === 'string' ? route.query.person : undefined
      "
      @reads="(u) => readsOf(u.signIn)"
      @long-key="giveLongKey"
      @approver="focusAfter('#credentials-make-title, #credentials-name')"
      @changed="again"
    />

    <!-- Task a5l (Product/UX ask 1, Q2): the owner's name and whom the
         agent drafts for, as Settings rows. The name is a change row: the
         row's reason is the one the save records; a name it can't take is
         said at its field. Whom the agent drafts for is set in Settings
         (task set3): an open row to it. -->
    <SettingsGroup
      id-base="credentials-you"
      :title="t('credentials.group.you')"
    >
      <SettingsRow
        kind="change"
        id-base="credentials-owner"
        :label="t('credentials.owner.title')"
        :read-only="!settings.data.value"
        :dirty="nameDraft.trim() !== (ownerName ?? '')"
        :saving="nameSending"
        :error="nameError"
        :field-error="!!nameIssues.name"
        :saved="nameSaved"
        :check="checkName"
        data-row="owner-name"
        @open="editName"
        @save="saveName"
      >
        <template #value>
          <span
            v-if="settings.loading.value && !settings.data.value"
            class="text-text-muted"
            >{{ t('app.loading') }}</span
          >
          <span v-else class="break-words" data-test="credentials-owner-name">{{
            ownerName
              ? t('credentials.owner.is', { name: ownerName })
              : t('credentials.owner.unset')
          }}</span>
        </template>
        <template #help
          ><span data-test="credentials-owner">{{
            t('credentials.owner.intro')
          }}</span></template
        >
        <div class="space-y-1" data-field="ownerName">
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
      </SettingsRow>
      <!-- #95 P2: whom the agent drafts for (the owner's statement). -->
      <SettingsRow
        v-if="draftsFor !== undefined"
        kind="open"
        id-base="credentials-drafts-for"
        :label="t('credentials.draftsFor.title')"
        :to="{ name: 'settings', query: { focus: 'drafts-for' } }"
        :link-label="t('credentials.draftsFor.movedLink')"
        data-row="drafts-for"
      >
        <template #value
          ><span
            class="break-words"
            :data-value="draftsFor ?? ''"
            data-test="credentials-drafts-for-is"
            >{{ draftsForText }}</span
          ></template
        >
        <template #help
          ><span class="block" data-test="credentials-drafts-for">{{
            t('credentials.draftsFor.intro')
          }}</span
          ><span class="block" data-test="credentials-drafts-for-moved">{{
            t('credentials.draftsFor.moved')
          }}</span></template
        >
        <template v-if="draftsForWarn" #body>
          <Notice level="attention" data-test="credentials-drafts-for-warn">{{
            t('credentials.draftsFor.warn')
          }}</Notice>
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup id-base="credentials-who" :title="t('credentials.list')">
      <div class="p-4 sm:p-6">
        <StateBlock
          :state="listState"
          :error="errorWords(list.error.value ?? '')"
          retry-focus="block"
          @retry="list.load"
        >
          <template #empty>{{ t('credentials.none') }}</template>
          <table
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
                v-for="c in listed"
                :key="c.id"
                role="row"
                :data-id="c.id"
                :data-kind="c.kind"
                data-test="credentials-row"
              >
                <td role="cell" class="break-words">
                  {{ c.fullName }}
                  <span class="block text-xs text-text-muted id">{{
                    c.id
                  }}</span>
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
                  <template v-else-if="c.doesNotCount">{{
                    t(`credentials.doesNotCount.${c.doesNotCount}`)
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
                      v-if="c.doesNotCount === 'unverified'"
                      variant="outline"
                      size="sm"
                      :disabled="cannotMake || isPasswordSignIn()"
                      data-test="credentials-renew"
                      @click="askRevoke(c, true)"
                      >{{ t('credentials.renew') }}</Button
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
              <!-- Issue 414: the cashiers who left. -->
              <tr
                v-for="c in left.data.value ?? []"
                :key="c.id"
                role="row"
                :data-id="c.id"
                data-kind="cashier"
                data-test="credentials-row"
              >
                <td role="cell" class="break-words">
                  {{ c.fullName }}
                  <span class="block text-xs text-text-muted id">{{
                    c.id
                  }}</span>
                </td>
                <td role="cell" :data-label="t('credentials.col.kind')">
                  <Badge variant="outline" data-test="credentials-kind">{{
                    t('users.role.cashier')
                  }}</Badge>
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
                  {{
                    t('credentials.revokedAt', {
                      at: when(c.revokedAt),
                      by: c.revokedBy ?? '—',
                      reason: c.revokeReason ?? '',
                    })
                  }}
                </td>
                <td
                  role="cell"
                  class="cell-none"
                  :data-label="t('companies.col.actions')"
                ></td>
              </tr>
            </tbody>
          </table>
        </StateBlock>
        <HelpText
          v-if="counting"
          class="mt-3"
          data-test="credentials-key-replaced"
          >{{ tn('credentials.keyReplaced', counting) }}</HelpText
        >
      </div>
    </SettingsGroup>

    <SettingsGroup
      id-base="credentials-make"
      :title="t('credentials.make.title')"
    >
      <!-- Issue 414: said here, not after the form is filled in. -->
      <p v-if="isPasswordSignIn()" class="p-4 sm:p-6" data-test="key-itself">
        {{ t('password.keyItself') }}
      </p>
      <form
        v-else
        class="p-4 sm:p-6 space-y-3"
        novalidate
        data-test="credentials-new"
        @submit.prevent="create"
      >
        <HelpText>{{ t('credentials.kindHelp.approver') }}</HelpText>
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
          <Label for="credentials-reason">{{
            t('companies.act.reason')
          }}</Label>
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
        <Alert
          v-if="sendError"
          tone="error"
          data-test="credentials-new-error"
          >{{ sendError }}</Alert
        >
        <Button
          type="submit"
          :loading="sending"
          data-test="credentials-new-send"
          >{{ t(`credentials.make.send.${kind}`) }}</Button
        >
      </form>
    </SettingsGroup>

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
          ? t(
              longKey
                ? 'credentials.longKeyTitle'
                : renews
                ? 'credentials.renewTitle'
                : 'credentials.revokeTitle',
              { name: revoking.fullName }
            )
          : ''
      }}</template>
      <template #description>
        <p>
          {{
            !revoking
              ? ''
              : longKey
              ? t('credentials.longKeyWhat', { name: revoking.fullName })
              : renews
              ? t('credentials.renewWhat', { name: revoking.fullName })
              : t(`credentials.revokeWhat.${revoking.kind}`)
          }}
        </p>
        <p
          v-if="lapsesText"
          class="font-medium break-words"
          data-test="credentials-revoke-lapses"
        >
          {{ lapsesText }}
          <!-- Issue 365: each can be read before the new one is made. -->
          <template v-if="revoking?.doesNotCount">
            <template v-for="id in revokeLapses?.ids" :key="id"
              >{{ ' '
              }}<router-link
                :to="{ name: 'detail', params: { id } }"
                class="link id"
                data-test="credentials-lapsed-request"
                >{{ id }}</router-link
              ></template
            >
          </template>
        </p>
        <p
          v-if="lapsesText && revokeLapses?.lookup"
          class="text-sm text-text-muted"
          data-test="credentials-revoke-lapses-lookup"
        >
          {{ t('credentials.revokeLapsesLookup') }}
        </p>
        <p
          v-for="line in revokeRules"
          :key="line"
          class="font-medium break-words"
          data-test="credentials-revoke-rules"
        >
          {{ line }}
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
          :variant="renews ? 'primary' : 'destructive'"
          :loading="revokeSending"
          data-test="credentials-revoke-send"
          @click="sendRevoke"
          >{{
            t(
              longKey
                ? 'users.do.long-key'
                : renews
                ? 'credentials.renew'
                : 'credentials.revoke'
            )
          }}</Button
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
                    >{{ ' '
                    }}{{ t('credentials.read.times', { count: times }) }}</span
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
