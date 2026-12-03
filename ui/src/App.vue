<script setup lang="ts">
import { watch } from 'vue';
import { useRouter } from 'vue-router';
import { LANGUAGES } from './lib/i18n';
import type { Lang } from './lib/money';
import { session, setLang, signOut, t } from './lib/session';
import { api } from './lib/useApi';
import { build } from './lib/build';
import type { CompanyView } from './lib/views';
import NavBar from './components/NavBar.vue';
import ThemeSwitch from './components/ThemeSwitch.vue';
import Button from './components/ui/Button.vue';
import Select from './components/ui/Select.vue';

const router = useRouter();

// #46: the company this token is for (GET /api/session, not /api/health,
// which can't tell companies apart), whether it is the owner's, and the
// company's own settings: loaded once signed in, so the sign-in screen shows
// nothing about any company. A later answer for an earlier token is dropped.
watch(
  () => session.token,
  async (token) => {
    if (!token || session.company) return;
    try {
      const c = (await api.session(token)).company;
      if (session.token !== token) return;
      session.company = {
        id: c.id,
        name: c.name ?? '',
        currency: c.currency ?? '',
      };
    } catch {
      /* amounts fall back to 2 decimals */
    }
    // #65: a cashier reaches the session and the till only; the rest
    // would be refused (CASHIER_NOT_ALLOWED).
    if (session.role === 'cashier') return;
    try {
      const list = await api.companies(token);
      if (session.token === token) session.owner = list.owner;
    } catch {
      /* not the owner, as far as this page knows */
    }
    // The company's own decimals and fiscal year (WP4 view route); optional.
    try {
      const view = (await api.view<{ company: CompanyView }>(token, 'company'))
        .company;
      if (session.token === token) session.companyView = view;
    } catch {
      /* Intl decimals and the calendar year are used instead */
    }
  },
  { immediate: true }
);

watch(
  () => session.lang,
  (lang) => {
    document.documentElement.lang = lang;
  },
  { immediate: true }
);

function reload() {
  window.location.reload();
}

function out() {
  signOut();
  void router.push({ name: 'signin' });
}
</script>

<template>
  <div class="min-h-screen bg-bg text-text">
    <header class="bg-chrome border-b border-border">
      <div
        class="
          mx-auto
          max-w-6xl
          px-3
          sm:px-6
          py-2
          flex flex-wrap
          items-center
          gap-x-4 gap-y-2
        "
      >
        <span class="font-bold text-lg">{{ t('app.title') }}</span>
        <span
          v-if="session.token && session.company"
          class="text-text-muted truncate"
          data-test="company"
        >
          · {{ session.company.name }} ({{ session.company.currency }})
        </span>
        <span class="ml-auto flex flex-wrap items-center gap-2">
          <label class="flex items-center">
            <span class="sr-only">{{ t('app.language') }}</span>
            <Select
              :model-value="session.lang"
              data-test="lang"
              @update:model-value="(v) => setLang(v as Lang)"
            >
              <!-- Each language in its own name (locales/<code>.ts). -->
              <option
                v-for="l in LANGUAGES"
                :key="l.code"
                :value="l.code"
                :lang="l.code"
              >
                {{ l.name }}
              </option>
            </Select>
          </label>
          <ThemeSwitch />
          <span
            v-if="session.token"
            class="text-sm text-text-muted hidden sm:inline"
            data-test="signed-in-as"
            >{{
              t(
                session.role === 'cashier'
                  ? 'app.signedInAsCashier'
                  : 'app.signedInAs',
                { name: session.name }
              )
            }}</span
          >
          <Button
            v-if="session.token"
            variant="ghost"
            size="sm"
            data-test="signout"
            @click="out"
          >
            {{ t('app.signOut') }}
          </Button>
        </span>
      </div>
    </header>
    <div
      v-if="build.newer"
      class="
        bg-status-info-surface
        border-b border-status-info-border
        text-status-info-fg
      "
      role="status"
      data-test="new-build"
    >
      <div
        class="
          mx-auto
          max-w-6xl
          px-3
          sm:px-6
          py-2
          flex flex-wrap
          items-center
          gap-x-3 gap-y-1
        "
      >
        <span class="font-semibold">{{ t('app.newBuild') }}</span>
        <Button size="sm" data-test="new-build-reload" @click="reload">
          {{ t('app.reload') }}
        </Button>
      </div>
    </div>
    <NavBar v-if="session.token" />
    <router-view />
  </div>
</template>
