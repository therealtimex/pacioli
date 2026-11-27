<script setup lang="ts">
import { watch } from 'vue';
import { useRouter } from 'vue-router';
import { LANGS } from './lib/i18n';
import type { Lang } from './lib/money';
import { session, setLang, signOut, t } from './lib/session';
import { api } from './lib/useApi';
import { build } from './lib/build';
import type { CompanyView } from './lib/views';
import NavBar from './components/NavBar.vue';

const router = useRouter();

// The company name and currency come from /api/health; loaded only once
// signed in, so the sign-in screen shows nothing about the company.
watch(
  () => session.token,
  async (token) => {
    if (!token || session.company) return;
    try {
      const h = await api.health();
      if (h.company)
        session.company = {
          name: h.company.name,
          currency: h.company.currency,
        };
    } catch {
      /* amounts fall back to 2 decimals */
    }
    // The company's own decimals and fiscal year (WP4 view route); optional.
    try {
      session.companyView = (
        await api.view<{ company: CompanyView }>(token, 'company')
      ).company;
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
  <div class="min-h-screen">
    <header class="bg-gray-900 text-white">
      <div
        class="
          mx-auto
          max-w-6xl
          px-3
          sm:px-6
          py-2
          flex flex-wrap
          items-center
          gap-x-4 gap-y-1
        "
      >
        <span class="font-bold text-lg">{{ t('app.title') }}</span>
        <span
          v-if="session.token && session.company"
          class="text-gray-300 truncate"
          data-test="company"
        >
          · {{ session.company.name }} ({{ session.company.currency }})
        </span>
        <span class="ml-auto flex items-center gap-3">
          <label class="flex items-center gap-1 text-sm">
            <span class="sr-only">{{ t('app.language') }}</span>
            <select
              class="
                rounded
                bg-gray-800
                text-white
                border border-gray-600
                px-1
                py-0.5
              "
              :value="session.lang"
              data-test="lang"
              @change="setLang(($event.target as HTMLSelectElement).value as Lang)"
            >
              <option v-for="l in LANGS" :key="l" :value="l">
                {{ l === 'en' ? 'English' : 'Tiếng Việt' }}
              </option>
            </select>
          </label>
          <span
            v-if="session.token"
            class="text-sm text-gray-300 hidden sm:inline"
            >{{ t('app.signedInAs', { name: session.name }) }}</span
          >
          <button
            v-if="session.token"
            class="text-sm underline"
            data-test="signout"
            @click="out"
          >
            {{ t('app.signOut') }}
          </button>
        </span>
      </div>
    </header>
    <div
      v-if="build.newer"
      class="bg-blue-50 border-b border-blue-300 text-blue-900"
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
        <button
          class="btn btn-primary py-1"
          data-test="new-build-reload"
          @click="reload"
        >
          {{ t('app.reload') }}
        </button>
      </div>
    </div>
    <NavBar v-if="session.token" />
    <router-view />
  </div>
</template>
