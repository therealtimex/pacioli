<script setup lang="ts">
/**
 * Home: the company, what waits for approval, the bank accounts (ledger
 * next to statement, a difference as a warning), the charts for the fiscal
 * year so far (loaded last) and the agent's last actions. Each part loads on its own, so one failing does not hide the rest.
 */
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import {
  actionKey,
  alertReasonKey,
  alertWordsKey,
  openAlerts,
  REPLACE_KEY_DOC,
  WORKSPACE_REASONS,
  type AccessAlert,
} from '../lib/agentAccess';
import { focusAfter } from '../lib/focusHeading';
import {
  listNames,
  ownerAct,
  workspaceAttention,
} from '../lib/companies';
import { pack } from '../locales';
import {
  bankAccountInUse,
  referenceLink,
  type AgentActionsView,
  type BankView,
  type CompanyView,
} from '../lib/views';
import { session, t, tn } from '../lib/session';
import { approvalOutOfDate, batchOutOfDate } from '../lib/view';
import { day, num, today, when } from '../lib/format';
import { isHousehold, type HouseholdView } from '../lib/household';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Label from '../components/ui/Label.vue';
import Textarea from '../components/ui/Textarea.vue';
import BankAccounts from '../components/BankAccounts.vue';
import HomeCharts from '../components/HomeCharts.vue';
import { countryZoneCase } from '../lib/zone';
import { countryName } from '../lib/countryName';

const router = useRouter();
/**
 * ui r135 (Product/UX S4 5): why the company's times are in UTC, naming
 * its country and its case when the server says (r105's `countryTimeZones`).
 */
function zoneFallbackWords(c: CompanyView): string {
  const how = countryZoneCase(c.countryTimeZones);
  // ui r136 (S4 2): the country named in the page's language.
  const country = countryName(c.country, session.lang);
  return c.country && how === 'several'
    ? t('home.zone.fallbackSeveral', { country })
    : c.country && how === 'none'
    ? t('home.zone.fallbackNone', { country })
    : t('home.zone.fallback');
}
const company = useLoad(async () => {
  const { company: c } = await api.view<{ company: CompanyView }>(
    token(),
    'company'
  );
  session.companyView = c;
  return c;
});
const waiting = useLoad(async () => {
  const [b, a] = await Promise.all([
    api.listBatches(token(), 'pending'),
    api.listApprovals(token(), 'pending'),
  ]);
  // #86 S4 (lead r173): how many of them changed since the request; ui
  // r167 (Product/UX r125 S2, r166 S3): a year-end close out of date isn't.
  const changed = [
    ...b.batches.filter((r) => !batchOutOfDate(r)),
    ...a.approvals.filter((r) => !approvalOutOfDate(r)),
  ].filter((r) => r.effectiveStatus === 'stale').length;
  return { batches: b.batches.length, singles: a.approvals.length, changed };
});
const bank = useLoad(() => api.view<BankView>(token(), 'bank'));
// #68 (lead r90, Product/UX S3 3): the heading first, above the alerts; the
// session's name until the company view answers.
const homeName = computed(
  () =>
    company.data.value?.companyName ||
    session.company?.name ||
    session.company?.id ||
    ''
);
// Accounts never used (no statement, no lines, no balance) stay on the Bank page.
const bankShown = computed(() =>
  (bank.data.value?.accounts ?? []).filter(bankAccountInUse)
);
const bankHidden = computed(
  () => (bank.data.value?.accounts.length ?? 0) - bankShown.value.length
);
/**
 * "2 batches and 1 single approval", leaving out a part that is zero; #86
 * S4: ", 1 of them changed since the request" when one is stale.
 */
const waitingText = computed(() => {
  const w = waiting.data.value;
  if (!w) return '';
  const parts = [
    w.batches ? tn('count.batch', w.batches) : '',
    w.singles ? tn('count.single', w.singles) : '',
  ].filter(Boolean);
  const what = parts.join(t('list.and'));
  return w.changed
    ? t('home.waitingCountChanged', { what, changed: w.changed })
    : t('home.waitingCount', { what });
});
// #35: the books closed up to …, and the way to month end.
const lock = useLoad(async () => (await api.periodLock(token())).periodLock);
const actions = useLoad(() =>
  api.view<AgentActionsView>(token(), 'agent-actions', { limit: '5' })
);

