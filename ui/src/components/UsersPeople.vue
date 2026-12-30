<script setup lang="ts">
/**
 * Issue 414: the viewers and cashiers of the company, on the Users page: each
 * with how they sign in and what the owner can do, by role, and the way to add
 * one. A passphrase is in its dialog only. Whoever still has a long key goes on
 * as before; the page only offers a password.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { isPrivate } from '../lib/ownerAccount';
import { errorWords } from '../lib/pageState';
import { PAGE_SIZE, pageOf, pageQuery, pageRows } from '../lib/paging';
import { waitingChangeOf } from '../lib/passkeyWords';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { byRole, listedWithPassword, waitsOf } from '../lib/users';
import type { MadeUser, UserAct, UserView } from '../lib/users';
import AddUser from './AddUser.vue';
import { lapseSummary } from '../lib/lapseWords';
import LapseDocuments from './LapseDocuments.vue';
import CashiersNotice from './CashiersNotice.vue';
import PassphraseOnce from './PassphraseOnce.vue';
import UserRow from './UserRow.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import Pager from './ui/Pager.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import StateBlock from './ui/StateBlock.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  /** From the till: its cashiers first in sight. */
  cashiers?: boolean;
  /** From Home: this person's row. */
  person?: string;
  hostname?: string;
}>();
const emit = defineEmits<{
  (e: 'reads', user: UserView): void;
  (e: 'approver'): void;
  /** Somebody was made, changed or removed: the page's other lists. */
  (e: 'changed'): void;
  /** The Lead's V1: a long key in place of this approver's password. */
  (e: 'long-key', signIn: string): void;
}>();

const page = useLoad(async () => {
  const [users, cashiers] = await Promise.all([
    api.users(token()),
    api.cashiers(token()),
  ]);
  return { ...users, ...cashiers };
});
const access = useLoad(() => api.agentAccess(token()));
/**
 * In the order of the page: approvers with a password (issue 414 U3; one with
 * a key only is in the keys' list below), the viewers, then the cashiers.
 */
const people = computed(() =>
  byRole((page.data.value?.users ?? []).filter(listedWithPassword)).flatMap(
    (g) => g.users
  )
);
/** Issue 414 U3: from Home's "It wasn't them": what they approved lapses. */
const isNotThem = (user: UserView) =>
  route.query.why === 'notThem' && user.signIn === props.person;
const route = useRoute();
const router = useRouter();
const current = computed(() => pageOf(route.query.page, people.value.length));
const groups = computed(() => byRole(pageRows(people.value, current.value)));
const cashierOf = (id: string) =>
  page.data.value?.cashiers.find((c) => c.id === id);
const block = computed(() =>
  page.error.value && !page.data.value
    ? 'error'
    : !page.data.value
    ? 'loading'
    : people.value.length
    ? 'ready'
    : 'empty'
);
onMounted(async () => {
  void access.load();
  await page.load();
  const at = people.value.findIndex((u) => u.signIn === props.person);
  if (at >= 0) {
    // Of a long list, their page.
    if (at >= PAGE_SIZE)
      await router.replace({
        query: pageQuery(route.query, Math.floor(at / PAGE_SIZE) + 1),
      });
    // It wasn't them: on the new passphrase, never on "Seen".
    await focusAfter(
      `[data-id="${people.value[at].signIn}"] [data-test="user-passphrase"]`
    );
  } else if (props.cashiers)
    await focusAfter(
      groups.value.some((g) => g.role === 'cashier')
        ? '#users-cashier'
        : '#users-name'
    );
});

/** Issue 68: the first person who signs in here: the agent needs its key. */
const agent = computed(() => {
  const company = access.data.value?.company;
  if (!company || !page.data.value || people.value.length) return null;
  if (company.key?.agentKeyRequired === true) return null;
  return company.keyInUseAt ? 'keyInUse' : 'willNeed';
});
const agentStep = ref(false);

const notice = ref('');
const error = ref('');
const waits = ref(false);
const busy = ref(false);
/** The new passphrase: in its dialog only, dropped when it closes. */
const made = ref<MadeUser | null>(null);
onBeforeUnmount(() => (made.value = null));

async function show(m: MadeUser) {
  notice.value = error.value = '';
  made.value = m;
  await reload();
}
async function reload() {
  await page.load({ keep: true });
  emit('changed');
}
function closeMade() {
  const m = made.value;
  made.value = null;
  if (!m) return;
  if (m.agentTokenNowRequired && !access.data.value?.company.keyInUseAt) {
    agentStep.value = true;
    void focusAfter('[data-test="users-agent-connect"]');
    return;
  }
  notice.value = t('users.once.after', { name: m.name });
  void focusAfter('[data-test="users-notice"]');
}

