<script setup lang="ts">
/**
 * #11: the approval settings and their action log.
 *
 * "Require a second approver" (AccountingSettings.requireSecondApprover, off
 * by default): when on, nobody approves a draft they made in the UI; someone
 * else must. Changing it is an approver action: the signed-in Human, with a
 * required reason and a confirmation, through POST /api/approvals/settings
 * (approver token only; agents cannot change it). The core records it
 * (ApproverAction, APA-…), and the log below lists every change.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { ApiError, isTokenRefusal, type ApproverAction } from '../lib/api';
import { refusalText } from '../lib/ownDraft';
import { session, t } from '../lib/session';
import { when } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Textarea from '../components/ui/Textarea.vue';

const current = ref<boolean | null>(null);
const actions = ref<ApproverAction[]>([]);
const loading = ref(false);
const error = ref('');
const reason = ref('');
const reasonMissing = ref(false);
const confirming = ref(false);
const sending = ref(false);
const sendError = ref('');
const notice = ref('');
const reasonBox = ref<{ focus(): void } | null>(null);
// The log, a page at a time (newest first): the route takes a limit, so
// "Show older" asks for one more page.
const PAGE = 20;
const shown = ref(PAGE);
const more = ref(false);
const loadingMore = ref(false);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const tk = token();
    const [s, a] = await Promise.all([
      api.approvalSettings(tk),
      api.approverActions(tk, shown.value),
    ]);
    current.value = s.settings.requireSecondApprover;
    actions.value = a.actions;
    more.value = a.actions.length >= shown.value;
  } catch (err) {
    error.value = handleError(err);
  } finally {
    loading.value = false;
  }
}
onMounted(load);

async function showOlder() {
  loadingMore.value = true;
  try {
    const a = await api.approverActions(token(), shown.value + PAGE);
    shown.value += PAGE;
    actions.value = a.actions;
    more.value = a.actions.length >= shown.value;
  } catch (err) {
    error.value = handleError(err);
  } finally {
    loadingMore.value = false;
  }
}

const next = computed(() => !current.value);

async function ask() {
  sendError.value = '';
  notice.value = '';
  reasonMissing.value = !reason.value.trim();
  if (reasonMissing.value) {
    await nextTick();
    reasonBox.value?.focus();
    return;
  }
  confirming.value = true;
}

async function send() {
  sending.value = true;
  sendError.value = '';
  try {
    const out = await api.setApprovalSettings(token(), {
      requireSecondApprover: next.value,
      approverId: session.name,
      approverKind: 'human',
      reason: reason.value.trim(),
    });
    confirming.value = false;
    reason.value = '';
    await load();
    notice.value = out.changed
      ? t('settings.changed', {
          state: t(
            out.settings.requireSecondApprover ? 'settings.on' : 'settings.off'
          ),
          id: out.actionId ?? '',
        })
      : t('settings.unchanged');
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=settings-notice]')?.focus();
  } catch (err) {
    sendError.value =
      err instanceof ApiError && !isTokenRefusal(err)
        ? refusalText(err, 'settings.refused', t)
        : handleError(err);
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=settings-error]')?.focus();
  } finally {
    sending.value = false;
  }
}

/** "Off → On" for a change of the setting. */
function change(a: ApproverAction): string {
  const word = (v: unknown) =>
    v === true ? t('settings.on') : v === false ? t('settings.off') : '—';
  return `${word(a.detail.from)} → ${word(a.detail.to)}`;
}
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="settings">
    <h1 class="text-2xl font-semibold">{{ t('settings.title') }}</h1>
    <Alert v-if="error" tone="error">{{ error }}</Alert>
    <Alert v-if="notice" tone="ok" tabindex="-1" data-test="settings-notice">{{
      notice
    }}</Alert>
    <Skeleton
      v-if="loading && current === null"
      :label="t('app.loading')"
      :lines="3"
    />

    <Card
      v-if="current !== null"
      class="p-4 sm:p-6 space-y-4"
      data-test="second-approver"
    >
      <div class="space-y-1">
        <h2 class="font-semibold text-lg">{{ t('settings.second.title') }}</h2>
        <p>{{ t('settings.second.what') }}</p>
        <p class="font-semibold" data-test="second-state">
          {{
            t('settings.second.state', {
              state: t(current ? 'settings.on' : 'settings.off'),
            })
          }}
        </p>
      </div>
      <div class="space-y-2">
        <Label for="settings-reason">{{ t('settings.reason') }}</Label>
        <Textarea
          id="settings-reason"
          ref="reasonBox"
          v-model="reason"
          rows="2"
          maxlength="2000"
          :aria-invalid="reasonMissing"
          aria-describedby="settings-reason-help"
          data-test="settings-reason"
          @input="reasonMissing = false"
        />
        <FieldError v-if="reasonMissing" field="reason">{{
          t('decide.needReason')
        }}</FieldError>
        <HelpText id="settings-reason-help">{{
          t('settings.reasonHelp', { name: session.name })
        }}</HelpText>
      </div>
      <Button
        :variant="current ? 'outline' : 'primary'"
        data-test="second-toggle"
        @click="ask"
      >
        {{ t(current ? 'settings.second.turnOff' : 'settings.second.turnOn') }}
      </Button>
    </Card>

    <section class="space-y-2" data-test="approver-actions">
      <h2 class="font-semibold text-lg">{{ t('settings.log.title') }}</h2>
      <p v-if="!loading && !actions.length" class="text-text-muted">
        {{ t('settings.log.empty') }}
      </p>
      <!-- Up to 639 px (the 560 px panel, a phone) each action is a card,
           every fact labelled; the log has one setting so far, so a
           change reads "Off → On". -->
      <table
        v-else-if="actions.length"
        class="tbl tbl-cards tbl-cards-wide"
        role="table"
        data-test="actions-table"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('settings.log.id') }}</th>
            <th role="columnheader">{{ t('settings.log.at') }}</th>
            <th role="columnheader">{{ t('settings.log.who') }}</th>
            <th role="columnheader">
              {{ t('settings.second.title') }}
            </th>
            <th role="columnheader">{{ t('settings.log.reason') }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr v-for="a in actions" :key="a.id" role="row" :data-id="a.id">
            <td class="id whitespace-nowrap" role="cell">{{ a.id }}</td>
            <td
              class="whitespace-nowrap"
              role="cell"
              :data-label="t('settings.log.at')"
            >
              {{ when(a.at) }}
            </td>
            <td role="cell" :data-label="t('settings.log.who')">
              {{
                t('decision.label', {
                  kind: t(`approverKind.${a.approverKind}`),
                  id: a.approverId,
                })
              }}
            </td>
            <td role="cell" :data-label="t('settings.second.title')">
              {{
                a.action === 'set_require_second_approver'
                  ? change(a)
                  : a.action
              }}
            </td>
            <td
              class="break-words"
              role="cell"
              :data-label="t('settings.log.reason')"
            >
              {{ a.reason }}
            </td>
          </tr>
        </tbody>
      </table>
      <Button
        v-if="more"
        variant="outline"
        :loading="loadingMore"
        data-test="actions-more"
        @click="showOlder"
      >
        {{ t('settings.log.more') }}
      </Button>
    </section>

    <Dialog
      id="settings-confirm"
      :open="confirming"
      dismissal="explicit"
      role="alertdialog"
      data-test="settings-confirm"
    >
      <template #title>
        {{ t(next ? 'settings.confirm.on' : 'settings.confirm.off') }}
      </template>
      <template #description>
        <p>
          {{ t(next ? 'settings.confirm.onWhat' : 'settings.confirm.offWhat') }}
        </p>
      </template>
      <div class="space-y-2">
        <p class="font-semibold">
          {{
            t('decide.confirmAs', {
              label: t('decision.label', {
                kind: t('approverKind.human'),
                id: session.name,
              }),
            })
          }}
        </p>
        <p class="whitespace-pre-wrap break-words">
          {{ t('decide.confirmReason', { reason: reason.trim() }) }}
        </p>
        <Alert
          v-if="sendError"
          tone="error"
          tabindex="-1"
          data-test="settings-error"
          >{{ sendError }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="settings-cancel"
          @click="confirming = false"
        >
          {{ t('decide.cancel') }}
        </Button>
        <Button :loading="sending" data-test="settings-send" @click="send">
          {{ t('settings.confirm.send') }}
        </Button>
      </template>
    </Dialog>
  </main>
</template>
