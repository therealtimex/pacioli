<script setup lang="ts">
/**
 * Issue 414: a viewer or a cashier changes their own password, under Settings,
 * This device. They stay signed in here, and their other browsers end.
 * U3.2b: an approver with passkeys on is told first that the new one waits
 * for the owner's passkey again.
 */
import { onMounted, ref } from 'vue';
import { focusAfter } from '../lib/focusHeading';
import { fieldRefusal, PASSWORD_MIN, waitOf } from '../lib/ownerAccount';
import type { Words } from '../lib/ownerAccount';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import PasswordField from './PasswordField.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import SettingsGroup from './ui/SettingsGroup.vue';

const present = ref('');
const password = ref('');
const tried = ref(false);
const busy = ref(false);
const error = ref('');
const said = ref('');
const refusedAt = ref<(Words & { field: string }) | null>(null);
const byPasskey = ref(false);
onMounted(async () => {
  if (session.role !== 'approver') return;
  const wait = await api.myWait(token()).catch(() => null);
  byPasskey.value = !!wait && !wait.waits && wait.byPasskey === true;
});
const at = (field: 'present' | 'password') =>
  refusedAt.value?.field === field
    ? t(refusedAt.value.key, refusedAt.value.params)
    : tried.value && !(field === 'present' ? present : password).value
    ? t('signin.password.need')
    : '';

async function save() {
  if (busy.value) return;
  tried.value = true;
  error.value = said.value = '';
  refusedAt.value = null;
  if (!present.value || !password.value) {
    void focusAfter(present.value ? '#my-password' : '#my-present');
    return;
  }
  busy.value = true;
  try {
    const { endedBrowsers } = await api.changeMyPassword(token(), {
      present: present.value,
      password: password.value,
    });
    present.value = password.value = '';
    tried.value = false;
    said.value = endedBrowsers
      ? tn('ownerAccount.changedEnded', endedBrowsers)
      : t('ownerAccount.changed');
    void focusAfter('[data-test=my-password-said]');
  } catch (err) {
    refusedAt.value = fieldRefusal(err);
    const seconds = waitOf(err);
    if (refusedAt.value)
      void focusAfter(
        refusedAt.value.field === 'present' ? '#my-present' : '#my-password'
      );
    else
      error.value = seconds
        ? t('signin.password.wait', { n: seconds })
        : handleError(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <SettingsGroup id-base="my-password" :title="t('myPassword.title')">
    <form
      class="space-y-4 p-4 sm:p-6"
      novalidate
      autocomplete="on"
      data-test="my-password-form"
      @submit.prevent="save"
    >
      <Alert v-if="said" tone="ok" tabindex="-1" data-test="my-password-said">{{
        said
      }}</Alert>
      <!-- For a password manager: whose password this is. -->
      <input
        type="text"
        name="username"
        autocomplete="username"
        :value="session.name"
        readonly
        hidden
      />
      <PasswordField
        id="my-present"
        v-model="present"
        :label="t('ownerAccount.present')"
        autocomplete="current-password"
        :error="at('present')"
      />
      <PasswordField
        id="my-password"
        v-model="password"
        :label="t('ownerAccount.new')"
        autocomplete="new-password"
        :help="t('password.rule', { n: PASSWORD_MIN })"
        :error="at('password')"
      />
      <p class="text-sm">{{ t('ownerAccount.endsOthers') }}</p>
      <p
        v-if="byPasskey"
        role="status"
        class="text-sm font-medium"
        data-test="my-password-passkeys"
      >
        {{ t('myPassword.passkeysAgain') }}
      </p>
      <Alert v-if="error" tone="error" data-test="my-password-error">{{
        error
      }}</Alert>
      <Button type="submit" :loading="busy" data-test="my-password-save">{{
        t('ownerAccount.save')
      }}</Button>
    </form>
  </SettingsGroup>
</template>