/** What is asked before it happens; the rest happens at once. */
const asked = ref<{ act: UserAct; user: UserView } | null>(null);
const reason = ref('');
const tried = ref(false);
const asksReason = computed(() => asked.value?.act === 'remove');
const saysSession = computed(
  () =>
    !!asked.value?.user.openSession &&
    (asked.value.act === 'remove' || asked.value.act === 'make-new')
);
/** Issue 414 U3.2b: the server's list of what their new passphrase lapses. */
const passphraseLapsesOf = (u: UserView) =>
  page.data.value?.passphraseLapses?.[u.signIn] ?? [];
const asks = (act: UserAct, u: UserView) =>
  act !== 'confirm' &&
  act !== 'passkey-confirm' &&
  // Every button that lapses something names it first (the Lead's V4).
  !(
    act === 'passphrase' &&
    u.password !== 'own' &&
    !passphraseLapsesOf(u).length
  );
function start(act: UserAct, user: UserView) {
  if (act === 'long-key') return emit('long-key', user.signIn);
  notice.value = error.value = reason.value = '';
  tried.value = waits.value = false;
  if (asks(act, user)) {
    asked.value = { act, user };
    // 339177b3's I: what lapses as it is now, not as the page was opened.
    void page.load({ keep: true });
  } else void run(act, user);
}
const why = (act: UserAct) =>
  asksReason.value ? reason.value.trim() : t(`users.reason.${act}`);

async function run(act: UserAct, user: UserView) {
  // The long key is the keys' list's step (Credentials): never an act here.
  if (busy.value || act === 'long-key') return;
  tried.value = true;
  if (asksReason.value && !reason.value.trim()) {
    void focusAfter('#users-reason');
    return;
  }
  busy.value = true;
  error.value = '';
  waits.value = false;
  const by = ownerAct(session.name, why(act));
  const { signIn, name } = user;
  try {
    if (act === 'passphrase' || act === 'make-new') {
      const m =
        act === 'passphrase'
          ? await api.userPassphrase(token(), signIn, {
              ...by,
              ...(isNotThem(user) ? { isNotThem: true } : {}),
              // 339177b3's I: signed with it; LAPSES_CHANGED if it differs.
              ...(page.data.value?.passkeysOn
                ? { lapses: passphraseLapsesOf(user) }
                : {}),
            })
          : await api.newUser(token(), {
              ...by,
              kind: user.kind,
              fullName: name,
              replaces: signIn,
            });
      asked.value = null;
      await show(m);
      return;
    }
    await api.userAct(token(), signIn, act, by);
    asked.value = null;
    notice.value = t(`users.done.${act}`, { name });
    await reload();
    void focusAfter('[data-test="users-notice"]');
  } catch (err) {
    waits.value = !!waitingChangeOf(err);
    error.value = handleError(err);
    if (waits.value) asked.value = null;
  } finally {
    busy.value = false;
  }
}
/**
 * The Lead's V4 rule: a button that lapses something says so first, with the
 * documents by name; with nothing to lapse it asks nothing more.
 */
const askedLapses = computed(() => {
  const was = asked.value;
  if (!was) return [];
  // 339177b3's I: as the list is now, loaded again when the question opened.
  const a = {
    ...was,
    user:
      (page.data.value?.users ?? []).find(
        (u) => u.signIn === was.user.signIn
      ) ?? was.user,
  };
  if (a.act === 'remove') return a.user.openApprovals ?? [];
  if (a.act === 'end-old-key') return a.user.keyApprovals ?? [];
  // Issue 414 U3.2b (the Lead): with passkeys on, a new passphrase lapses
  // what they approved, as Remove does; with passkeys off it is kept. The
  // server's own list, from the function the act uses (the Lead, 19:52Z).
  if (a.act === 'passphrase') return passphraseLapsesOf(a.user);
  return [];
});
const ending = ref<{ user: UserView; browser: string; ids: string[] } | null>(
  null
);
function askEnd(user: UserView, browser: string) {
  const ids = user.browsers.find((b) => b.id === browser)?.openApprovals ?? [];
  if (ids.length) {
    notice.value = error.value = '';
    ending.value = { user, browser, ids };
  } else void end(user, browser);
}
async function end(user: UserView, browser: string, isTakeBack = false) {
  if (busy.value) return;
  busy.value = true;
  notice.value = error.value = '';
  try {
    await api.endOwnerBrowsers(token(), {
      ...ownerAct(session.name, t('users.reason.end')),
      ids: [browser],
    });
    ending.value = null;
    notice.value = t(
      isTakeBack
        ? 'users.done.takeBack'
        : user.kind === 'approver' && page.data.value?.passkeysOn
        ? 'users.done.endOnly'
        : 'users.done.end',
      { name: user.name }
    );
    await reload();
    void focusAfter('[data-test="users-notice"]');
  } catch (err) {
    error.value = handleError(err);
  } finally {
    busy.value = false;
  }
}
const noPasswords = computed(() => !!page.data.value?.isCopy || !isPrivate());
</script>

