<script setup lang="ts">
/**
 * The approver signs in with the approver token, checked by a harmless read
 * (GET api/approvals?status=pending&limit=1). Nothing about approvals is
 * shown on this page.
 */
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import { session, signIn, t } from '../lib/session';
import { api } from '../lib/useApi';
import Alert from '../components/Alert.vue';

const router = useRouter();
const route = useRoute();
const tokenInput = ref('');
const name = ref(session.name);
const error = ref('');
const checking = ref(false);

async function submit() {
  error.value = '';
  const token = tokenInput.value.trim();
  if (!token) {
    error.value = t('signin.needToken');
    return;
  }
  if (!name.value.trim()) {
    error.value = t('signin.needName');
    return;
  }
  checking.value = true;
  try {
    await api.check(token);
    signIn(token, name.value.trim());
    tokenInput.value = '';
    const next =
      typeof route.query.next === 'string' && route.query.next.startsWith('/')
        ? route.query.next
        : '/';
    await router.replace(next);
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.status === 403) error.value = t('signin.agentToken');
      else if (err.status === 401)
        error.value = t('signin.wrongToken', { message: err.message });
      else if (err.code === 'APPROVER_SURFACE_DISABLED')
        error.value = t('signin.disabled', { message: err.message });
      else if (err.status === 0) error.value = t('app.unreachable');
      else
        error.value = t('app.error', {
          message: `${err.code}: ${err.message}`,
        });
    } else {
      error.value = t('app.error', { message: String(err) });
    }
  } finally {
    checking.value = false;
  }
}
</script>

<template>
  <main class="mx-auto max-w-lg p-4 sm:p-6">
    <form
      class="card p-5 space-y-4"
      data-test="signin"
      autocomplete="off"
      @submit.prevent="submit"
    >
      <h1 class="text-2xl font-semibold">{{ t('signin.title') }}</h1>
      <p class="text-gray-700">{{ t('signin.intro') }}</p>
      <p class="text-gray-700">{{ t('signin.where') }}</p>

      <Alert v-if="session.notice" tone="warn">{{ session.notice }}</Alert>

      <label class="block">
        <span class="block font-medium mb-1">{{ t('signin.token') }}</span>
        <input
          v-model="tokenInput"
          class="field-input mono"
          type="password"
          name="approver-token"
          autocomplete="off"
          spellcheck="false"
          data-test="token"
        />
      </label>
      <label class="block">
        <span class="block font-medium mb-1">{{ t('signin.name') }}</span>
        <input
          v-model="name"
          class="field-input"
          type="text"
          name="approver-name"
          maxlength="200"
          data-test="name"
        />
        <span class="block text-sm text-gray-600 mt-1">{{
          t('signin.nameHelp')
        }}</span>
      </label>

      <Alert v-if="error" tone="error" data-test="signin-error">{{
        error
      }}</Alert>

      <button class="btn btn-primary w-full" type="submit" :disabled="checking">
        {{ checking ? t('signin.checking') : t('signin.submit') }}
      </button>
      <p class="text-sm text-gray-600">{{ t('signin.session') }}</p>
    </form>
  </main>
</template>
