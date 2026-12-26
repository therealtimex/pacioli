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
 * - Issue 363: whether agents always need the key (AgentKeyRule), and after
 *   setup (?new=1) "Company created", with what to do next: the new
 *   company's agents need the key from their first call.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import {
  AGENT_KEY_HEADER,
  AGENT_POLL_MS,
  keyedSince,
  openAlerts,
  alertWordsKey,
  REPLACE_KEY_DOC,
  type AgentAccessView,
  type AgentKeyView,
} from '../lib/agentAccess';
import { focusAfter } from '../lib/focusHeading';
import { errorWords } from '../lib/pageState';
import { ownerAct } from '../lib/companies';
import { when } from '../lib/format';
import { wordsWithValues } from '../lib/reportPage';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import AgentKeyRule from '../components/AgentKeyRule.vue';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import SettingsGroup from '../components/ui/SettingsGroup.vue';
import StateBlock from '../components/ui/StateBlock.vue';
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
  if (route.query.where) void focusAfter('#agent-key-where-title');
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
/** Issue 372: the last call that came without the key. */
const withoutKey = computed(
  () => access.data.value?.company.withoutKey ?? null
);
/** Task a5l: the access read's state (the in-use line). */
const accessState = computed(() =>
  access.data.value ? 'ready' : access.error.value ? 'error' : 'loading'
);
/** This company's alert only (the installation's is Home's, the owner's). */
const alert = computed(
  () =>
    openAlerts(access.data.value).find((a) => a.scope === 'company') ?? null
);

// Issue 363: agents always need the key.
const rule = computed(() => access.data.value?.company.key ?? null);
function ruleSaved(key: AgentKeyView) {
  const v = access.data.value;
  if (v) access.data.value = { ...v, company: { ...v.company, key } };
}
/** Right after setup, while the new company asks for the key. */
const fresh = computed(
  () => !!route.query.new && rule.value?.agentKeyRequired === true
);
/** The secret's name in RealTimeX, which the skill looks for. */
const secretName = computed(
  () =>
    `pacioli-agent-${
      access.data.value?.company.id ?? session.company?.id ?? 'main'
    }`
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
  <main class="p-3 sm:p-6 space-y-4" data-test="agent-key">
    <!-- Task a5l (G3 area 5, issue 165): the Settings template. -->
    <PageHeader
      :title="t('agentKey.title')"
      :intro="t('agentKey.intro', { name: companyName })"
    />

    <!-- Product/UX a5l Q3: the agent's refused call is the page's one stop:
         until it's dealt with the agent can't work, and with the approver
         key the books are at risk. -->
    <Notice
      v-if="alert"
      level="stop"
      data-test="agent-key-alert"
      :data-reason="alert.reason"
      ><!-- Task w1215b (a5l S4-2): the date and time are kept whole on one
           line; the words around them wrap. -->
      <p>
        <template
          v-for="(w, k) in wordsWithValues(
            alertWordsKey(alert)!,
            {
              at: when(alert.at),
              linkedAt: alert.settledAt ? when(alert.settledAt) : '',
            },
            { name: alert.name }
          )"
          :key="k"
          ><span
            v-if="w.value"
            class="whitespace-nowrap"
            data-test="agent-key-alert-when"
            >{{ w.text }}</span
          ><template v-else>{{ w.text }}</template></template
        >
      </p>
      <template
        v-if="alert.reason === 'approver_key' && !alert.askOwner"
        #action
        ><a
          :href="REPLACE_KEY_DOC"
          target="_blank"
          rel="noopener noreferrer"
          class="link"
          data-test="agent-key-replace"
          >{{ t('agentAccess.howReplace') }}</a
        ></template
      ></Notice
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

    <Notice v-if="fresh" level="attention" data-test="agent-key-new">
      <p class="font-semibold">{{ t('agentKey.new.title') }}</p>
      <ol class="list-decimal pl-5 space-y-1">
        <li>{{ t('agentKey.new.show') }}</li>
        <li>{{ t('agentKey.new.save', { item: secretName }) }}</li>
        <li>{{ t('agentKey.new.tell') }}</li>
      </ol>
      <template #action
        ><router-link
          :to="{ name: 'home' }"
          class="link"
          data-test="agent-key-new-home"
          >{{ t('agentKey.new.home') }}</router-link
        ></template
      >
    </Notice>

    <SettingsGroup id-base="agent-key-group" :title="t('agentKey.key')">
      <div class="p-4 sm:p-6 space-y-3" data-test="agent-key-card">
        <p class="text-sm">{{ t('agentKey.keyWhat') }}</p>
        <!-- Whether the agent sends its key: about the key, so here. The
           access read's own StateBlock: its failure never hides Show. -->
        <StateBlock
          v-if="!connectedAt"
          :state="accessState"
          :error="errorWords(access.error.value)"
          :rows="1"
          retry-focus="block"
          @retry="access.load"
        >
          <p class="text-sm" data-test="agent-key-in-use">
            {{
              keyInUseAt
                ? t('agentKey.inUse', { at: when(keyInUseAt) })
                : t('agentKey.notSeen')
            }}
          </p>
        </StateBlock>
        <p v-if="withoutKey" class="text-sm" data-test="agent-key-without">
          {{
            t(
              withoutKey.answered
                ? 'agentKey.without.answered'
                : 'agentKey.without.refused',
              { at: when(withoutKey.at) }
            )
          }}
        </p>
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
      </div>
    </SettingsGroup>

    <AgentKeyRule
      v-if="rule"
      :rule="rule"
      :key-in-use-at="keyInUseAt"
      :without-key-at="withoutKey?.answered ? withoutKey.at : null"
      :company-name="companyName"
      @saved="ruleSaved"
    />

    <!-- lead r97 (Product/UX S4 11): RealTimeX first, then an agent of
         your own; Companies links here (?where=1). -->
    <SettingsGroup id-base="agent-key-where" :title="t('agentKey.where')">
      <div class="p-4 sm:p-6 space-y-3" data-test="agent-key-where">
        <p data-test="agent-key-realtimex">
          {{ t('agentKey.where.realtimex', { item: secretName }) }}
        </p>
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
      </div>
    </SettingsGroup>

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