// #68: the agent's refused calls (S1-1): one alert per open scope, the
// company's, then the installation's (the owner's only). A failed read
// shows nothing here: the rest of Home doesn't wait on it.
const access = useLoad(() => api.agentAccess(token()));
const allAlerts = computed(() => openAlerts(access.data.value));
/**
 * #83 P3 (Product/UX S2-1, lead r106): a workspace alert's "Open Companies"
 * lands on this company's row, where the owner replaces or unlinks its key.
 * A further company's approver can't do either: their alert says to ask
 * the installation's owner instead. Product/UX S3-1: for a workspace that
 * keeps another company, the alert's own fix needs no owner, so the line
 * only offers them.
 */
const isWorkspace = (a: AccessAlert) =>
  a.scope === 'company' && WORKSPACE_REASONS.includes(a.reason);
// tools r116 (Product/UX's new S3): a tie that ended has nothing to ask.
const askOwner = (a: AccessAlert) =>
  isWorkspace(a) && access.data.value?.owner === false && !a.settledAt;
const alertTo = (a: AccessAlert) =>
  isWorkspace(a)
    ? {
        name: 'companies',
        query: { company: access.data.value?.company.id ?? 'main' },
      }
    : actionKey(a.reason) === 'agentAccess.do.connectAll'
    ? { name: a.action, query: { agents: '1' } }
    : { name: a.action };
/**
 * #83 P4 (S3-5): the owner's Home names each further company whose agent
 * was refused for its workspace (its own approver can't act), and any
 * company in a contest, one line each, to its row on Companies. Read only
 * once Home's own alerts say the session is the owner's.
 */
const listed = useLoad(() => api.companies(token()));
const attention = computed(() =>
  access.data.value?.owner && listed.data.value?.owner
    ? workspaceAttention(
        listed.data.value.companies,
        access.data.value.company.id
      )
    : []
);
/**
 * lead r113 (Product/UX's P4 look, S3): the owner's own alert from a tied
 * workspace isn't shown while the tie's line below names this company: the
 * tie line says what to do (link one), the alert's "give it a workspace of
 * its own" would contradict it.
 */
const alerts = computed(() =>
  allAlerts.value.filter(
    (a) =>
      !(
        a.scope === 'company' &&
        a.tied &&
        attention.value.some(
          (x) =>
            x.why === 'contest' &&
            x.ids.includes(access.data.value?.company.id ?? '')
        )
      )
  )
);
const alertWords = (a: AccessAlert) =>
  a.agentConnected && !a.askOwner
    ? t('agentAccess.reason.approver_key_connected')
    : t(alertWordsKey(a)!, {
        at: when(a.at),
        name: a.name,
        linkedAt: a.settledAt ? when(a.settledAt) : '',
      });
/** lead r113 (S4-1): a tie's companies as the language lists them. */
const namesWords = (names: string[]) =>
  listNames(names, pack(session.lang).locale);
const dismissing = ref<AccessAlert | null>(null);
const dismissReason = ref('');
const dismissTried = ref(false);
const dismissSending = ref(false);
const dismissError = ref('');
function askDismiss(a: AccessAlert) {
  dismissing.value = a;
  dismissReason.value = '';
  dismissTried.value = false;
  dismissError.value = '';
}
function closeDismiss() {
  if (!dismissSending.value) dismissing.value = null;
}
async function sendDismiss() {
  const a = dismissing.value;
  if (!a) return;
  dismissTried.value = true;
  dismissError.value = '';
  if (!dismissReason.value.trim()) {
    // lead r97 (Product/UX S4 12): to the field that says why.
    void focusAfter('#home-agent-dismiss-reason');
    return;
  }
  dismissSending.value = true;
  try {
    await api.dismissAgentAccess(
      token(),
      a.scope,
      ownerAct(session.name, dismissReason.value)
    );
    dismissing.value = null;
    await access.load();
    // lead r90 (S3 4): on to the next alert, or the page's heading.
    void focusAfter(
      alerts.value.length ? '[data-test="home-agent-alert"]' : 'main h1'
    );
  } catch (err) {
    dismissError.value = handleError(err);
  } finally {
    dismissSending.value = false;
  }
}

