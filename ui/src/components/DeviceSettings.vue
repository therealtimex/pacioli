<script setup lang="ts">
/**
 * Issue 247 (task st247; Product/UX v1): Settings' This device, for every
 * sign-in. Three groups in one column: Appearance and language, Saved on
 * this device, App. Each choice applies at once, with no reason and no
 * company record: it is this browser's own storage, never the company's
 * and never a token. Nothing here calls the server (the page checks for a
 * newer build: lib/build checkBuild, index.html, no token).
 *
 * - The remembered owner sign-in name is the owner's only (`owner`): a named
 *   approver's, a viewer's and a cashier's names come with their sign-in.
 * - The hidden currency notices are this person's on this device, for this
 *   company: Home's own keys (lib/withdrawnCurrency seenPerson).
 * - When this device can't store (blocked, or a private window), a choice
 *   still applies to this page, and the page says it may not be remembered.
 */
import { computed, onMounted, ref } from 'vue';
import { LANGUAGES } from '../lib/i18n';
import type { Lang } from '../lib/money';
import { session, setLang, t, tn } from '../lib/session';
import { currentTheme, pickTheme, themeChoice, THEMES } from '../lib/theme';
import type { ThemeChoice } from '../lib/theme';
import { setSidebarHidden, sidebar } from '../lib/sidebar';
import {
  forgetName,
  rememberedName,
  rememberName,
  SIGNIN_NAME_MAX,
} from '../lib/signinName';
import {
  clearWithdrawnDismissed,
  seenPerson,
  withdrawnDismissedCount,
} from '../lib/withdrawnCurrency';
import { appVersion, build } from '../lib/build';
import { knownLimitsPage } from '../../../utils/knownLimits';
import { storageWorks } from '../lib/deviceSettings';
import MyPassword from './MyPassword.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import Select from './ui/Select.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import HelpText from './ui/HelpText.vue';
import Button from './ui/Button.vue';
import Alert from './ui/Alert.vue';
import FieldError from './ui/FieldError.vue';

const props = defineProps<{
  owner: boolean;
  /**
   * As if this device couldn't store (the gallery's state: a browser's
   * refusal can't be made there).
   */
  noStorage?: boolean;
}>();
const emit = defineEmits<{ (e: 'reload'): void }>();

/** False once this device refused to keep a choice (or can't at all). */
const storageOk = ref(!props.noStorage && storageWorks());
function kept(remembered: boolean) {
  storageOk.value = !props.noStorage && remembered && storageWorks();
}

/* -------------------------------------------- appearance and language */
currentTheme();
const theme = computed(() => themeChoice.value ?? 'system');
function onTheme(v: string) {
  kept(pickTheme(v as ThemeChoice));
}
function onLang(v: string) {
  setLang(v as Lang);
  kept(storageWorks());
}
const sidebarChoice = computed(() => (sidebar.hidden ? 'hidden' : 'shown'));
function onSidebar(v: string) {
  kept(setSidebarHidden(v === 'hidden'));
}

/* ------------------------------------------------ saved on this device */
const remembered = ref(rememberedName());
const name = ref(remembered.value);
// Issue 247 (Product/UX as built 1, S2): an action's status is kept as its
// message key and said in the language chosen now, so a change of Language
// here never leaves it in the old one.
const nameStatus = ref('');
const nameError = ref(false);
function saveName() {
  const v = name.value.trim();
  if (!v) {
    nameError.value = true;
    nameStatus.value = '';
    return;
  }
  nameError.value = false;
  const ok = rememberName(v);
  kept(ok);
  if (ok) {
    remembered.value = rememberedName();
    name.value = remembered.value;
  }
  nameStatus.value = ok
    ? 'settings.device.name.saved'
    : 'settings.device.name.notKept';
}
function forget() {
  nameError.value = false;
  const ok = forgetName();
  kept(ok);
  if (ok) {
    remembered.value = '';
    name.value = '';
  }
  nameStatus.value = ok
    ? 'settings.device.name.forgotten'
    : 'settings.device.name.notKept';
}

const hidden = ref(0);
const noticeStatus = ref('');
function countNotices() {
  hidden.value = withdrawnDismissedCount(seenPerson(session));
}
function showNoticesAgain() {
  const ok = clearWithdrawnDismissed(seenPerson(session));
  countNotices();
  kept(ok);
  noticeStatus.value =
    ok && !hidden.value
      ? 'settings.device.notices.cleared'
      : 'settings.device.notices.notCleared';
}

/* ---------------------------------------------------------------- app */
const version = appVersion();
const versionLine = computed(() =>
  [
    version
      ? t('settings.device.version', { version })
      : t('settings.device.versionUnknown'),
    t(build.newer ? 'settings.device.newer' : 'settings.device.upToDate'),
  ].join(' · ')
);

// The page asks the server for a newer build (pages/Settings.vue); this
// shows build.newer.
onMounted(countNotices);
</script>

