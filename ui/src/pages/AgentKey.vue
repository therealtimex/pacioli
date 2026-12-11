<script setup lang="ts">
/**
 * #68 P2 (tools-dev's r84 plan §3, lead r85 Q3 option A and Q5; Product/UX
 * S1-1, S3-8): connect your agent, for the company's approver.
 * - Whether the agent sends its key (the record's keyInUseAt), and this
 *   company's open alert in words (lib/agentAccess).
 * - "Show the agent key": a confirmation with a reason, then POST
 *   /api/agent-token. The key is shown on this page only, with Copy; it is
 *   in memory only, gone on Hide or when the page is left, never stored,
 *   logged or put in the address. Each showing is recorded (with the
 *   approver's name and reason, never the key), so it can be shown again.
 * - Where to put it: the header an agent of your own sends; in RealTimeX,
 *   its secrets (give the agent the item's name, never the key in a chat).
 * - lead r90 (Product/UX S3 4, 5): focus goes to the key when it's shown
 *   and back to "Show the agent key" when it's hidden. While the page is
 *   open it reads the record again every few seconds (not while the tab is
 *   hidden); when the agent's key arrives it says "Connected" and the alert
 *   goes. A failed refresh keeps what the page shows.
 * - lead r94: an approver-key alert stays when the agent connects (the
 *   server keeps it up until it's dismissed); "Connected" then says to
 *   replace the approver key, and the alert keeps "How to replace it".
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import {
  AGENT_KEY_HEADER,
  AGENT_POLL_MS,
  keyedSince,
  openAlerts,
  alertReasonKey,
  alertWordsKey,
  REPLACE_KEY_DOC,
  type AgentAccessView,
} from '../lib/agentAccess';
import { focusAfter } from '../lib/focusHeading';
import { ownerAct } from '../lib/companies';
import { when } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Textarea from '../components/ui/Textarea.vue';

usePageTitle(() => t('agentKey.title'));
const route = useRoute();
const access = useLoad<AgentAccessView>(() => api.agentAccess(token()));
/**
 * lead r97 (ui-dev r108 nit): "Connected" only when the agent goes from not
 * connected to connected while the page is open. Connected: it has sent its
 * key, and after the refusal of this company's open alert, if there is one.
 * An agent already connected, sending its key again, isn't news.
 */
let wasConnected: boolean | undefined;
const connectedAt = ref<string | null>(null);
function noteKey(v: AgentAccessView | null) {
  if (!v) return;
  const at = v.company.keyInUseAt ?? null;
  const open = openAlerts(v).find((a) => a.scope === 'company');
  const now = !!at && (!open || keyedSince(at, open.at));
  if (wasConnected === false && now) connectedAt.value = at;
  wasConnected = now;
}
let poll: ReturnType<typeof setInterval> | undefined;
/** ui-dev r108: left before the first read answered; start no poll then. */
let left = false;
let refreshing = false;
/** A quiet read: it replaces the view only when it answers. */
async function refresh() {
  if (refreshing || document.visibilityState === 'hidden') return;
  refreshing = true;
  try {
    const v = await api.agentAccess(token());
    access.data.value = v;
    access.error.value = '';
    noteKey(v);
  } catch {
    // Keep what the page shows; the next read tries again.
  } finally {
    refreshing = false;
  }
}
onMounted(async () => {
  await access.load();
  if (left) return;
  noteKey(access.data.value);
  // From Companies' "Where to put it" (lead r97, S4 11).
  if (route.query.where) void focusAfter('#agent-key-where');
  poll = setInterval(() => void refresh(), AGENT_POLL_MS);
});
onBeforeUnmount(() => {
  left = true;
  if (poll !== undefined) clearInterval(poll);
  poll = undefined;
});
const companyName = computed(
  () => session.company?.name || session.company?.id || ''
);
const keyInUseAt = computed(
  () => access.data.value?.company.keyInUseAt ?? null
);
/** This company's alert only (the installation's is Home's, the owner's). */
const alert = computed(
  () =>
    openAlerts(access.data.value).find((a) => a.scope === 'company') ?? null
);

// ------------------------------------------------------------ the key
const asking = ref(false);
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const sendError = ref('');
/** The key: this page's memory only. */
const shown = ref<string | null>(null);
const copied = ref('');

