<script setup lang="ts">
/**
 * The approver signs in with the approver token, checked by a harmless read
 * (GET api/approvals?status=pending&limit=1). Nothing about approvals is
 * shown on this page.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import { ADDRESS_GATE } from '../lib/apiError';
import { session, signIn, t } from '../lib/session';
import { focusAfter } from '../lib/focusHeading';
import { rememberName, rememberedName } from '../lib/signinName';
import { mainRefusal } from '../lib/setupGate';
import { placeOf } from '../lib/signin';
import type { MainRefusal } from '../lib/setupGate';
import { isPrivate, type PasswordSignIn } from '../lib/ownerAccount';
import type { MyWait } from '../lib/users';
import { api, handleError } from '../lib/useApi';
import { cashierRefusalKey, isCashierToken } from '../lib/cashiers';
import {
  credentialRefusalKey,
  isCredentialTokenInvalid,
  pageMayOpen,
  personShapeOf,
  VIEWER_HOME,
} from '../lib/credentials';
import WaitForOwner from '../components/WaitForOwner.vue';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import PasswordForm from '../components/PasswordSignIn.vue';
import TokenWhere from '../components/TokenWhere.vue';
import SignOutUntold from '../components/SignOutUntold.vue';

const router = useRouter();
// Without a browser (a test) it is this computer.
const place = placeOf(globalThis.window?.location?.hostname ?? 'localhost');
const route = useRoute();
/**
 * Issue 387: main's file was refused and nobody is signed in: this page is
 * the only one there is, so it says why. The owner's key signs in as ever,
 * and the company list names the way out.
 */
const refusal = ref<MainRefusal | null>(null);
const REFUSED_CODES = ['whatif_copy', 'newer_file', 'update_cut_off'] as const;
// The server's code, and its reason when that says more (a what-if
// copy's reason): for whoever helps, not words of their own.
const refusalCode = computed(() => {
  const r = refusal.value;
  if (!r) return '';
  return r.reason && r.reason !== r.code ? `${r.code}, ${r.reason}` : r.code;
});
const refusalKey = computed(() => {
  const code = refusal.value?.code;
  return (REFUSED_CODES as readonly string[]).includes(code ?? '')
    ? (code as typeof REFUSED_CODES[number])
    : 'unknown';
});
// Issue 387 (v0.4.59): a newer file names the version it asks for.
const refusalWords = computed(() =>
  refusalKey.value === 'newer_file' && refusal.value?.needs
    ? t('signin.mainRefused.newerFileNeeds', { needs: refusal.value.needs })
    : t(`signin.mainRefused.${refusalKey.value}`)
);
/**
 * Issue 414: a name and a password first, where somebody has them; else the
 * key, as ever. Null until the server said so.
 */
const way = ref<'password' | 'key' | null>(null);
/** Undefined: it doesn't say (an older server, or an approval address). */
const passwords = ref<boolean | undefined>();
const takesPassword = computed(() => passwords.value === true && isPrivate());
onMounted(async () => {
  [refusal.value, passwords.value] = await Promise.all([
    mainRefusal(),
    api
      .signInHelp()
      .then((h) => h.password)
      .catch(() => undefined),
  ]);
  way.value = takesPassword.value && !refusal.value ? 'password' : 'key';
});
function use(which: 'password' | 'key') {
  way.value = which;
  error.value = '';
  errorField.value = null;
  void focusAfter(which === 'key' ? '#signin-token' : '#signin-user');
}
const entering = ref('');
/**
 * Issue 414 U3: an approver's password sign-in waits for the owner's tap.
 * Their browser may ask one thing meanwhile, whether it still waits: the
 * page asks every few seconds, and goes on by itself once it's confirmed.
 */
