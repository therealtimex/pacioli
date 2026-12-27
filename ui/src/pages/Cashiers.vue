<script setup lang="ts">
/**
 * #65 P3 (tools-dev's plan-65 §4): the company's cashiers, for its approver.
 * - The list (GET /api/till/cashiers): name, when made and by whom, and a
 *   revoked one's when, by whom and why. Never a token or a digest.
 * - New cashier (POST /api/till/cashiers, the approver's name and a reason):
 *   the cashier's own sign-in is shown once, in a dialog, with a copy
 *   button and "this is the only time it's shown". The dialog shows the
 *   sign-in only. The token lives in the dialog only: closing it drops it;
 *   it is never stored, logged or put in the address.
 * - #68 (lead r90, Product/UX S2 1, S3 6): with the company's first cashier
 *   (agentTokenNowRequired), once "I've saved it" closes the dialog, the
 *   page says "Next: connect your agent" with the button, and focus goes
 *   to it; only while the agent hasn't sent its key.
 * - #68 (S1-1): before the first live cashier, the form says what changes
 *   for the agent, or that nothing does when it already sends its key.
 * - Revoke (POST …/:id/revoke): a confirmation with a reason; from the next
 *   request the sign-in is refused. It is never undone.
 * - Task ga5 (G3 area 4, issue 160): the List template. "Add a cashier" in
 *   the header moves focus to the form's name field (Product/UX ga5 Q3);
 *   the list loads in a StateBlock, 25 a page with its count; the agent's
 *   step is an attention under the header, where focus lands after the
 *   sign-in's dialog (named gap 2), and the form's agent line an attention
 *   (it will need its key) or a note (nothing changes).
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { Cashier } from '../lib/cashiers';
import { focusAfter } from '../lib/focusHeading';
import { useListPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import { ownerAct } from '../lib/companies';
import { when } from '../lib/format';
import { isPasswordSignIn, session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import CashiersNotice from '../components/CashiersNotice.vue';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Textarea from '../components/ui/Textarea.vue';

usePageTitle(() => t('cashiers.title'));
const list = useLoad(() => api.cashiers(token()));
onMounted(list.load);
const cashiers = computed<Cashier[]>(() => list.data.value?.cashiers ?? []);
// #68: whether the agent already sends its key (said before the first one).
const access = useLoad(() => api.agentAccess(token()));
onMounted(() => void access.load());
const firstCashier = computed(
  () => !!list.data.value && !cashiers.value.some((c) => !c.revokedAt)
);
const keyInUse = computed(() => !!access.data.value?.company.keyInUseAt);
// Issue 363: before the first cashier, agents may need their key already.
const keyNeeded = computed(
  () => access.data.value?.company.key?.agentKeyRequired === true
);
/** #68: the next step, on the page once the sign-in's dialog is closed. */
const agentStep = ref(false);

const block = computed(() => {
  if (list.error.value) return 'error';
  if (!list.data.value) return 'loading';
  return cashiers.value.length ? 'ready' : 'empty';
});
const { page, shown, total } = useListPage(
  () => cashiers.value,
  '[data-test="cashiers-table"]'
);
const refresh = () =>
  list.loading.value ? undefined : list.load({ keep: true });
/** Task ga5 (Product/UX ga5 Q3): the header's Add goes to the form. */
function toForm() {
  document.getElementById('cashiers-name')?.focus();
}

// ----------------------------------------------------------- new cashier
const NAME_MAX = 140;
const fullName = ref('');
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const sendError = ref('');
const issues = computed(() => {
  if (!tried.value) return {} as Record<string, string>;
  const out: Record<string, string> = {};
  // As the server's cashierName: NFC, 1 to 140 characters, no controls.
  const n = fullName.value.normalize('NFC').trim();
  if (!n) out.fullName = 'cashiers.new.nameRequired';
  // eslint-disable-next-line no-control-regex
  else if (n.length > NAME_MAX || /[\u0000-\u001f\u007f]/.test(n))
    out.fullName = 'cashiers.new.nameBad';
  if (!reason.value.trim()) out.reason = 'cashiers.reasonRequired';
  return out;
});
/** The new sign-in: in this dialog only, dropped when it closes. */
const made = ref<{
  name: string;
  token: string;
  /** #68: the first live cashier: the agent now needs its key. */
  agentKeyNow: boolean;
} | null>(null);
const copied = ref('');

