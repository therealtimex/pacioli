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
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  AGENT_KEY_HEADER,
  openAlerts,
  reasonKey,
  type AgentAccessView,
} from '../lib/agentAccess';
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
const access = useLoad<AgentAccessView>(() => api.agentAccess(token()));
onMounted(access.load);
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
  if (!reason.value.trim()) return;
  sending.value = true;
  try {
    const r = await api.agentToken(
      token(),
      ownerAct(session.name, reason.value)
    );
    shown.value = r.agentToken;
    copied.value = '';
    asking.value = false;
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
function hide() {
  shown.value = null;
  copied.value = '';
}
onBeforeUnmount(hide);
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
      >{{ t(reasonKey(alert.reason)!, { at: when(alert.at), name: alert.name })
      }}</Alert
    >
    <p v-if="access.data.value" class="text-sm" data-test="agent-key-in-use">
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

    <Card class="p-4 sm:p-6 space-y-3" data-test="agent-key-where">
      <h2 class="font-semibold text-lg">{{ t('agentKey.where') }}</h2>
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
      <p data-test="agent-key-realtimex">{{ t('agentKey.where.realtimex') }}</p>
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
