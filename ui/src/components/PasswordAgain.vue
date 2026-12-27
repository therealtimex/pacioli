<script setup lang="ts">
/**
 * Issue 414: the owner types their password once more before something that
 * lasts longer than the sign-in (lib/passwordAgain). App.vue has the one there
 * is; it opens when the server asks.
 */
import { ref, watch } from 'vue';
import { answered, asking } from '../lib/passwordAgain';
import { fieldRefusal, waitOf } from '../lib/ownerAccount';
import { focusAfter } from '../lib/focusHeading';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import PasswordField from './PasswordField.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';

const password = ref('');
const error = ref('');
const busy = ref(false);
watch(
  () => asking.open,
  (open) => {
    password.value = '';
    error.value = '';
    if (open) void focusAfter('#password-again-now');
  }
);

async function confirm() {
  if (busy.value) return;
  error.value = password.value ? '' : t('signin.password.need');
  if (error.value) return;
  busy.value = true;
  try {
    await api.confirmOwnerPassword(token(), password.value);
    answered(true);
  } catch (err) {
    const seconds = waitOf(err);
    const field = fieldRefusal(err);
    error.value = seconds
      ? t('signin.password.wait', { n: seconds })
      : field
      ? t(field.key, field.params)
      : handleError(err);
    // Signed out meanwhile: nobody is there to be asked.
    if (!session.token) answered(false);
    else void focusAfter('#password-again-now');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog
    id="password-again"
    :open="asking.open"
    data-test="password-again"
    @close="answered(false)"
  >
    <template #title>{{ t('password.again.title') }}</template>
    <template #description>
      <p>{{ t('password.again.why') }}</p>
    </template>
    <form
      id="password-again-form"
      class="space-y-3"
      novalidate
      @submit.prevent="confirm"
    >
      <input
        type="text"
        name="username"
        autocomplete="username"
        :value="session.name"
        readonly
        hidden
      />
      <PasswordField
        id="password-again-now"
        v-model="password"
        :label="t('signin.password.password')"
        autocomplete="current-password"
        :help="t('password.ownBrowser')"
        :error="error"
      />
    </form>
    <template #footer>
      <Button
        variant="outline"
        data-test="password-again-no"
        @click="answered(false)"
        >{{ t('password.again.no') }}</Button
      >
      <Button
        type="submit"
        form="password-again-form"
        :loading="busy"
        data-test="password-again-yes"
        >{{ t('password.again.yes') }}</Button
      >
    </template>
  </Dialog>
</template>
