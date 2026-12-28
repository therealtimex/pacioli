<script setup lang="ts">
/**
 * Issue 414: sign in with your own name and password. A refusal never says
 * which of the two was wrong, and after too many tries the wait is shown. The
 * form is one a browser's password manager can fill. The password leaves this
 * page once, in the request, and is dropped when it fits. With a temporary
 * passphrase the person chooses their own password here, and is in.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ApiError } from '../lib/api';
import { focusAfter } from '../lib/focusHeading';
import { fieldRefusal, PASSWORD_MIN, waitOf } from '../lib/ownerAccount';
import type {
  ChoosePassword,
  PasswordSignIn,
  WhichCompany,
} from '../lib/ownerAccount';
import { t } from '../lib/session';
import { api, handleError } from '../lib/useApi';
import PasswordField from './PasswordField.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = withDefaults(defineProps<{ name?: string }>(), { name: '' });
const emit = defineEmits<{
  (e: 'signed-in', who: PasswordSignIn): void;
  (e: 'use-key'): void;
}>();

const name = ref(props.name);
const password = ref('');
const busy = ref(false);
const error = ref('');
const missing = ref<'name' | 'password' | null>(null);
const choose = ref<WhichCompany | null>(null);
/** The first sign-in: the passphrase fits, and they choose their own. */
const first = ref<ChoosePassword | null>(null);
const own = ref('');
const ownError = ref('');

/** Seconds until the next try; the server counts, this only shows it. */
const left = ref(0);
let clock: ReturnType<typeof setInterval> | undefined;
function stop() {
  clearInterval(clock);
  clock = undefined;
}
function wait(seconds: number) {
  stop();
  left.value = seconds;
  clock = setInterval(() => {
    left.value -= 1;
    if (left.value > 0) return;
    stop();
    error.value = '';
  }, 1000);
}
onBeforeUnmount(stop);

/**
 * Issue 414 U3.2a: the phone address's trial address takes no password. Said before anything is typed: an empty try is refused
 * there before anything is read, and elsewhere as an empty name, never
 * counted.
 */
const trial = ref(false);
onMounted(async () => {
  const at = typeof window === 'undefined' ? null : window.location;
  // The trial address: plain http, at a name without a dot.
  if (at?.protocol !== 'http:' || at.hostname.includes('.')) return;
  try {
    await api.passwordSignIn({ name: '', password: '' });
  } catch (err) {
    trial.value =
      err instanceof ApiError && err.code === 'PASSWORD_NEEDS_HTTPS';
  }
});

const submitWords = computed(() =>
  left.value > 0
    ? t('signin.password.waitButton', { n: left.value })
    : t(busy.value ? 'signin.checking' : 'signin.submit')
);

async function submit(company?: string) {
  if (busy.value || left.value > 0) return;
  error.value = '';
  missing.value = !name.value.trim()
    ? 'name'
    : !password.value
    ? 'password'
    : null;
  if (missing.value) {
    void focusAfter(
      missing.value === 'name' ? '#signin-user' : '#signin-password'
    );
    return;
  }
  busy.value = true;
  try {
    const answer = await api.passwordSignIn({
      name: name.value.trim(),
      password: password.value,
      ...(company ? { company } : {}),
      ...(first.value ? { newPassword: own.value } : {}),
    });
    if ('choosePassword' in answer) {
      choose.value = null;
      first.value = answer;
      void focusAfter('#signin-own');
      return;
    }
    if ('chooseFrom' in answer) {
      choose.value = answer;
      void focusAfter('#signin-which');
      return;
    }
    password.value = own.value = '';
    first.value = null;
    emit('signed-in', {
      ...answer,
      wrongTries: answer.wrongTries + (choose.value?.wrongTries ?? 0),
    });
  } catch (err) {
    choose.value = null;
    const at = first.value && fieldRefusal(err);
    if (at) {
      ownError.value = t(at.key, at.params);
      void focusAfter('#signin-own');
      return;
    }
    // Late, or used by somebody else in between: from the start again.
    if (first.value && !waitOf(err)) back();
    const seconds = waitOf(err);
    if (seconds) {
      wait(seconds);
      // Issue 414 U3.2a: only the phone's address is https; there a browser
      // signed in before isn't kept waiting by others' tries (339177b3's S3).
      const atPhone =
        typeof window !== 'undefined' && window.location?.protocol === 'https:';
      error.value = [
        t('signin.password.wait', { n: seconds }),
        ...(atPhone ? [t('signin.password.waitPhone')] : []),
      ].join(' ');
    } else {
      error.value = handleError(err);
      void focusAfter('#signin-password');
    }
  } finally {
    busy.value = false;
  }
}
function saveOwn() {
  ownError.value = own.value ? '' : t('signin.password.need');
  if (ownError.value) {
    void focusAfter('#signin-own');
    return;
  }
  void submit(first.value?.company);
}
function back() {
  choose.value = first.value = null;
  password.value = own.value = ownError.value = '';
  void focusAfter('#signin-password');
}
</script>

