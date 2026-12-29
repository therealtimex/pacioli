<script setup lang="ts">
/**
 * Issue 414: the owner's own name and password, on the Users page. Made
 * once with the approver key, then the key stays put away; changed with the
 * password itself; forgotten, made anew with the key. Below it, the browsers
 * that are signed in with it, each with End: what was approved there and hasn't
 * posted is named first, since it lapses.
 */
import { computed, onMounted, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { NAME_MAX, nameIssue } from '../lib/credentials';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import {
  fieldRefusal,
  isPasswordToken,
  isPrivate,
  PASSWORD_MIN,
  waitOf,
} from '../lib/ownerAccount';
import type {
  OwnerBrowserView,
  SignedOutBrowserView,
  Words,
} from '../lib/ownerAccount';
import { errorWords } from '../lib/pageState';
import { waitingChangeOf } from '../lib/passkeyWords';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import PasswordField from './PasswordField.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import StateBlock from './ui/StateBlock.vue';

/** `start`: from Home's button, the form is open when there is no password. */
const props = defineProps<{ start?: boolean }>();
const emit = defineEmits<{ (e: 'sign-out'): void; (e: 'made'): void }>();

const page = useLoad(() => api.ownerAccount(token()));
const account = page.data;
onMounted(async () => {
  await page.load();
  const a = account.value;
  if (props.start && a && !a.exists && !a.isCopy && isPrivate()) show();
});
const blockState = computed(() =>
  page.error.value && !account.value
    ? 'error'
    : account.value
    ? 'ready'
    : 'loading'
);
/** Signed in with the password: it can change it, not make it anew. */
const withPassword = computed(() => isPasswordToken(session.token));
const tries = computed(
  () => (account.value?.wrongTries ?? 0) + session.wrongTries
);

// --------------------------------------------------------- the password form
const open = ref(false);
const fullName = ref('');
const present = ref('');
const password = ref('');
const tried = ref(false);
const busy = ref(false);
const error = ref('');
const waits = ref(false);
const refusedAt = ref<(Words & { field: string }) | null>(null);
const notice = ref('');
/** Made just now with the key: the next step is to sign in with it. */
const madeNow = ref(false);

const asksName = computed(() => !!account.value && !account.value.name);
const formName = computed(() => account.value?.name ?? fullName.value.trim());
const nameError = computed(() => {
  const key = tried.value && asksName.value ? nameIssue(fullName.value) : null;
  return key ? t(key) : '';
});
const at = (field: 'present' | 'password') =>
  refusedAt.value?.field === field
    ? t(refusedAt.value.key, refusedAt.value.params)
    : tried.value && !(field === 'present' ? present : password).value
    ? t('signin.password.need')
    : '';

function show() {
  open.value = true;
  fullName.value = session.name;
  present.value = password.value = error.value = notice.value = '';
  tried.value = madeNow.value = waits.value = false;
  refusedAt.value = null;
  void focusAfter(
    asksName.value
      ? '#owner-account-name'
      : withPassword.value
      ? '#owner-present'
      : '#owner-password'
  );
}
function hide() {
  open.value = false;
  present.value = password.value = '';
  void focusAfter('#owner-account-open');
}

async function save() {
  if (busy.value) return;
  tried.value = true;
  error.value = '';
  waits.value = false;
  refusedAt.value = null;
  const first = nameError.value
    ? '#owner-account-name'
    : withPassword.value && !present.value
    ? '#owner-present'
    : !password.value
    ? '#owner-password'
    : null;
  if (first) {
    void focusAfter(first);
    return;
  }
  busy.value = true;
  try {
    if (withPassword.value) await change();
    else await make();
    open.value = false;
    present.value = password.value = '';
    await page.load({ keep: true });
    void focusAfter('[data-test=owner-account-notice]');
  } catch (err) {
    refusedAt.value = fieldRefusal(err);
    const seconds = waitOf(err);
    waits.value = !!waitingChangeOf(err);
    if (refusedAt.value)
      void focusAfter(
        refusedAt.value.field === 'present'
          ? '#owner-present'
          : '#owner-password'
      );
    else
      error.value = seconds
        ? t('signin.password.wait', { n: seconds })
        : handleError(err);
  } finally {
    busy.value = false;
  }
}
async function change() {
  const { endedBrowsers } = await api.changeOwnerPassword(token(), {
    present: present.value,
    password: password.value,
  });
  // What the notice of wrong tries asked for is done.
  session.wrongTries = 0;
  notice.value = endedBrowsers
    ? tn('ownerAccount.changedEnded', endedBrowsers)
    : t('ownerAccount.changed');
}
async function make() {
  const named = asksName.value
    ? { fullName: fullName.value.normalize('NFC').trim() }
    : {};
  const { ticket } = await api.prepareOwnerAccount(token(), {
    password: password.value,
    ...named,
  });
  const { name } = await api.makeOwnerAccount(token(), {
    ticket,
    ...named,
    ...ownerAct(formName.value, t('ownerAccount.reason.make')),
  });
  madeNow.value = true;
  notice.value = t('ownerAccount.made', { name });
  // The owner's name may be set with it: the page shows that too.
  emit('made');
}

// ------------------------------------------------------------- the browsers
const others = computed(
  () => account.value?.browsers.filter((b) => !b.isThis) ?? []
);
/** A new password lapses none of it: said before, in case it wasn't them. */
const stillPosts = computed(() => [
  ...new Set(others.value.flatMap((b) => b.openApprovals)),
]);
/** The same, from browsers that have signed out since. */
const goneStillPosts = computed(
  () => account.value?.signedOut.flatMap((b) => b.openApprovals) ?? []
);
/** Asked first only where something approved there would lapse. */
const ending = ref<(OwnerBrowserView | SignedOutBrowserView)[] | null>(null);
/** They have signed out already: only what they approved is taken back. */
const isTakingBack = ref(false);
const lapsing = computed(() => [
  ...new Set(ending.value?.flatMap((b) => b.openApprovals) ?? []),
]);
const endError = ref('');
const endBusy = ref(false);
function askEnd(browsers: OwnerBrowserView[]) {
  ask(browsers);
  if (!lapsing.value.length) void end();
}
function ask(
  browsers: (OwnerBrowserView | SignedOutBrowserView)[],
  takesBack = false
) {
  endError.value = notice.value = '';
  madeNow.value = false;
  ending.value = browsers;
  isTakingBack.value = takesBack;
}
async function end() {
  if (!ending.value || endBusy.value) return;
  endBusy.value = true;
  const ids = ending.value.map((b) => b.id);
  try {
    const { ended, lapsed } = await api.endOwnerBrowsers(token(), {
      ids,
      ...ownerAct(
        account.value?.name ?? session.name,
        t(
          isTakingBack.value
            ? 'ownerAccount.reason.takeBack'
            : 'ownerAccount.reason.end'
        )
      ),
    });
    notice.value = !isTakingBack.value
      ? tn('ownerAccount.ended', ended.length)
      : lapsed.length
      ? tn('ownerAccount.takenBack', lapsed.length)
      : t('ownerAccount.takenBackNone');
    ending.value = null;
    await page.load({ keep: true });
    void focusAfter('[data-test=owner-account-notice]');
  } catch (err) {
    endError.value = handleError(err);
    ending.value = null;
  } finally {
    endBusy.value = false;
  }
}
</script>

<template>
  <SettingsGroup id-base="owner-account" :title="t('ownerAccount.title')">
    <div class="space-y-4 p-4 sm:p-6" data-test="owner-account">
      <Alert
        v-if="notice"
        tone="ok"
        tabindex="-1"
        data-test="owner-account-notice"
        >{{ notice }}</Alert
      >
      <Alert v-if="endError" tone="error" data-test="owner-account-end-error">{{
        endError
      }}</Alert>
      <StateBlock
        :state="blockState"
        :error="errorWords(page.error.value ?? '')"
        retry-focus="block"
        @retry="page.load"
      >
        <div v-if="account" class="space-y-4">
          <p v-if="account.isCopy" data-test="owner-account-copy">
            {{ t('ownerAccount.copy') }}
          </p>
          <template v-else>
            <template v-if="!account.exists">
              <p>{{ t('ownerAccount.none') }}</p>
              <p class="text-sm text-text-muted">
                {{ t('ownerAccount.keyStill') }}
              </p>
            </template>
            <p v-else data-test="owner-account-is">
              {{
                t('ownerAccount.is', {
                  name: account.name ?? '',
                  at: when(account.setAt ?? ''),
                })
              }}
            </p>
            <Notice
              v-if="tries > 0"
              level="attention"
              data-test="owner-account-tries"
              >{{ tn('ownerAccount.tries', tries) }}</Notice
            >
            <p
              v-if="account.unknownNamesTried"
              class="text-sm text-text-muted"
              data-test="owner-account-unknown"
            >
              {{ tn('ownerAccount.unknownNames', account.unknownNamesTried) }}
            </p>

            <p v-if="!isPrivate()" data-test="owner-account-not-private">
              {{ t('signin.password.notPrivate') }}
            </p>
            <div v-else-if="!open" class="flex flex-wrap gap-2">
              <Button
                v-if="madeNow"
                data-test="owner-account-sign-out"
                @click="emit('sign-out')"
                >{{ t('ownerAccount.signOutNow') }}</Button
              >
              <Button
                v-else
                id="owner-account-open"
                :variant="account.exists ? 'outline' : 'primary'"
                data-test="owner-account-open"
                @click="show"
                >{{
                  t(
                    withPassword
                      ? 'ownerAccount.change'
                      : account.exists
                      ? 'ownerAccount.anew'
                      : 'ownerAccount.make'
                  )
                }}</Button
              >
            </div>
            <form
              v-else
              class="space-y-4"
              novalidate
              autocomplete="on"
              data-test="owner-account-form"
              @submit.prevent="save"
            >
              <div v-if="asksName" class="space-y-1">
                <Label for="owner-account-name">{{
                  t('credentials.owner.name')
                }}</Label>
                <Input
                  id="owner-account-name"
                  v-model="fullName"
                  name="username"
                  autocomplete="username"
                  :maxlength="NAME_MAX"
                  :aria-invalid="nameError ? 'true' : undefined"
                  aria-describedby="owner-account-name-help"
                  data-test="owner-account-name"
                />
                <HelpText id="owner-account-name-help">{{
                  t('ownerAccount.nameHelp')
                }}</HelpText>
                <!-- Customer check of v0.4.75, CH: what the name changes for
                     the key, said before it is saved. -->
                <p
                  class="text-sm text-text-muted"
                  data-test="owner-account-name-sets"
                >
                  {{ t('ownerAccount.nameSets') }}
                </p>
                <FieldError v-if="nameError" field="fullName">{{
                  nameError
                }}</FieldError>
              </div>
              <template v-else>
                <p v-if="!withPassword" class="font-medium">
                  {{ t('ownerAccount.signInAs', { name: account.name ?? '' }) }}
                </p>
                <!-- For a password manager: whose password this is. -->
                <input
                  type="text"
                  name="username"
                  autocomplete="username"
                  :value="account.name ?? ''"
                  readonly
                  hidden
                />
              </template>
              <PasswordField
                v-if="withPassword"
                id="owner-present"
                v-model="present"
                :label="t('ownerAccount.present')"
                autocomplete="current-password"
                :error="at('present')"
              />
              <PasswordField
                id="owner-password"
                v-model="password"
                :label="t('ownerAccount.new')"
                autocomplete="new-password"
                :help="t('password.rule', { n: PASSWORD_MIN })"
                :error="at('password')"
              />
              <ul class="list-disc space-y-1 pl-5 text-sm">
                <li>{{ t('password.ownBrowser') }}</li>
                <li v-if="account.exists">
                  {{
                    t(
                      withPassword
                        ? 'ownerAccount.endsOthers'
                        : 'ownerAccount.endsAll'
                    )
                  }}
                </li>
                <li
                  v-if="withPassword && stillPosts.length"
                  data-test="owner-account-still-posts"
                >
                  {{ tn('ownerAccount.stillPosts', stillPosts.length) }}
                  <template v-for="id in stillPosts" :key="id"
                    >{{ ' '
                    }}<router-link
                      :to="{ name: 'detail', params: { id } }"
                      class="link id"
                      >{{ id }}</router-link
                    ></template
                  >
                </li>
                <li
                  v-if="withPassword && goneStillPosts.length"
                  data-test="owner-account-gone-still-posts"
                >
                  {{ tn('ownerAccount.goneStillPosts', goneStillPosts.length) }}
                  <template v-for="id in goneStillPosts" :key="id"
                    >{{ ' '
                    }}<router-link
                      :to="{ name: 'detail', params: { id } }"
                      class="link id"
                      >{{ id }}</router-link
                    ></template
                  >
                </li>
                <li
                  v-if="!withPassword && account.openApprovals.length"
                  data-test="owner-account-lapses"
                >
                  {{
                    tn('ownerAccount.anewLapses', account.openApprovals.length)
                  }}
                  <template v-for="id in account.openApprovals" :key="id"
                    >{{ ' '
                    }}<router-link
                      :to="{ name: 'detail', params: { id } }"
                      class="link id"
                      >{{ id }}</router-link
                    ></template
                  >
                </li>
              </ul>
              <Alert
                v-if="error"
                :tone="waits ? 'info' : 'error'"
                data-test="owner-account-error"
                >{{ error }}</Alert
              >
              <div class="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  :loading="busy"
                  data-test="owner-account-save"
                  >{{ t('ownerAccount.save') }}</Button
                >
                <Button
                  variant="outline"
                  :disabled="busy"
                  data-test="owner-account-cancel"
                  @click="hide"
                  >{{ t('ownerAccount.cancel') }}</Button
                >
              </div>
            </form>

            <div v-if="account.exists" class="space-y-2">
              <h3 class="font-semibold">{{ t('ownerAccount.browsers') }}</h3>
              <p v-if="!account.browsers.length" class="text-text-muted">
                {{ t('ownerAccount.noBrowsers') }}
              </p>
              <ul v-else class="divide-y divide-border">
                <li
                  v-for="b in account.browsers"
                  :key="b.id"
                  class="flex flex-wrap items-center justify-between gap-3 py-3"
                  :data-id="b.id"
                  data-test="owner-browser"
                >
                  <div class="min-w-0">
                    <p class="font-medium">
                      {{
                        t(
                          b.isThis
                            ? 'ownerAccount.browser.this'
                            : 'ownerAccount.browser.elsewhere',
                          { at: when(b.madeAt) }
                        )
                      }}
                    </p>
                    <p class="text-sm text-text-muted">
                      {{
                        t('ownerAccount.browser.seen', { at: when(b.seenAt) })
                      }}
                      <span class="id">{{ b.id }}</span>
                    </p>
                    <p v-if="b.openApprovals.length" class="text-sm">
                      {{
                        tn('ownerAccount.browser.open', b.openApprovals.length)
                      }}
                    </p>
                  </div>
                  <Button
                    v-if="!b.isThis"
                    size="sm"
                    variant="outline"
                    :disabled="endBusy"
                    :aria-label="
                      t('ownerAccount.browser.endOf', { at: when(b.madeAt) })
                    "
                    data-test="owner-browser-end"
                    @click="askEnd([b])"
                    >{{ t('ownerAccount.browser.end') }}</Button
                  >
                </li>
              </ul>
              <Button
                v-if="others.length > 1"
                size="sm"
                variant="outline"
                :disabled="endBusy"
                data-test="owner-browsers-end-all"
                @click="askEnd(others)"
                >{{
                  t(
                    withPassword
                      ? 'ownerAccount.endOthers'
                      : 'ownerAccount.endAll'
                  )
                }}</Button
              >
              <p v-if="account.browsers.length" class="text-sm text-text-muted">
                {{ t('ownerAccount.browser.how') }}
              </p>
            </div>
            <div
              v-if="account.signedOut.length"
              class="space-y-2"
              data-test="owner-signed-out"
            >
              <h3 class="font-semibold">{{ t('ownerAccount.signedOut') }}</h3>
              <p class="text-sm">{{ t('ownerAccount.signedOut.how') }}</p>
              <ul class="divide-y divide-border">
                <li
                  v-for="b in account.signedOut"
                  :key="b.id"
                  class="flex flex-wrap items-center justify-between gap-3 py-3"
                  :data-id="b.id"
                  data-test="owner-signed-out-browser"
                >
                  <div class="min-w-0">
                    <p class="font-medium">
                      {{
                        b.endedAt
                          ? t('ownerAccount.signedOut.at', {
                              at: when(b.endedAt),
                            })
                          : t('ownerAccount.signedOut.unused', {
                              at: when(b.madeAt),
                            })
                      }}
                    </p>
                    <p class="text-sm">
                      <template v-for="id in b.openApprovals" :key="id"
                        ><router-link
                          :to="{ name: 'detail', params: { id } }"
                          class="link id"
                          >{{ id }}</router-link
                        >{{ ' ' }}</template
                      >
                      <span class="id text-text-muted">{{ b.id }}</span>
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    :disabled="endBusy"
                    :aria-label="t('ownerAccount.takeBackOf', { id: b.id })"
                    data-test="owner-take-back"
                    @click="ask([b], true)"
                    >{{ t('ownerAccount.takeBack') }}</Button
                  >
                </li>
              </ul>
            </div>
          </template>
        </div>
      </StateBlock>
    </div>

    <Dialog
      id="owner-browser-end-asked"
      :open="!!ending && lapsing.length > 0"
      dismissal="explicit"
      role="alertdialog"
      data-test="owner-browser-end-asked"
      @close="ending = null"
    >
      <template #title>{{
        t(isTakingBack ? 'ownerAccount.takeBackTitle' : 'ownerAccount.endTitle')
      }}</template>
      <template #description>
        <p>{{ tn('ownerAccount.lapses', lapsing.length) }}</p>
      </template>
      <ul class="list-disc pl-5">
        <li v-for="id in lapsing" :key="id">
          <router-link
            :to="{ name: 'detail', params: { id } }"
            class="link id"
            >{{ id }}</router-link
          >
        </li>
      </ul>
      <template #footer>
        <Button
          variant="outline"
          autofocus
          data-test="owner-browser-keep"
          @click="ending = null"
          >{{
            t(
              isTakingBack
                ? 'ownerAccount.takeBackKeep'
                : 'ownerAccount.endKeep'
            )
          }}</Button
        >
        <Button
          variant="destructive"
          :loading="endBusy"
          data-test="owner-browser-end-yes"
          @click="end"
          >{{
            t(isTakingBack ? 'ownerAccount.takeBack' : 'ownerAccount.endYes')
          }}</Button
        >
      </template>
    </Dialog>
  </SettingsGroup>
</template>