// issue 112 v2 (Product/UX S3-2): a household's revenue against the
// 1-billion threshold, said on Home once near or over it, with the way to
// its page (the e-invoice duty). The household view for today alone: its
// threshold is the year to date. An approver's read (a viewer's is refused).
const household = useLoad(async () => {
  const d = today();
  const out = await api.view<{ household: HouseholdView }>(
    token(),
    'household',
    { from: d, to: d }
  );
  return out.household.threshold;
});
const householdLine = computed(() => {
  const th = household.data.value;
  if (!th) return '';
  if (th.status === 'crossed' || th.status === 'overAllYear')
    return th.crossedOn
      ? t('home.household.crossed', { day: day(th.crossedOn) })
      : t('home.household.overAllYear');
  if (th.status === 'near')
    return t('home.household.near', { percent: num(th.percentOfThreshold) });
  return '';
});

// The charts (#26) start only once the company, what waits for approval
// and the bank have answered, so they never hold those up.
const chartsReady = ref(false);
onMounted(() => {
  const first = [company.load(), waiting.load(), bank.load()];
  void first[0].then(() => {
    if (session.role === 'approver' && isHousehold(company.data.value))
      void household.load();
  });
  void actions.load();
  void lock.load();
  void access.load().then(() => {
    if (access.data.value?.owner) void listed.load();
  });
  void Promise.allSettled(first).then(() => (chartsReady.value = true));
});
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="home">
    <h1 v-if="homeName" class="text-2xl font-semibold" data-test="home-name">
      {{ homeName }}
    </h1>
    <Alert
      v-for="a in alerts"
      :key="a.scope"
      tone="warn"
      :data-scope="a.scope"
      :data-reason="a.reason"
      data-test="home-agent-alert"
    >
      <p data-test="home-agent-alert-words">{{ alertWords(a) }}</p>
      <p class="text-sm" data-test="home-agent-alert-count">
        {{ tn('agentAccess.count', a.count, { first: when(a.firstAt) }) }}
      </p>
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <!-- lead r97 (Product/UX r3 S3): once the agent sends its own key,
             replacing the approver key is what's left: the button. A link
             out (the docs), so Button's look on an anchor. -->
        <a
          v-if="a.agentConnected && !a.askOwner"
          :href="REPLACE_KEY_DOC"
          target="_blank"
          rel="noopener noreferrer"
          class="ui-btn"
          data-variant="primary"
          data-size="sm"
          data-test="home-agent-alert-action"
          >{{ t('agentAccess.howReplace') }}</a
        >
        <!-- lead r122 (#83 reading 3a): Companies opens on its "Connect your
             agents" step (?agents=1) only for that action's reasons (no key,
             an unknown key); a workspace refusal or a refused folder isn't
             about connecting agents. -->
        <p
          v-else-if="askOwner(a)"
          class="text-sm"
          data-test="home-agent-alert-ask-owner"
        >
          {{
            t(
              a.tied
                ? 'agentAccess.askOwnerTied'
                : a.reason === 'workspace_has_company'
                ? 'agentAccess.askOwnerHasCompany'
                : 'agentAccess.askOwner'
            )
          }}
        </p>
        <!-- tools r116 (Product/UX's new S3): a tie that ended with this
             company linked: its words say to dismiss it once the agent
             works, so there's nothing to open. -->
        <!-- ui r175 (Product/UX r171 S3): a further company's approver
             whose agent now sends its own key: nothing to open; the words
             (ask the owner) and Dismiss are the next step. -->
        <Button
          v-else-if="!a.settledAt && !(a.agentConnected && a.askOwner)"
          :to="alertTo(a)"
          size="sm"
          data-test="home-agent-alert-action"
          >{{ t(actionKey(a.reason)) }}</Button
        >
        <Button
          variant="outline"
          size="sm"
          data-test="home-agent-alert-dismiss"
          @click="askDismiss(a)"
          >{{ t('agentAccess.dismiss') }}</Button
        >
      </div>
      <!-- lead r99 addendum 2: the alert says the reason in words; a raw
           code (company_token_required) means nothing to the owner, so
           Details is there only for what it adds (Agent activity keeps the
           code). -->
      <details
        v-if="a.reason === 'approver_key' && !a.agentConnected && !a.askOwner"
        class="mt-2 text-sm"
        data-test="home-agent-alert-details"
      >
        <summary class="cursor-pointer">{{ t('agentAccess.details') }}</summary>
        <a
          :href="REPLACE_KEY_DOC"
          target="_blank"
          rel="noopener noreferrer"
          class="link block mt-1"
          data-test="home-agent-alert-replace"
          >{{ t('agentAccess.howReplace') }}</a
        >
      </details>
    </Alert>
    <!-- #83 P4 (S3-5): further companies' workspace refusals, and ties,
         the owner's only: one line each, to the company's row. -->
    <Alert
      v-if="attention.length"
      tone="warn"
      data-test="home-workspace-others"
    >
      <ul class="space-y-1">
        <!-- lead r113 (S4-1): one line per tie, naming its companies and
             workspace; (S4-2) a refusal before a first call's link says so.
             tools r116 (Product/UX S4-2): a tie of two says "neither". -->
        <li
          v-for="x in attention"
          :key="x.slug ?? x.id"
          :data-company="x.id"
          :data-why="x.why"
          data-test="home-workspace-other"
        >
          {{
            t(
              x.why === 'contest' && x.names.length === 2
                ? 'agentAccess.other.contestTwo'
                : `agentAccess.other.${x.why}`,
              {
                name: x.names[0],
                names: namesWords(x.names),
                slug: x.slug ?? '',
              }
            )
          }}{{ ' '
          }}<RouterLink
            class="link"
            :to="{ name: 'companies', query: { company: x.id } }"
            data-test="home-workspace-other-open"
            >{{ t('agentAccess.do.companies') }}</RouterLink
          >
        </li>
      </ul>
    </Alert>

    <Card class="p-4 sm:p-6 space-y-1" data-test="home-company">
      <Alert v-if="company.error.value" tone="error">{{
        company.error.value
      }}</Alert>
      <template v-if="company.data.value">
        <p class="text-text-muted">
          {{ company.data.value.country }} · {{ company.data.value.currency }}
          <template v-if="company.data.value.fiscalYearStart">
            · {{ t('home.fiscalYear') }}
            {{ day(company.data.value.fiscalYearStart) }} –
            {{ day(company.data.value.fiscalYearEnd) }}
          </template>
        </p>
        <p v-if="lock.data.value" class="text-sm" data-test="home-lock">
          {{
            lock.data.value.lockDate
              ? t('close.lockedTo', { date: lock.data.value.lockDate })
              : t('close.notLocked')
          }}
          <router-link :to="{ name: 'month-end' }" class="link ml-1">{{
            t('home.monthEnd')
          }}</router-link>
        </p>
        <p
          v-if="householdLine"
          class="text-sm"
          data-test="home-household-threshold"
        >
          {{ householdLine }}
          <router-link
            :to="{ name: 'household' }"
            class="link ml-1"
            data-test="home-household-open"
            >{{ t('home.household.open') }}</router-link
          >
        </p>
        <!-- #84: a company whose country gives no one zone shows its times
             in UTC: said here, on Home only, until a zone is picked. -->
        <p
          v-if="company.data.value.timeZoneSource === 'fallback'"
          class="text-sm"
          data-test="home-zone-fallback"
        >
          {{ zoneFallbackWords(company.data.value) }}
          <router-link
            :to="{ name: 'settings', query: { focus: 'zone' } }"
            class="link ml-1"
            data-test="home-zone-pick"
            >{{ t('home.zone.pick') }}</router-link
          >
        </p>
      </template>
      <p v-else-if="company.loading.value" class="text-text-muted">
        {{ t('app.loading') }}
      </p>
    </Card>

    <Card class="p-4 sm:p-6 space-y-2" data-test="home-waiting">
      <h2 class="font-semibold text-lg">{{ t('home.waiting') }}</h2>
      <Alert v-if="waiting.error.value" tone="error">{{
        waiting.error.value
      }}</Alert>
      <template v-else-if="waiting.data.value">
        <router-link
          v-if="waiting.data.value.batches + waiting.data.value.singles > 0"
          :to="{ path: '/approvals', query: { status: 'pending' } }"
          class="
            inline-block
            rounded-md
            border-2 border-status-warn-border
            bg-status-warn-surface
            text-status-warn-fg
            px-3
            py-2
            font-semibold
          "
          data-test="waiting-link"
        >
          {{ waitingText }}
          →
        </router-link>
        <p v-else class="text-text-muted">{{ t('list.emptyPending') }}</p>
      </template>
    </Card>

    <Card class="p-4 sm:p-6 space-y-2" data-test="home-bank">
      <div class="flex items-center justify-between gap-2">
        <h2 class="font-semibold text-lg">{{ t('home.bank') }}</h2>
        <router-link to="/bank" class="text-sm link">{{
          t('home.allBank')
        }}</router-link>
      </div>
      <Alert v-if="bank.error.value" tone="error">{{ bank.error.value }}</Alert>
      <BankAccounts
        v-if="bankShown.length"
        :accounts="bankShown"
        @pick="(a) => router.push({ path: '/bank', query: { account: a } })"
      />
      <p
        v-if="bankHidden"
        class="text-sm text-text-muted"
        data-test="bank-hidden"
      >
        {{ tn('home.bankHidden', bankHidden) }}
      </p>
    </Card>

    <Card v-if="chartsReady && company.data.value" class="p-4 sm:p-6">
      <HomeCharts
        :fiscal-year-start="company.data.value.fiscalYearStart ?? null"
        :fiscal-year-end="company.data.value.fiscalYearEnd ?? null"
        :currency="company.data.value.currency"
        :bank-accounts="bankShown.map((a) => a.account)"
        :bank-failed="Boolean(bank.error.value)"
      />
    </Card>

    <Card class="p-4 sm:p-6 space-y-2" data-test="home-activity">
      <div class="flex items-center justify-between gap-2">
        <h2 class="font-semibold text-lg">{{ t('home.activity') }}</h2>
        <router-link to="/activity" class="text-sm link">{{
          t('home.allActivity')
        }}</router-link>
      </div>
      <Alert v-if="actions.error.value" tone="error">{{
        actions.error.value
      }}</Alert>
      <ul v-if="actions.data.value" class="divide-y divide-border-subtle">
        <li
          v-for="a in actions.data.value.actions"
          :key="a.idempotencyKey"
          class="py-2"
        >
          <span class="text-sm text-text-muted">{{ when(a.created) }}</span>
          {{ ' ' }}
          <span class="ml-1 font-medium">{{ a.tool }}</span>
          {{ ' ' }}
          <router-link
            v-if="referenceLink(a.referenceType, a.referenceName)"
            :to="referenceLink(a.referenceType, a.referenceName)!"
            class="ml-1 link"
            >{{ a.referenceName }}</router-link
          >
          <span class="block text-sm text-text-muted break-words">{{
            a.reason
          }}</span>
        </li>
      </ul>
    </Card>

    <Dialog
      id="home-agent-dismiss"
      :open="!!dismissing"
      dismissal="explicit"
      role="alertdialog"
      data-test="home-agent-dismiss"
      @close="closeDismiss"
    >
      <template #title>{{ t('agentAccess.dismissTitle') }}</template>
      <template #description>
        <p
          v-if="dismissing?.reason === 'approver_key'"
          class="font-semibold"
          data-test="home-agent-dismiss-replace"
        >
          {{
            t(
              dismissing?.askOwner
                ? 'agentAccess.askOwnerKey.dismiss'
                : 'agentAccess.dismissReplace'
            )
          }}
        </p>
        <p
          v-else-if="
            dismissing && WORKSPACE_REASONS.includes(dismissing.reason)
          "
          class="font-semibold"
          data-test="home-agent-dismiss-workspace"
        >
          {{ t('agentAccess.dismissWorkspace') }}
        </p>
        <p>{{ t('agentAccess.dismissWhat') }}</p>
      </template>
      <div class="space-y-1" data-field="reason">
        <Label for="home-agent-dismiss-reason">{{
          t('companies.act.reason')
        }}</Label>
        <Textarea
          id="home-agent-dismiss-reason"
          v-model="dismissReason"
          rows="2"
          :aria-invalid="dismissTried && !dismissReason.trim()"
          data-test="home-agent-dismiss-reason"
        />
        <HelpText>{{
          t('companies.act.reasonHelp', { name: session.name })
        }}</HelpText>
        <FieldError
          v-if="dismissTried && !dismissReason.trim()"
          field="reason"
          >{{ t('companies.act.reasonRequired') }}</FieldError
        >
        <Alert
          v-if="dismissError"
          tone="error"
          data-test="home-agent-dismiss-error"
          >{{ dismissError }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="dismissSending"
          data-test="home-agent-dismiss-cancel"
          @click="closeDismiss"
          >{{ t('decide.cancel') }}</Button
        >
        <Button
          :loading="dismissSending"
          data-test="home-agent-dismiss-send"
          @click="sendDismiss"
          >{{ t('agentAccess.dismiss') }}</Button
        >
      </template>
    </Dialog>
  </main>
</template>