<template>
  <div class="space-y-4 py-2" data-test="device-settings">
    <div>
      <h2 class="ui-settings-group-title" data-test="device-title">
        {{ t('settings.tab.device') }}
      </h2>
      <p class="text-text-muted">{{ t('settings.device.intro') }}</p>
    </div>
    <Alert v-if="!storageOk" tone="warn" data-test="device-storage">
      <strong class="block">{{ t('settings.device.storage.title') }}</strong>
      {{ t('settings.device.storage.text') }}
    </Alert>
    <MyPassword v-if="session.isPassword" />

    <SettingsGroup
      id-base="dev-look"
      :title="t('settings.device.look')"
      data-group="device-look"
    >
      <div class="device-row">
        <Label for="dev-theme">{{ t('app.theme') }}</Label>
        <HelpText>{{ t('settings.device.theme.help') }}</HelpText>
        <Select
          id="dev-theme"
          :model-value="theme"
          data-test="device-theme"
          @update:model-value="onTheme"
        >
          <option v-for="m in THEMES" :key="m" :value="m">
            {{ t(`app.theme.${m}`) }}
          </option>
        </Select>
      </div>
      <div class="device-row">
        <Label for="dev-lang">{{ t('app.language') }}</Label>
        <Select
          id="dev-lang"
          :model-value="session.lang"
          data-test="device-lang"
          @update:model-value="onLang"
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
      </div>
      <div class="device-row">
        <Label for="dev-sidebar">{{ t('settings.device.sidebar') }}</Label>
        <HelpText>{{ t('settings.device.sidebar.help') }}</HelpText>
        <Select
          id="dev-sidebar"
          :model-value="sidebarChoice"
          data-test="device-sidebar"
          @update:model-value="onSidebar"
        >
          <option value="shown">
            {{ t('settings.device.sidebar.shown') }}
          </option>
          <option value="hidden">
            {{ t('settings.device.sidebar.hidden') }}
          </option>
        </Select>
      </div>
    </SettingsGroup>

    <SettingsGroup
      id-base="dev-saved"
      :title="t('settings.device.saved')"
      data-group="device-saved"
    >
      <div v-if="owner" class="device-row" data-test="device-name-row">
        <Label for="dev-name">{{ t('settings.device.name.label') }}</Label>
        <HelpText>{{ t('settings.device.name.help') }}</HelpText>
        <div class="device-actions">
          <Input
            id="dev-name"
            v-model="name"
            class="device-name"
            :maxlength="SIGNIN_NAME_MAX"
            :placeholder="t('settings.device.name.none')"
            autocomplete="off"
            :aria-invalid="nameError ? 'true' : undefined"
            :aria-describedby="nameError ? 'dev-name-error' : undefined"
            data-test="device-name"
            @keydown.enter.prevent="saveName"
          />
          <Button
            variant="outline"
            data-test="device-name-save"
            @click="saveName"
          >
            {{ t('settings.device.name.save') }}
          </Button>
          <Button
            variant="ghost"
            :disabled="!remembered"
            data-test="device-name-forget"
            @click="forget"
          >
            {{ t('settings.device.name.forget') }}
          </Button>
        </div>
        <FieldError v-if="nameError" id="dev-name-error" field="dev-name">{{
          t('settings.device.name.empty')
        }}</FieldError>
        <p
          role="status"
          class="text-sm text-text-muted"
          data-test="device-name-status"
        >
          {{ nameStatus && t(nameStatus) }}
        </p>
      </div>
      <div class="device-row" data-test="device-notices-row">
        <h3 id="dev-notices" class="ui-label">
          {{ t('settings.device.notices.label') }}
        </h3>
        <p class="text-text-muted" data-test="device-notices-count">
          {{
            hidden
              ? tn('settings.device.notices.count', hidden)
              : t('settings.device.notices.none')
          }}
        </p>
        <div>
          <Button
            variant="outline"
            :disabled="!hidden"
            aria-describedby="dev-notices"
            data-test="device-notices-reset"
            @click="showNoticesAgain"
          >
            {{ t('settings.device.notices.reset') }}
          </Button>
        </div>
        <p
          role="status"
          class="text-sm text-text-muted"
          data-test="device-notices-status"
        >
          {{ noticeStatus && t(noticeStatus) }}
        </p>
      </div>
    </SettingsGroup>

    <SettingsGroup
      id-base="dev-app"
      :title="t('settings.device.app')"
      data-group="device-app"
    >
      <div class="device-row">
        <p role="status" data-test="device-version">{{ versionLine }}</p>
        <p v-if="version" class="text-sm">
          <a
            class="link"
            :href="knownLimitsPage(version)"
            target="_blank"
            rel="noopener noreferrer"
            data-test="device-known-limits"
            >{{ t('settings.device.knownLimits') }}</a
          >
        </p>
        <div v-if="build.newer">
          <Button data-test="device-reload" @click="emit('reload')">
            {{ t('settings.device.reload') }}
          </Button>
        </div>
      </div>
    </SettingsGroup>
  </div>
</template>

<style>
.device-row {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  padding: 0.75rem 1rem;
  min-width: 0;
}
.device-row + .device-row {
  border-top: 1px solid var(--color-border);
}
.device-row .ui-select {
  width: 100%;
}
.device-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
.device-name {
  flex: 1 1 12rem;
  min-width: 0;
}
</style>
