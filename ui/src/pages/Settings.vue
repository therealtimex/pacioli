<script setup lang="ts">
/**
 * Issue 247 (task st247; Product/UX v1, issue-247-settings-tabs-ux-v1): one
 * Settings for every sign-in, in two tabs for the owner.
 *
 * - **This device** (DeviceSettings): the theme, the language, the sidebar,
 *   what this browser remembers, the app's version. Everyone's; nothing of
 *   the company is read for it.
 * - **Active company** (CompanySettings): today's company settings, every
 *   change with its reason, as before. The owner's only: it is mounted for
 *   the owner (isOwnerSignIn: the company's approver key, or an older
 *   server's sign-in that doesn't say), and only once its tab is chosen,
 *   then kept (v-show) so switching tabs never drops a change being made.
 *
 * The owner lands on Active company (decision 1); `?tab=device` opens This
 * device; any `?focus=` (a link to a company row) opens Active company and
 * that row. Choosing a tab puts it in the address, so Back and Forward go
 * between them. A cashier, a named approver or a viewer sees This device
 * alone, without a one-tab bar; an address with the company's tab or a row
 * becomes `?tab=device` (the router's guard, lib/nav settingsEntry, and here
 * again), and focus goes to the heading.
 *
 * Access (lib/credentials): the page is every sign-in's (pageMayOpen,
 * EVERY_SIGNIN_PAGES); its company content and links into its rows are the
 * owner's (companySettingsMayOpen; 'settings' stays in OWNER_PAGES as that
 * marker).
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { focusAfter } from '../lib/focusHeading';
import { checkBuild, reloadPage } from '../lib/build';
import { settingsMoved } from '../lib/nav';
import {
  nonOwnerSettingsQuery,
  SETTINGS_SECTIONS,
  settingsTab,
} from '../lib/deviceSettings';
import type { SettingsTab } from '../lib/deviceSettings';
import CompanySettings from '../components/CompanySettings.vue';
import DeviceSettings from '../components/DeviceSettings.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Tabs from '../components/ui/Tabs.vue';
import Select from '../components/ui/Select.vue';
import Label from '../components/ui/Label.vue';
import Button from '../components/ui/Button.vue';
import Dialog from '../components/ui/Dialog.vue';

const route = useRoute();
const router = useRouter();

/** Decided before anything of the company is drawn (hazard 1). */
const owner = computed(() => isOwnerSignIn());

const tab = computed<SettingsTab>(() =>
  owner.value ? settingsTab(route.query) : 'device'
);
/**
 * Each tab's content is mounted the first time it shows, then kept: the
 * company's is read only when its tab is chosen.
 */
const companySeen = ref(false);
const deviceSeen = ref(false);
watch(
  tab,
  (v) => {
    if (owner.value && v === 'company') companySeen.value = true;
    if (owner.value && v === 'device') deviceSeen.value = true;
  },
  { immediate: true }
);

const tabs = computed(() => [
  { value: 'device', label: t('settings.tab.device') },
  { value: 'company', label: t('settings.tab.company') },
]);
function chooseTab(v: string) {
  if (v === tab.value) return;
  // A tab in the address (Back and Forward), the link's row dropped.
  void router.push({ name: 'settings', query: { tab: v } });
}

// The route's guard (lib/nav settingsEntry) runs on entry only; a change of
// the address on this page (a link with ?focus= from here, Back, Forward)
// keeps the same rules here:
// - not the owner: the company's tab or a row of it is This device's, and
//   focus goes to the heading;
// - the owner: an old register address goes to its page (settingsMoved);
//   any other row is CompanySettings' to open (its own watcher).
watch(
  () => route.query,
  (q) => {
    if (owner.value) {
      const moved = settingsMoved(q.focus);
      if (moved) void router.replace(moved);
      return;
    }
    const query = nonOwnerSettingsQuery(q);
    if (!query) return;
    void router
      .replace({ name: 'settings', query })
      .then(() => focusAfter('main h1'));
  },
  { immediate: true }
);

// This device says whether a newer build is ready: ask now (index.html,
// no token), not only at the shell's next minute.
watch(
  () => tab.value === 'device',
  (onDevice) => {
    if (onDevice) void checkBuild(true);
  },
  { immediate: true }
);

/* ------------------------------------------------------------- company */
const company = ref<{
  hasEdits(): boolean;
  focusChange(): void;
  sections: string[];
} | null>(null);
/** A link's row this company doesn't show: said once, politely. */
const missed = ref(false);
watch(
  () => route.query.focus,
  () => {
    missed.value = false;
  }
);
function onMissed() {
  missed.value = true;
}