<template>
  <div class="space-y-4" data-test="users-people">
    <Alert v-if="notice" tone="ok" tabindex="-1" data-test="users-notice">{{
      notice
    }}</Alert>
    <Alert
      v-if="error && !asked"
      :tone="waits ? 'info' : 'error'"
      data-test="users-error"
      >{{ error }}</Alert
    >
    <Notice
      v-if="agentStep"
      level="attention"
      :title="t('cashiers.agent.stepTitle')"
      data-test="users-agent-note"
    >
      <p>{{ t('credentials.agentNow') }}</p>
      <template #action>
        <Button
          size="sm"
          :to="{ name: 'agent-key' }"
          data-test="users-agent-connect"
          >{{ t('agentAccess.do.connect') }}</Button
        >
      </template>
    </Notice>
    <CashiersNotice
      v-if="page.data.value"
      :cashiers="page.data.value.cashiers"
      :old-until="page.data.value.oldUntil"
    />

    <SettingsGroup id-base="users-list" :title="t('users.list')">
      <div class="p-4 sm:p-6">
        <StateBlock
          :state="block"
          :error="errorWords(page.error.value ?? '')"
          retry-focus="block"
          @retry="page.load"
        >
          <template #empty>{{ t('users.none') }}</template>
          <Button
            v-if="!noPasswords"
            variant="outline"
            size="sm"
            class="mb-4"
            data-test="users-to-form"
            @click="focusAfter('#users-name')"
            >{{ t('users.add.title') }}</Button
          >
          <section
            v-for="g in groups"
            :key="g.role"
            class="mb-4 last:mb-0"
            :aria-labelledby="`users-${g.role}`"
          >
            <h3
              :id="`users-${g.role}`"
              class="font-semibold"
              tabindex="-1"
              :data-test="`users-group-${g.role}`"
            >
              {{ t(`users.group.${g.role}`) }}
            </h3>
            <!-- Product/UX's S4 of U3.1: said once above the approvers, not on each row. -->
            <p
              v-if="
                g.role === 'approver' &&
                page.data.value?.passkeysOn &&
                g.users.some((u) => waitsOf(u)?.why === 'peopleConfirmed')
              "
              class="mt-1 text-sm text-muted-foreground"
              data-test="users-passkeys-note"
            >
              {{ t('users.passkeysNote') }}
            </p>
            <ul class="divide-y divide-border">
              <UserRow
                v-for="u in g.users"
                :key="u.signIn"
                :user="u"
                :cashier="cashierOf(u.signIn)"
                :busy="busy"
                :no-passwords="noPasswords"
                :passkeys-on="!!page.data.value?.passkeysOn"
                @act="(a) => start(a, u)"
                @end="(b) => askEnd(u, b)"
                @take-back="(b) => end(u, b, true)"
                @reads="emit('reads', u)"
              />
            </ul>
          </section>
          <Pager
            v-if="people.length > PAGE_SIZE"
            :total="people.length"
            :page="current"
            class="mt-2"
          >
            <template #count>{{ tn('users.count', people.length) }}</template>
          </Pager>
        </StateBlock>
      </div>
    </SettingsGroup>

    <SettingsGroup id-base="users-new" :title="t('users.add.title')">
      <p v-if="noPasswords" class="p-4 sm:p-6" data-test="users-no-passwords">
        {{
          t(
            page.data.value?.isCopy
              ? 'ownerAccount.copy'
              : 'signin.password.notPrivate'
          )
        }}
      </p>
      <AddUser
        v-else
        :agent="agent"
        :role="cashiers ? 'cashier' : undefined"
        :hostname="hostname"
        :passkeys-on="!!page.data.value?.passkeysOn"
        @made="show"
        @approver="emit('approver')"
      />
    </SettingsGroup>

    <PassphraseOnce :made="made" :hostname="hostname" @close="closeMade" />

    <Dialog
      id="users-asked"
      :open="!!asked"
      dismissal="explicit"
      role="alertdialog"
      data-test="users-asked"
      @close="asked = null"
    >
      <template #title>{{
        asked
          ? t(`users.ask.${asked.act}.title`, { name: asked.user.name })
          : ''
      }}</template>
      <template #description>
        <p>
          {{
            asked
              ? t(`users.ask.${asked.act}.what`, { name: asked.user.name })
              : ''
          }}
        </p>
        <p
          v-if="
            asked?.act === 'make-new' &&
            cashierOf(asked.user.signIn)?.makeNew === 'changed'
          "
          class="font-semibold"
          data-test="users-asked-changed"
        >
          {{ t('cashiers.renewChanged') }}
        </p>
        <p
          v-if="
            asked?.act === 'passphrase' &&
            asked.user.kind === 'approver' &&
            isNotThem(asked.user)
          "
          class="font-semibold"
          data-test="users-asked-not-them"
        >
          {{
            t(
              page.data.value?.passkeysOn
                ? 'users.ask.passphrase.notThemPasskeys'
                : 'users.ask.passphrase.notThem',
              { name: asked.user.name }
            )
          }}
        </p>
        <p
          v-else-if="
            asked?.act === 'passphrase' &&
            asked.user.kind === 'approver' &&
            !page.data.value?.passkeysOn
          "
          data-test="users-asked-keeps"
        >
          {{ t('users.ask.passphrase.keeps', { name: asked.user.name }) }}
        </p>
        <p
          v-if="asked && saysSession"
          class="font-semibold"
          data-test="users-asked-session"
        >
          {{
            t(
              cashierOf(asked.user.signIn)?.sessionWaits
                ? 'cashiers.sessionWaits'
                : 'cashiers.openSession',
              { session: asked.user.openSession ?? '' }
            )
          }}
        </p>
        <p
          v-if="askedLapses.length"
          class="font-semibold break-words"
          data-test="users-asked-lapses"
        >
          {{
            tn(`users.lapses.${asked?.act}`, askedLapses.length, {
              name: asked?.user.name ?? '',
              ids: lapseSummary(
                askedLapses,
                page.data.value?.approvalDocuments
              ),
            })
          }}
        </p>
        <LapseDocuments
          :ids="askedLapses"
          :documents="page.data.value?.approvalDocuments"
        />
      </template>
      <div class="space-y-3">
        <div v-if="asksReason" class="space-y-1">
          <Label for="users-reason">{{ t('companies.act.reason') }}</Label>
          <Textarea
            id="users-reason"
            v-model="reason"
            rows="2"
            :aria-invalid="tried && !reason.trim()"
            data-test="users-reason"
          />
          <FieldError v-if="tried && !reason.trim()" field="reason">{{
            t('credentials.reasonRequired')
          }}</FieldError>
        </div>
        <Alert v-if="error" tone="error" data-test="users-asked-error">{{
          error
        }}</Alert>
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="busy"
          autofocus
          data-test="users-asked-no"
          @click="asked = null"
          >{{ t('decide.cancel') }}</Button
        >
        <Button
          :variant="asked?.act === 'remove' ? 'destructive' : 'primary'"
          :loading="busy"
          data-test="users-asked-yes"
          @click="asked && run(asked.act, asked.user)"
          >{{ asked ? t(`users.ask.${asked.act}.yes`) : '' }}</Button
        >
      </template>
    </Dialog>
    <Dialog
      id="users-end-asked"
      :open="!!ending"
      dismissal="explicit"
      role="alertdialog"
      data-test="users-end-asked"
      @close="ending = null"
    >
      <template #title>{{
        ending ? t('users.ask.end.title', { name: ending.user.name }) : ''
      }}</template>
      <template #description>
        <p class="font-semibold break-words" data-test="users-end-lapses">
          {{
            ending
              ? tn('users.lapses.end', ending.ids.length, {
                  name: ending.user.name,
                  ids: lapseSummary(
                    ending.ids,
                    page.data.value?.approvalDocuments
                  ),
                })
              : ''
          }}
        </p>
        <LapseDocuments
          v-if="ending"
          :ids="ending.ids"
          :documents="page.data.value?.approvalDocuments"
        />
        <Alert v-if="error" tone="error" data-test="users-end-error">{{
          error
        }}</Alert>
      </template>
      <template #footer>
        <Button
          variant="outline"
          :disabled="busy"
          autofocus
          data-test="users-end-no"
          @click="ending = null"
          >{{ t('decide.cancel') }}</Button
        >
        <Button
          variant="destructive"
          :loading="busy"
          data-test="users-end-yes"
          @click="ending && end(ending.user, ending.browser)"
          >{{ t('ownerAccount.browser.end') }}</Button
        >
      </template>
    </Dialog>
  </div>
</template>
