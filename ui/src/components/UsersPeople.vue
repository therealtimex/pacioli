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
import { byRole } from '../lib/users';
import type { MadeUser, UserAct, UserView } from '../lib/users';
import AddUser from './AddUser.vue';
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
}>();

const page = useLoad(async () => {
  const [users, cashiers] = await Promise.all([
    api.users(token()),
    api.cashiers(token()),
  ]);
  return { ...users, ...cashiers };
});
const access = useLoad(() => api.agentAccess(token()));
/** In the order of the page: the viewers, then the cashiers. */
const people = computed(() =>
  byRole(
    (page.data.value?.users ?? []).filter((u) => u.kind !== 'approver')
  ).flatMap((g) => g.users)
);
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
const asks = (act: UserAct, u: UserView) =>
  act !== 'confirm' && !(act === 'passphrase' && u.password !== 'own');
function start(act: UserAct, user: UserView) {
  notice.value = error.value = reason.value = '';
  tried.value = waits.value = false;
  if (asks(act, user)) asked.value = { act, user };
  else void run(act, user);
}
const why = (act: UserAct) =>
  asksReason.value ? reason.value.trim() : t(`users.reason.${act}`);

async function run(act: UserAct, user: UserView) {
  if (busy.value) return;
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
          ? await api.userPassphrase(token(), signIn, by)
          : await api.newUser(token(), {
              ...by,
              kind: user.kind === 'cashier' ? 'cashier' : 'viewer',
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
async function end(user: UserView, browser: string) {
  if (busy.value) return;
  busy.value = true;
  notice.value = error.value = '';
  try {
    await api.endOwnerBrowsers(token(), {
      ...ownerAct(session.name, t('users.reason.end')),
      ids: [browser],
    });
    notice.value = t('users.done.end', { name: user.name });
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
            <h3 :id="`users-${g.role}`" class="font-semibold" tabindex="-1">
              {{ t(`users.group.${g.role}`) }}
            </h3>
            <ul class="divide-y divide-border">
              <UserRow
                v-for="u in g.users"
                :key="u.signIn"
                :user="u"
                :cashier="cashierOf(u.signIn)"
                :busy="busy"
                :no-passwords="noPasswords"
                @act="(a) => start(a, u)"
                @end="(b) => end(u, b)"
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
  </div>
</template>