async function create() {
  tried.value = true;
  sendError.value = '';
  if (Object.keys(issues.value).length) return;
  sending.value = true;
  try {
    const r = await api.newCashier(token(), {
      ...ownerAct(session.name, reason.value),
      fullName: fullName.value.normalize('NFC').trim(),
    });
    made.value = {
      name: r.cashier.fullName,
      token: r.token,
      agentKeyNow: r.agentTokenNowRequired === true,
    };
    if (made.value.agentKeyNow) void access.load();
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
/** "I've saved it": then the agent's step, when it still needs its key. */
function closeMade() {
  const next = !!made.value?.agentKeyNow && !keyInUse.value;
  const name = made.value?.name ?? '';
  dropMade();
  if (!next) {
    // lead r97 (Product/UX r2 S3): no step follows, so say it's done, and
    // focus that, not the page's body.
    notice.value = t('cashiers.added', { name });
    void focusAfter('[data-test="cashiers-notice"]');
    return;
  }
  agentStep.value = true;
  void focusAfter('[data-test="cashiers-agent-connect"]');
}
onBeforeUnmount(dropMade);

// ---------------------------------------------------------------- revoke
const revoking = ref<Cashier | null>(null);
const revokeReason = ref('');
const revokeTried = ref(false);
const revokeSending = ref(false);
const revokeError = ref('');
const notice = ref('');
const makeNewKey = ({ makeNew }: Cashier) =>
  makeNew === 'changed'
    ? 'cashiers.old.changedRow'
    : `cashiers.old.${String(makeNew)}`;
/** Issue 398: the same question, and a new sign-in in the old one's place. */
const renewing = ref(false);
function askRevoke(c: Cashier, renew = false) {
  revoking.value = c;
  renewing.value = renew;
  revokeReason.value = '';
  revokeTried.value = false;
  revokeError.value = '';
}
async function sendRevoke() {
  const c = revoking.value;
  if (!c) return;
  revokeTried.value = true;
  revokeError.value = '';
  if (!revokeReason.value.trim()) {
    // lead r97 (Product/UX S4 12): to the field that says why.
    void focusAfter('#cashiers-revoke-reason');
    return;
  }
  revokeSending.value = true;
  const by = ownerAct(session.name, revokeReason.value);
  try {
    if (renewing.value) {
      const r = await api.newCashier(token(), {
        ...by,
        fullName: c.fullName,
        replaces: c.id,
      });
      copied.value = '';
      notice.value = '';
      made.value = {
        name: r.cashier.fullName,
        token: r.token,
        agentKeyNow: false,
      };
    } else {
      await api.revokeCashier(token(), c.id, by);
      notice.value = t('cashiers.revoked', { name: c.fullName });
    }
    revoking.value = null;
    await list.load();
  } catch (err) {
    revokeError.value = handleError(err);
  } finally {
    revokeSending.value = false;
  }
}
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="cashiers">
    <PageHeader :title="t('cashiers.title')" :intro="t('cashiers.intro')">
      <template #actions>
        <!-- Product/UX ga5 Q3: the page's one task, outline: the form's own
             submit stays the one filled button (S4-3). -->
        <Button
          v-if="!isPasswordSignIn()"
          variant="outline"
          data-test="cashiers-to-form"
          @click="toForm"
          >{{ t('cashiers.new.title') }}</Button
        >
        <Button
          variant="ghost"
          :aria-busy="list.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <Alert v-if="notice" tone="ok" role="status" data-test="cashiers-notice">{{
      notice
    }}</Alert>
    <!-- Named gap 2: the agent's step stays under the header, where focus
         lands once the sign-in's dialog closes. -->
    <Notice
      v-if="agentStep && !keyInUse"
      level="attention"
      data-test="cashiers-agent-note"
    >
      <h2 class="font-semibold">{{ t('cashiers.agent.stepTitle') }}</h2>
      <p>{{ t('cashiers.agent.now') }}</p>
      <template #action>
        <Button
          size="sm"
          :to="{ name: 'agent-key' }"
          data-test="cashiers-agent-connect"
          >{{ t('agentAccess.do.connect') }}</Button
        >
      </template>
    </Notice>

    <CashiersNotice v-if="list.data.value" v-bind="list.data.value" />
    <StateBlock
      :state="block"
      :rows="3"
      :error="errorWords(list.error.value)"
      @retry="list.load"
    >
      <template #empty>{{ t('cashiers.none') }}</template>
      <Card class="p-4 sm:p-6 space-y-3">
        <h2 class="font-semibold text-lg">{{ t('cashiers.list') }}</h2>
        <table class="tbl tbl-cards" role="table" data-test="cashiers-table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('cashiers.col.name') }}</th>
              <th role="columnheader">{{ t('cashiers.col.made') }}</th>
              <th role="columnheader">{{ t('cashiers.col.state') }}</th>
              <th role="columnheader">
                <span class="sr-only">{{ t('companies.col.actions') }}</span>
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="c in shown"
              :key="c.id"
              role="row"
              :data-id="c.id"
              data-test="cashiers-row"
            >
              <td role="cell" class="break-words">
                {{ c.fullName }}
                <span class="block text-xs text-text-muted id">{{ c.id }}</span>
              </td>
              <td role="cell" :data-label="t('cashiers.col.made')">
                {{
                  t('cashiers.madeBy', {
                    at: when(c.madeAt),
                    by: c.madeBy ?? '—',
                  })
                }}
              </td>
              <td
                role="cell"
                class="break-words"
                :data-label="t('cashiers.col.state')"
                data-test="cashiers-state"
              >
                <template v-if="c.revokedAt">{{
                  t('cashiers.revokedAt', {
                    at: when(c.revokedAt),
                    by: c.revokedBy ?? '—',
                    reason: c.revokeReason ?? '',
                  })
                }}</template>
                <template v-else
                  >{{ t('cashiers.active')
                  }}<span
                    v-if="c.makeNew"
                    class="block text-xs"
                    :data-why="c.makeNew"
                    data-test="cashiers-make-new-why"
                    >{{ t(makeNewKey(c)) }}</span
                  ><span
                    v-if="c.makeNew === 'changed'"
                    class="block text-xs font-semibold"
                    data-test="cashiers-changed-do"
                    >{{ t('cashiers.old.changedDo') }}</span
                  ></template
                >
              </td>
              <!-- A revoked one has nothing to do: no empty label on a card. -->
              <td
                role="cell"
                :class="{ 'cell-none': c.revokedAt }"
                :data-label="t('companies.col.actions')"
              >
                <div class="inline-flex flex-wrap gap-2 align-middle">
                  <Button
                    v-if="c.makeNew && c.makeNew !== 'changed'"
                    size="sm"
                    :disabled="isPasswordSignIn()"
                    data-test="cashiers-renew"
                    @click="askRevoke(c, true)"
                    >{{ t('credentials.renew') }}</Button
                  >
                  <!-- Product/UX: a changed one is revoked first. -->
                  <Button
                    v-if="!c.revokedAt"
                    :variant="c.makeNew === 'changed' ? 'primary' : 'outline'"
                    size="sm"
                    data-test="cashiers-revoke"
                    @click="askRevoke(c)"
                    >{{ t('cashiers.revoke') }}</Button
                  >
                  <Button
                    v-if="c.makeNew === 'changed'"
                    variant="outline"
                    size="sm"
                    :disabled="isPasswordSignIn()"
                    data-test="cashiers-renew"
                    @click="askRevoke(c, true)"
                    >{{ t('credentials.renew') }}</Button
                  >
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <Pager :total="total" :page="page" class="mt-2">
          <template #count>{{ tn('cashiers.count', total) }}</template>
        </Pager>
      </Card>
    </StateBlock>

    <!-- Issue 414: said here, not after the form is filled in. -->
    <Card v-if="isPasswordSignIn()" class="p-4 sm:p-6 space-y-3">
      <h2 class="font-semibold text-lg">{{ t('cashiers.new.title') }}</h2>
      <p data-test="key-itself">{{ t('password.keyItself') }}</p>
    </Card>
    <Card
      v-else
      as="form"
      class="p-4 sm:p-6 space-y-3"
      novalidate
      data-test="cashiers-new"
      @submit.prevent="create"
    >
      <h2 class="font-semibold text-lg">{{ t('cashiers.new.title') }}</h2>
      <p class="text-sm text-text-muted">{{ t('cashiers.new.intro') }}</p>
      <!-- Task ga5: what Add changes for the agent is an attention; that
           nothing changes, a note. -->
      <Notice
        v-if="firstCashier && access.data.value && !keyNeeded"
        :level="keyInUse ? 'note' : 'attention'"
        :data-key-in-use="keyInUse ? 'yes' : 'no'"
        data-test="cashiers-agent-before"
        >{{
          keyInUse ? t('cashiers.agent.keyInUse') : t('cashiers.agent.willNeed')
        }}</Notice
      >
      <div class="space-y-1" data-field="fullName">
        <Label for="cashiers-name">{{ t('cashiers.new.name') }}</Label>
        <Input
          id="cashiers-name"
          v-model="fullName"
          autocomplete="off"
          :maxlength="NAME_MAX"
          :aria-invalid="!!issues.fullName"
          data-test="cashiers-new-name"
        />
        <FieldError v-if="issues.fullName" field="fullName">{{
          t(issues.fullName)
        }}</FieldError>
      </div>
      <div class="space-y-1" data-field="reason">
        <Label for="cashiers-reason">{{ t('companies.act.reason') }}</Label>
        <Textarea
          id="cashiers-reason"
          v-model="reason"
          rows="2"
          :aria-invalid="!!issues.reason"
          data-test="cashiers-new-reason"
        />
        <HelpText>{{
          t('companies.act.reasonHelp', { name: session.name })
        }}</HelpText>
        <FieldError v-if="issues.reason" field="reason">{{
          t(issues.reason)
        }}</FieldError>
      </div>
      <Alert v-if="sendError" tone="error" data-test="cashiers-new-error">{{
        sendError
      }}</Alert>
      <Button type="submit" :loading="sending" data-test="cashiers-new-send">{{
        t('cashiers.new.send')
      }}</Button>
    </Card>

    <!-- The new sign-in, once: in this dialog only. -->
    <Dialog
      id="cashiers-made"
      :open="!!made"
      dismissal="explicit"
      role="alertdialog"
      data-test="cashiers-made"
      @close="closeMade"
    >
      <template #title>{{
        made ? t('cashiers.made.title', { name: made.name }) : ''
      }}</template>
      <template #description>
        <p class="font-semibold" data-test="cashiers-made-once">
          {{ t('cashiers.made.once') }}
        </p>
      </template>
      <div v-if="made" class="space-y-3">
        <div class="space-y-1">
          <Label for="cashiers-token">{{ t('cashiers.made.token') }}</Label>
          <div class="flex flex-wrap items-center gap-2">
            <Input
              id="cashiers-token"
              :model-value="made.token"
              readonly
              spellcheck="false"
              autocomplete="off"
              class="font-mono min-w-0 flex-1"
              data-test="cashiers-token"
            />
            <Button
              variant="outline"
              data-test="cashiers-copy"
              @click="copyToken"
              >{{ t('setup.claim.copy') }}</Button
            >
          </div>
          <HelpText>{{ t('cashiers.made.tokenHelp') }}</HelpText>
        </div>
        <p class="text-sm" role="status">{{ copied }}</p>
      </div>
      <template #footer>
        <Button data-test="cashiers-made-close" @click="closeMade">{{
          t('cashiers.made.done')
        }}</Button>
      </template>
    </Dialog>

    <Dialog
      id="cashiers-revoke"
      :open="!!revoking"
      dismissal="explicit"
      role="alertdialog"
      data-test="cashiers-revoke-confirm"
      @close="revoking = null"
    >
      <template #title>{{
        revoking
          ? t(renewing ? 'credentials.renewTitle' : 'cashiers.revokeTitle', {
              name: revoking.fullName,
            })
          : ''
      }}</template>
      <template #description>
        <p>
          {{
            t(renewing ? 'cashiers.renewWhat' : 'cashiers.revokeWhat', {
              name: revoking?.fullName ?? '',
            })
          }}
        </p>
        <p
          v-if="renewing && revoking?.makeNew === 'changed'"
          class="font-semibold"
          data-test="cashiers-renew-changed"
        >
          {{ t('cashiers.renewChanged') }}
        </p>
        <!-- Issue 398: a new sign-in can't go on with the old one's session. -->
        <p
          v-if="revoking?.openSession"
          class="font-semibold"
          data-test="cashiers-open-session"
        >
          {{
            t(
              revoking.sessionWaits
                ? 'cashiers.sessionWaits'
                : 'cashiers.openSession',
              { session: revoking.openSession }
            )
          }}
        </p>
      </template>
      <div class="space-y-1" data-field="revokeReason">
        <Label for="cashiers-revoke-reason">{{
          t('companies.act.reason')
        }}</Label>
        <Textarea
          id="cashiers-revoke-reason"
          v-model="revokeReason"
          rows="2"
          :aria-invalid="revokeTried && !revokeReason.trim()"
          data-test="cashiers-revoke-reason"
        />
        <FieldError
          v-if="revokeTried && !revokeReason.trim()"
          field="revokeReason"
          >{{ t('cashiers.reasonRequired') }}</FieldError
        >
        <Alert
          v-if="revokeError"
          tone="error"
          data-test="cashiers-revoke-error"
          >{{ revokeError }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="revokeSending"
          data-test="cashiers-revoke-cancel"
          @click="revoking = null"
          >{{ t('decide.cancel') }}</Button
        >
        <Button
          :variant="renewing ? 'primary' : 'destructive'"
          :loading="revokeSending"
          data-test="cashiers-revoke-send"
          @click="sendRevoke"
          >{{ t(renewing ? 'credentials.renew' : 'cashiers.revoke') }}</Button
        >
      </template>
    </Dialog>
  </main>
</template>