/** Jump to section: the groups this company shows, in v1's order. */
const jumpTo = ref('');
const sectionChoices = computed(() => {
  const shown = new Set(company.value?.sections ?? []);
  return SETTINGS_SECTIONS.filter((s) => shown.has(s.heading));
});
async function jump(heading: string) {
  jumpTo.value = heading;
  if (!heading) return;
  await nextTick();
  const h =
    typeof document !== 'undefined' ? document.getElementById(heading) : null;
  // Accounts sits under the accountant's fold for an owner without a chart.
  const fold = h?.closest('details');
  if (fold && !fold.open) fold.open = true;
  h?.scrollIntoView?.({ block: 'start' });
  await focusAfter(`#${heading}`);
  jumpTo.value = '';
}

/* -------------------------------------------------------------- reload */
const reloadAsk = ref(false);
function onReload() {
  if (company.value?.hasEdits()) {
    reloadAsk.value = true;
    return;
  }
  reloadPage();
}
/** Back to Active company, focus in the change not saved. */
async function backToChange() {
  reloadAsk.value = false;
  if (tab.value !== 'company')
    await router.push({ name: 'settings', query: { tab: 'company' } });
  await nextTick();
  company.value?.focusChange();
}
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="settings">
    <!-- Task a5l (G3 area 5, issue 165): the Settings template's header. -->
    <PageHeader
      :title="t('settings.title')"
      :intro="t(owner ? 'settings.intro.owner' : 'settings.intro.device')"
    />

    <template v-if="owner">
      <Tabs
        :model-value="tab"
        :items="tabs"
        :label="t('settings.tab.label')"
        id-base="settings-tab"
        controls="settings-panel"
        data-test="settings-tabs"
        @update:model-value="chooseTab"
      />
      <!-- One tabpanel (Tabs: id=controls, labelled by the chosen tab);
           both tabs' content stays once drawn (v-show). -->
      <div
        id="settings-panel"
        role="tabpanel"
        :aria-labelledby="`settings-tab-${tab}`"
        data-test="settings-panel"
      >
        <div
          v-if="deviceSeen"
          v-show="tab === 'device'"
          data-test="settings-device-panel"
        >
          <DeviceSettings :owner="true" @reload="onReload" />
        </div>
        <div
          v-if="companySeen"
          v-show="tab === 'company'"
          class="space-y-4"
          data-test="settings-company-panel"
        >
          <div>
            <h2
              id="settings-company-title"
              class="ui-settings-group-title"
              data-test="settings-company-title"
            >
              {{ t('settings.tab.company') }}
            </h2>
            <p
              v-if="session.company?.name"
              class="text-text-muted break-words"
              data-test="settings-company-name"
            >
              {{ session.company.name }}
            </p>
          </div>
          <p
            v-if="missed"
            role="status"
            class="text-text-muted"
            data-test="settings-focus-missed"
          >
            {{ t('settings.focusMissed') }}
          </p>
          <div
            v-if="sectionChoices.length"
            class="settings-jump"
            data-test="settings-jump"
          >
            <Label for="settings-jump">{{ t('settings.jump.label') }}</Label>
            <Select
              id="settings-jump"
              :model-value="jumpTo"
              data-test="settings-jump-select"
              @update:model-value="jump"
            >
              <option value="">{{ t('settings.jump.choose') }}</option>
              <option
                v-for="s in sectionChoices"
                :key="s.heading"
                :value="s.heading"
              >
                {{ t(s.key) }}
              </option>
            </Select>
          </div>
          <CompanySettings ref="company" @focus-missed="onMissed" />
        </div>
      </div>
    </template>
    <DeviceSettings v-else :owner="false" @reload="onReload" />

    <Dialog
      id="settings-reload"
      :open="reloadAsk"
      dismissal="explicit"
      role="alertdialog"
      data-test="settings-reload-ask"
      @close="reloadAsk = false"
    >
      <template #title>{{ t('settings.device.reloadAsk.title') }}</template>
      <template #description>
        <p>{{ t('settings.device.reloadAsk.text') }}</p>
      </template>
      <template #footer>
        <Button
          variant="outline"
          data-test="settings-reload-back"
          @click="backToChange"
        >
          {{ t('settings.device.reloadAsk.back') }}
        </Button>
        <Button data-test="settings-reload-anyway" @click="reloadPage">
          {{ t('settings.device.reloadAsk.anyway') }}
        </Button>
      </template>
    </Dialog>
  </main>
</template>

<style>
.settings-jump {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  max-width: 100%;
}
.settings-jump .ui-select {
  width: 100%;
}
</style>