const WAIT_EVERY = 5_000;
const waiting = ref<{
  who: PasswordSignIn;
  wait: Extract<MyWait, { waits: true }>;
} | null>(null);
const waitEnded = ref(false);
const waitOffline = ref(false);
let waitTimer: ReturnType<typeof setTimeout> | null = null;
function stopWaiting() {
  if (waitTimer) clearTimeout(waitTimer);
  waitTimer = null;
}
onBeforeUnmount(stopWaiting);
/** True: confirmed, go on. False: it waits, or has ended. */
async function stillWaits(who: PasswordSignIn): Promise<boolean> {
  try {
    const wait = await api.myWait(who.token);
    waitOffline.value = false;
    if (!wait.waits) return false;
    waiting.value = { who, wait };
    return true;
  } catch (err) {
    if (
      err instanceof ApiError &&
      err.status === 401 &&
      err.code !== ADDRESS_GATE
    ) {
      waitEnded.value = true;
      stopWaiting();
    } else waitOffline.value = true;
    // Ended at the first ask: the screen says so, with what is known.
    waiting.value ??= {
      who,
      wait: {
        ...{ waits: true, name: who.name, why: 'tap', number: null },
        ...{ since: null, until: null, company: null, owner: null },
      },
    };
    return true;
  }
}
function askAgainLater(who: PasswordSignIn) {
  stopWaiting();
  if (waitEnded.value) return;
  waitTimer = setTimeout(async () => {
    if (await stillWaits(who)) askAgainLater(who);
    else await enter(who);
  }, WAIT_EVERY);
}
/** Waiting, or ended: back to the form; their browser is signed out. */
async function leaveWaiting(signOut: boolean) {
  const who = waiting.value?.who;
  stopWaiting();
  if (signOut && who && !waitEnded.value)
    await api.signOutWaiting(who.token).catch(() => undefined);
  waiting.value = null;
  waitEnded.value = waitOffline.value = false;
  void focusAfter('#signin-user');
}
async function enter(who: PasswordSignIn) {
  entering.value = '';
  if (who.kind === 'approver' && (await stillWaits(who))) {
    askAgainLater(who);
    void focusAfter('[data-test="wait-for-owner"] h2, [data-test="wait-ended"]');
    return;
  }
  stopWaiting();
  waiting.value = null;
  try {
    const { device } = await api.session(who.token);
    if (who.kind !== 'owner') {
      const { signIn: id, name: fullName } = who;
      const cashier = who.kind === 'cashier' ? { id, fullName } : null;
      const credential = cashier ? null : id;
      // Issue 414 U3: a named approver, as with their own key.
      const named = who.kind === 'approver';
      signIn(
        who.token,
        fullName,
        who.kind,
        cashier,
        credential,
        named && device,
        true
      );
      // Not kept for the next one: a till's tablet is used by several.
      await router.replace(
        landing(nextPage(), who.kind, named) ??
          (cashier ? '/till' : named ? '/' : { name: VIEWER_HOME })
      );
      return;
    }
    signIn(who.token, who.name, 'approver', null, 'owner', device);
    session.wrongTries = who.wrongTries;
    rememberName(who.name);
    await router.replace(nextPage());
  } catch (err) {
    entering.value = handleError(err);
  }
}
const tokenInput = ref('');
/**
 * #76 S2-4 (lead: A): the last name used on this device is offered as
 * "Signing in as {name}", not asked again; "Not you?" opens the field.
 */
const remembered = rememberedName();
const name = ref(remembered || session.name);
const askName = ref(!remembered);
function notYou() {
  askName.value = true;
  name.value = '';
  void focusAfter('#signin-name');
}
const error = ref('');
/**
 * tools r121 (lead r121, Product/UX S4 2 on fb5cf359): the field the
 * refusal is about, marked aria-invalid and described by the alert, as
 * Settings' time zone field. A missing, wrong or refused key is the key
 * field's; a missing name the name's; anything else (unreachable, the
 * approver surface off, another error) neither's.
 */
const errorField = ref<'token' | 'name' | null>(null);
const checking = ref(false);
/**
 * tools r124 (lead r122, verifier-2 r85 note 2, Product/UX: yes): after
 * every refusal, focus goes to the marked field: the name for a missing
 * name, the key otherwise (as r119 put it there after a refused key). The
 * checks made before sending left it on the Sign in button.
 */
const focusMarked = () =>
  focusAfter(errorField.value === 'name' ? '#signin-name' : '#signin-token');
/** #65: a cashier's sign-in: no name asked (the approver gave theirs). */
const cashierToken = computed(() => isCashierToken(tokenInput.value));
/**
 * #95: a named approver's or a viewer's own sign-in: no name asked (the
 * owner gave it; the server says it: the session's `person`).
 */
const personToken = computed(() => personShapeOf(tokenInput.value));
/**
 * Where to go after signing in: `next` when this sign-in may open it (issue
 * 247: lib/credentials pageMayOpen, the router's and the menu's rule; a
 * company address in Settings then becomes This device for anyone but the
 * owner, by the route's guard).
 */
function landing(
  next: string,
  role: 'approver' | 'cashier' | 'viewer',
  named = false
) {
  const to = router.resolve(next);
  return pageMayOpen(role, named, String(to.name ?? ''), to.path) ? next : null;
}

const nextPage = () =>
  typeof route.query.next === 'string' && route.query.next.startsWith('/')
    ? route.query.next
    : '/';