function ask() {
  asking.value = true;
  reason.value = '';
  tried.value = false;
  sendError.value = '';
}
function closeAsk() {
  if (!sending.value) asking.value = false;
}
async function show() {
  tried.value = true;
  sendError.value = '';
  if (!reason.value.trim()) {
    // lead r97 (Product/UX S4 12): to the field that says why.
    void focusAfter('#agent-key-reason');
    return;
  }
  sending.value = true;
  try {
    const r = await api.agentToken(
      token(),
      ownerAct(session.name, reason.value)
    );
    shown.value = r.agentToken;
    copied.value = '';
    asking.value = false;
    void focusAfter('#agent-key-token');
  } catch (err) {
    sendError.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
async function copy() {
  if (!shown.value) return;
  try {
    await navigator.clipboard.writeText(shown.value);
    copied.value = t('setup.claim.copied');
  } catch {
    copied.value = t('setup.claim.copyFailed');
  }
}
/** Hidden, or the page left: the key leaves the page. */
function clear() {
  shown.value = null;
  copied.value = '';
}
function hide() {
  clear();
  void focusAfter('[data-test="agent-key-show"]');
}
onBeforeUnmount(clear);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="agent-key">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('agentKey.title') }}</h1>
      <p class="text-text-muted">
        {{ t('agentKey.intro', { name: companyName }) }}
      </p>
    </div>

    <Alert v-if="access.error.value" tone="error">{{
      access.error.value
    }}</Alert>
    <Alert
      v-if="alert"
      tone="warn"
      data-test="agent-key-alert"
      :data-reason="alert.reason"
      ><p>
        {{
          t(alertWordsKey(alert)!, {
                at: when(alert.at),
                name: alert.name,
                linkedAt: alert.settledAt ? when(alert.settledAt) : '',
              })
        }}
      </p>
      <a
        v-if="alert.reason === 'approver_key' && !alert.askOwner"
        :href="REPLACE_KEY_DOC"
        target="_blank"
        rel="noopener noreferrer"
        class="link"
        data-test="agent-key-replace"
        >{{ t('agentAccess.howReplace') }}</a
      ></Alert
    >
    <Alert
      v-if="connectedAt"
      tone="ok"
      role="status"
      data-test="agent-key-connected"
      >{{
        t(
          alert?.reason === 'approver_key'
            ? alert.askOwner
              ? 'agentKey.connectedAskOwner'
              : 'agentKey.connectedReplace'
            : 'agentKey.connected',
          { at: when(connectedAt) }
        )
      }}</Alert
    >
    <p
      v-else-if="access.data.value"
      class="text-sm"
      data-test="agent-key-in-use"
    >
      {{
        keyInUseAt
          ? t('agentKey.inUse', { at: when(keyInUseAt) })
          : t('agentKey.notSeen')
      }}
    </p>

    <Card class="p-4 sm:p-6 space-y-3" data-test="agent-key-card">
      <h2 class="font-semibold text-lg">{{ t('agentKey.key') }}</h2>
      <p class="text-sm">{{ t('agentKey.keyWhat') }}</p>
      <template v-if="shown">
        <div class="space-y-1">
          <Label for="agent-key-token">{{ t('agentKey.key') }}</Label>
          <div class="flex flex-wrap items-center gap-2">
            <Input
              id="agent-key-token"
              :model-value="shown"
              readonly
              spellcheck="false"
              autocomplete="off"
              class="font-mono min-w-0 flex-1"
              data-test="agent-key-token"
            />
            <Button
              variant="outline"
              data-test="agent-key-copy"
              @click="copy"
              >{{ t('setup.claim.copy') }}</Button
            >
          </div>
          <HelpText>{{ t('agentKey.shownAgain') }}</HelpText>
        </div>
        <p class="text-sm" role="status" data-test="agent-key-copied">
          {{ copied }}
        </p>
        <Button variant="outline" data-test="agent-key-hide" @click="hide">{{
          t('agentKey.hide')
        }}</Button>
      </template>
      <Button v-else data-test="agent-key-show" @click="ask">{{
        t('agentKey.show')
      }}</Button>
    </Card>

    <!-- lead r97 (Product/UX S4 11): RealTimeX first, then an agent of
         your own; Companies links here (?where=1). -->
    <Card class="p-4 sm:p-6 space-y-3" data-test="agent-key-where">
      <h2 id="agent-key-where" class="font-semibold text-lg">
        {{ t('agentKey.where') }}
      </h2>
      <p data-test="agent-key-realtimex">{{ t('agentKey.where.realtimex') }}</p>
      <p>{{ t('agentKey.where.own') }}</p>
      <code
        class="
          block
          mono
          text-sm
          rounded-md
          border border-border
          bg-surface-subtle
          px-3
          py-2
        "
        data-test="agent-key-header"
        >{{ AGENT_KEY_HEADER }}</code
      >
      <details class="text-sm text-text-muted">
        <summary class="cursor-pointer">
          {{ t('agentKey.where.fileQ') }}
        </summary>
        {{ t('agentKey.where.file') }}
      </details>
      <p class="text-sm font-semibold">{{ t('agentKey.never') }}</p>
    </Card>

    <Dialog
      id="agent-key-ask"
      :open="asking"
      dismissal="explicit"
      role="alertdialog"
      data-test="agent-key-confirm"
      @close="closeAsk"
    >
      <template #title>{{ t('agentKey.confirm.title') }}</template>
      <template #description>
        <p data-test="agent-key-confirm-what">
          {{ t('agentKey.confirm.what', { name: companyName }) }}
        </p>
      </template>
      <div class="space-y-1" data-field="reason">
        <Label for="agent-key-reason">{{ t('companies.act.reason') }}</Label>
        <Textarea
          id="agent-key-reason"
          v-model="reason"
          rows="2"
          :aria-invalid="tried && !reason.trim()"
          data-test="agent-key-reason"
        />
        <HelpText>{{
          t('companies.act.reasonHelp', { name: session.name })
        }}</HelpText>
        <FieldError v-if="tried && !reason.trim()" field="reason">{{
          t('companies.act.reasonRequired')
        }}</FieldError>
        <Alert v-if="sendError" tone="error" data-test="agent-key-error">{{
          sendError
        }}</Alert>
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="agent-key-cancel"
          @click="closeAsk"
          >{{ t('decide.cancel') }}</Button
        >
        <Button :loading="sending" data-test="agent-key-send" @click="show">{{
          t('agentKey.confirm.send')
        }}</Button>
      </template>
    </Dialog>
  </main>
</template>
