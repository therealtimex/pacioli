<script setup lang="ts">
/**
 * Issue 414: sign in with your own name and password. A refusal never says
 * which of the two was wrong, and after too many tries the wait is shown. The
 * form is one a browser's password manager can fill. The password leaves this
 * page once, in the request, and is dropped when it fits.
 */
import { computed, onBeforeUnmount, ref } from 'vue';
import { focusAfter } from '../lib/focusHeading';
import { waitOf } from '../lib/ownerAccount';
import type { PasswordSignIn, WhichCompany } from '../lib/ownerAccount';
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
    });
    if ('chooseFrom' in answer) {
      choose.value = answer;
      void focusAfter('#signin-which');
      return;
    }
    password.value = '';
    emit('signed-in', {
      ...answer,
      wrongTries: answer.wrongTries + (choose.value?.wrongTries ?? 0),
    });
  } catch (err) {
    choose.value = null;
    const seconds = waitOf(err);
    if (seconds) {
      wait(seconds);
      error.value = t('signin.password.wait', { n: seconds });
    } else {
      error.value = handleError(err);
      void focusAfter('#signin-password');
    }
  } finally {
    busy.value = false;
  }
}
function back() {
  choose.value = null;
  password.value = '';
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
          ><span class="min-w-0 break-words">{{
            c.name || c.id
          }}</span></Button
        >
      </li>
    </ul>
    <Button variant="link" size="sm" :disabled="busy" @click="back">{{
      t('signin.password.another')
    }}</Button>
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
    <div class="space-y-1 text-sm text-text-muted">
      <p>{{ t('signin.password.session') }}</p>
      <div class="flex flex-wrap items-center gap-x-4">
        <p>{{ t('signin.password.forgotten') }}</p>
        <Button
          variant="link"
          size="sm"
          class="-ml-3"
          data-test="signin-use-key"
          @click="emit('use-key')"
          >{{ t('signin.password.useKey') }}</Button
        >
      </div>
    </div>
  </form>
</template>