async function submit() {
  error.value = '';
  errorField.value = null;
  const token = tokenInput.value.trim();
  if (!token) {
    error.value = t('signin.needToken');
    errorField.value = 'token';
    void focusMarked();
    return;
  }
  if (!cashierToken.value && !personToken.value && !name.value.trim()) {
    askName.value = true;
    error.value = t('signin.needName');
    errorField.value = 'name';
    void focusMarked();
    return;
  }
  checking.value = true;
  try {
    const next = nextPage();
    // #65: the session says who the token is. A cashier signs in under the
    // name the approver gave and opens the till; an approver as before.
    const who = await api.session(token);
    // #95: a named approver or a viewer: who they are comes from the
    // sign-in itself (the session's `person`); the name can't be changed
    // here.
    const me = who.person;
    if (me && (me.kind === 'viewer' || who.role === 'viewer')) {
      signIn(token, me.name ?? '', 'viewer', null, me.credential);
      tokenInput.value = '';
      await router.replace(landing(next, 'viewer') ?? { name: VIEWER_HOME });
      return;
    }
    if (me && me.kind === 'approver') {
      signIn(token, me.name ?? '', 'approver', null, me.credential, who.device);
      tokenInput.value = '';
      await router.replace(landing(next, 'approver', true) ?? '/');
      return;
    }
    if (who.role === 'cashier' && who.cashier) {
      signIn(token, who.cashier.fullName, 'cashier', who.cashier);
      tokenInput.value = '';
      await router.replace(landing(next, 'cashier') ?? '/till');
      return;
    }
    if (!name.value.trim()) {
      askName.value = true;
      error.value = t('signin.needName');
      errorField.value = 'name';
      void focusMarked();
      return;
    }
    // Issue 387: while main's file is refused its approvals answer 409
    // with the refusal; the session took the owner's key already, so it is
    // right: signed in, and the guard sends the owner to the company list.
    await api.check(token).catch((e: unknown) => {
      if (
        !(
          refusal.value &&
          e instanceof ApiError &&
          e.status === 409 &&
          e.code === 'CONFLICT'
        )
      )
        throw e;
    });
    // #95: the owner's key says so (an older server doesn't: still the
    // owner, as before).
    signIn(
      token,
      name.value.trim(),
      'approver',
      null,
      me?.credential ?? null,
      who.device
    );
    rememberName(name.value);
    tokenInput.value = '';
    await router.replace(next);
  } catch (err) {
    // Issue 387 (v0.4.59): while main's file is refused, its own people's
    // keys aren't known (their sign-ins are in that file): say why.
    if (
      refusal.value &&
      err instanceof ApiError &&
      (isCredentialTokenInvalid(err.code) ||
        err.code === 'cashier_token_invalid')
    ) {
      error.value = t('signin.mainRefused.people');
      errorField.value = 'token';
      void focusMarked();
      return;
    }
    const cashierWords =
      err instanceof ApiError
        ? cashierRefusalKey(err.code) ?? credentialRefusalKey(err.code)
        : null;
    if (cashierWords) {
      error.value = t(cashierWords);
      errorField.value = 'token';
    } else if (err instanceof ApiError) {
      // The web address in front of Pacioli answered: no key was asked.
      if (err.code === ADDRESS_GATE) error.value = t('app.addressGate');
      else if (err.status === 403) {
        error.value = t('signin.agentToken');
        errorField.value = 'token';
      } else if (err.status === 401) {
        error.value = t('signin.wrongToken', { message: err.message });
        errorField.value = 'token';
      } else if (err.code === 'APPROVER_SURFACE_DISABLED')
        error.value = t('signin.disabled', { message: err.message });
      else if (err.status === 0) error.value = t('app.unreachable');
      else
        error.value = t('app.error', {
          message: `${err.code}: ${err.message}`,
        });
    } else {
      error.value = t('app.error', { message: String(err) });
    }
    // tools r119 (Product/UX S4 1 on 54959bc4): a refused sign-in puts focus
    // back on the key field, as setup puts it on the field it refused; the
    // button was disabled while the key was checked, so focus fell to the
    // page. The words are announced by the alert.
    void focusMarked();
  } finally {
    checking.value = false;
  }
}
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4">
    <!-- Task a5l (G3 area 5, issue 165; Product/UX Q4): a centred form, its
         title above the Card, as Set up the company. -->
    <PageHeader
      :title="t('signin.title')"
      :intro="t(way === 'password' ? 'signin.password.intro' : 'signin.intro')"
    />
    <Card
      v-if="way === 'password'"
      class="p-5 sm:p-6 space-y-4"
      data-test="signin-by-password"
    >
      <Notice
        v-if="session.notice"
        level="attention"
        data-test="signin-notice"
        >{{ session.notice }}</Notice
      >
      <SignOutUntold />
      <Alert v-if="entering" tone="error">{{ entering }}</Alert>
      <WaitForOwner
        v-if="waiting"
        :name="waiting.wait.name"
        :company-name="waiting.wait.company ?? ''"
        :owner="waiting.wait.owner ?? t('waitOwner.theOwner')"
        :number="waiting.wait.number ?? ''"
        :until="waiting.wait.until ?? ''"
        :why="waiting.wait.why"
        :ended="waitEnded"
        :offline="waitOffline"
        @sign-out="leaveWaiting(true)"
        @back="leaveWaiting(false)"
      />
      <PasswordForm
        v-else
        :name="remembered"
        @signed-in="enter"
        @use-key="use('key')"
      />
    </Card>
    <Card
      v-else-if="way === 'key'"
      as="form"
      class="p-5 sm:p-6 space-y-4"
      data-test="signin"
      autocomplete="off"
      @submit.prevent="submit"
    >
      <Notice
        v-if="refusal"
        level="attention"
        data-test="signin-main-refused"
        :data-code="refusal.code"
      >
        <p data-test="signin-main-refused-words">{{ refusalWords }}</p>
        <p v-if="refusal.others" data-test="signin-main-refused-others">
          {{ t('signin.mainRefused.others') }}
        </p>
        <p class="text-sm text-text-muted" data-test="signin-main-refused-code">
          {{ t('signin.mainRefused.code', { code: refusalCode }) }}
        </p>
      </Notice>
      <p data-test="signin-where-line">{{ t('signin.where.line') }}</p>
      <details class="text-sm" data-test="signin-where">
        <summary class="link cursor-pointer w-fit">
          {{ t('signin.where.title') }}
        </summary>
        <div class="pt-2"><TokenWhere :place="place" /></div>
      </details>

      <!-- Why you were signed out: about the key this form asks for. -->
      <Notice
        v-if="session.notice"
        level="attention"
        data-test="signin-notice"
        >{{ session.notice }}</Notice
      >
      <SignOutUntold />

      <div class="space-y-2">
        <Label for="signin-token">{{ t('signin.token') }}</Label>
        <Input
          id="signin-token"
          v-model="tokenInput"
          class="id"
          type="password"
          name="approver-token"
          autocomplete="off"
          spellcheck="false"
          :aria-invalid="errorField === 'token' ? 'true' : undefined"
          :aria-describedby="
            errorField === 'token' ? 'signin-error' : undefined
          "
          data-test="token"
        />
      </div>
      <p class="text-sm text-text-muted" data-test="signin-cashier-label">
        {{ t('signin.cashierLabel') }}
      </p>
      <p v-if="cashierToken" class="text-sm" data-test="signin-cashier">
        {{ t('signin.cashier') }}
      </p>
      <p
        v-else-if="personToken"
        class="text-sm"
        :data-kind="personToken"
        data-test="signin-person"
      >
        {{ t(`signin.person.${personToken}`) }}
      </p>
      <p
        v-else-if="!askName"
        class="text-sm flex flex-wrap items-center gap-x-2"
        data-test="signin-as"
      >
        <span>{{ t('signin.as', { name }) }}</span>
        <Button
          variant="link"
          size="sm"
          data-test="signin-not-you"
          @click="notYou"
          >{{ t('signin.notYou') }}</Button
        >
      </p>
      <div v-else class="space-y-2">
        <Label for="signin-name">{{ t('signin.name') }}</Label>
        <Input
          id="signin-name"
          v-model="name"
          type="text"
          name="approver-name"
          maxlength="200"
          :aria-invalid="errorField === 'name' ? 'true' : undefined"
          :aria-describedby="
            errorField === 'name'
              ? 'signin-name-help signin-error'
              : 'signin-name-help'
          "
          data-test="name"
        />
        <HelpText id="signin-name-help">{{ t('signin.nameHelp') }}</HelpText>
      </div>

      <Alert
        v-if="error"
        id="signin-error"
        tone="error"
        data-test="signin-error"
        >{{ error }}</Alert
      >

      <Button type="submit" class="w-full" :loading="checking">
        {{ checking ? t('signin.checking') : t('signin.submit') }}
      </Button>
      <p class="text-sm text-text-muted">{{ t('signin.session') }}</p>
      <!-- Issue 414: the way back to it, or that there is one. -->
      <div v-if="takesPassword" class="text-sm">
        <p>{{ t('signin.password.anewWithKey') }}</p>
        <Button
          variant="link"
          size="sm"
          class="-ml-3"
          data-test="signin-use-password"
          @click="use('password')"
          >{{ t('signin.password.usePassword') }}</Button
        >
      </div>
      <div
        v-else-if="passwords !== undefined"
        class="space-y-2 text-sm text-text-muted"
        data-test="signin-offer"
      >
        <p>
          {{
            t(
              passwords ? 'signin.password.notPrivate' : 'signin.password.offer'
            )
          }}
        </p>
        <p v-if="!passwords && place !== 'here'" data-test="signin-offer-away">
          {{ t('signin.password.offerAway') }}
        </p>
      </div>
    </Card>
  </main>
</template>