<template>
  <div v-if="choose" class="space-y-4" data-test="signin-which">
    <h2 id="signin-which" class="font-semibold" tabindex="-1">
      {{ t('signin.password.which') }}
    </h2>
    <ul class="space-y-2">
      <li v-for="c in choose.chooseFrom" :key="c.id">
        <Button
          variant="outline"
          class="w-full"
          :disabled="busy"
          :data-company="c.id"
          data-test="signin-company"
          @click="submit(c.id)"
          ><span class="min-w-0 break-words">{{ c.name || c.id }}</span></Button
        >
      </li>
    </ul>
    <Button variant="link" size="sm" :disabled="busy" @click="back">{{
      t('signin.password.another')
    }}</Button>
  </div>
  <form
    v-else-if="first"
    class="space-y-4"
    novalidate
    autocomplete="on"
    data-test="signin-first"
    @submit.prevent="saveOwn"
  >
    <div class="space-y-1">
      <h2 class="font-semibold break-words">
        {{ t('signin.first.title', { name: first.name }) }}
      </h2>
      <p v-if="first.companyName" class="break-words text-text-muted">
        {{ first.companyName }}
      </p>
      <p>{{ t('signin.first.what') }}</p>
      <!-- 339177b3's S4 of U3.1: said before they choose, not after. -->
      <p
        v-if="first.passkeysWait"
        role="status"
        class="font-medium"
        data-test="signin-first-passkeys"
      >
        {{ t('signin.first.passkeys') }}
      </p>
    </div>
    <!-- For a password manager: whose password this is. -->
    <input
      type="text"
      name="username"
      autocomplete="username"
      :value="first.name"
      readonly
      hidden
    />
    <PasswordField
      id="signin-own"
      v-model="own"
      :label="t('ownerAccount.new')"
      autocomplete="new-password"
      :help="t('password.rule', { n: PASSWORD_MIN })"
      :error="ownError"
    />
    <p class="text-sm">{{ t('password.ownBrowser') }}</p>
    <Alert v-if="error" tone="error" data-test="signin-first-error">{{
      error
    }}</Alert>
    <Button
      type="submit"
      class="w-full"
      :loading="busy"
      :disabled="left > 0"
      data-test="signin-first-save"
      >{{
        left > 0
          ? t('signin.password.waitButton', { n: left })
          : t('signin.first.save')
      }}</Button
    >
    <Button variant="link" size="sm" :disabled="busy" @click="back">{{
      t('signin.password.another')
    }}</Button>
  </form>
  <div v-else-if="trial" class="space-y-4" data-test="signin-trial-address">
    <Alert tone="info">{{ t('signin.password.needsHttps') }}</Alert>
    <Button
      variant="link"
      size="sm"
      data-test="signin-use-key"
      @click="emit('use-key')"
      >{{ t('signin.password.useKey') }}</Button
    >
  </div>
  <form
    v-else
    class="space-y-4"
    novalidate
    autocomplete="on"
    data-test="signin-with-password"
    @submit.prevent="submit()"
  >
    <div class="space-y-1">
      <Label for="signin-user">{{ t('signin.name') }}</Label>
      <Input
        id="signin-user"
        v-model="name"
        type="text"
        name="username"
        autocomplete="username"
        autocapitalize="words"
        spellcheck="false"
        maxlength="200"
        :aria-invalid="missing === 'name' ? 'true' : undefined"
        :aria-describedby="missing ? 'signin-password-error' : undefined"
        data-test="signin-user"
      />
    </div>
    <PasswordField
      id="signin-password"
      v-model="password"
      :label="t('signin.password.password')"
      autocomplete="current-password"
      :help="t('password.ownBrowser')"
    />
    <Alert
      v-if="missing || error"
      id="signin-password-error"
      tone="error"
      data-test="signin-password-error"
      >{{
        missing === 'name'
          ? t('signin.needName')
          : missing
          ? t('signin.password.need')
          : error
      }}</Alert
    >
    <Button
      type="submit"
      class="w-full"
      :loading="busy"
      :disabled="left > 0"
      data-test="signin-password-submit"
      >{{ submitWords }}</Button
    >
    <!-- Product/UX (issue 414 U3.2a): the owner's way to the key stands right
    under Sign in, before the help; the password stays first. -->
    <Button
      type="button"
      variant="secondary"
      class="w-full"
      data-test="signin-use-key"
      @click="emit('use-key')"
      >{{ t('signin.password.useKey') }}</Button
    >
    <div class="space-y-1 text-sm text-text-muted">
      <p>{{ t('signin.password.session') }}</p>
      <p data-test="signin-ask-owner">{{ t('signin.password.askOwner') }}</p>
    </div>
  </form>
</template>
